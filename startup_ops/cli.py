import argparse
import json
import sqlite3
import sys
from pathlib import Path
from uuid import uuid4

from filelock import FileLock
from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.types import Command, StateSnapshot

from .schemas import Review, Source
from .workflow import build_workflow


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(description="Coordinate startup operations planning across four agents.")
    root.add_argument("--db", type=Path, default=Path(".startup-ops/checkpoints.sqlite3"))
    commands = root.add_subparsers(dest="command", required=True)

    start = commands.add_parser("start", help="Start and pause for scope review.")
    start.add_argument("objective")
    start.add_argument("--source", type=Path, action="append", default=[], help="UTF-8 text or Markdown brief. Repeat as needed.")
    start.add_argument("--model", help="Local Ollama model tag. Defaults to the rules-based agents.")

    review = commands.add_parser("review", help="Approve or reject the pending checkpoint.")
    review.add_argument("run_id")
    review.add_argument("stage", choices=("scope", "plan"))
    review.add_argument("decision", choices=("approve", "reject"))
    review.add_argument("--reviewer", required=True)
    review.add_argument("--note", default="")

    for command, help_text in {
        "status": "Show the current state and pending review material.",
        "trace": "Show persisted events, agent messages and review decisions.",
        "plan": "Print the approved execution plan as Markdown or JSON.",
        "retry": "Resume pending work after a recoverable agent or process failure.",
    }.items():
        subcommand = commands.add_parser(command, help=help_text)
        subcommand.add_argument("run_id")
        if command == "plan":
            subcommand.add_argument("--json", action="store_true")
    return root


def read_source(path: Path) -> Source:
    return {"name": str(path), "text": path.read_text(encoding="utf-8-sig")}


def pending_review(snapshot: StateSnapshot):
    return next(iter(snapshot.interrupts), None)


def show_status(run_id: str, snapshot: StateSnapshot) -> None:
    pending = pending_review(snapshot)
    show_json({
        "run_id": run_id,
        "objective": snapshot.values["objective"],
        "engine": snapshot.values["model"] or "rules-based",
        "status": snapshot.values.get("status", "running"),
        "next": snapshot.next,
        "review": pending.value if pending else None,
    })


def show_json(data) -> None:
    print(json.dumps(data, indent=2, ensure_ascii=True))


def markdown(plan: dict, run_id: str) -> str:
    lines = ["# Approved execution plan", "", plan["objective"], "", f"Run `{run_id}`", "",
             "## Success measure", "", plan["scope"]["success_measure"], "", "## Recommendations", ""]
    for index, recommendation in enumerate(plan["analysis"]["recommendations"], start=1):
        sources = ", ".join(recommendation["evidence_ids"])
        lines.extend([
            f"{index}. **{recommendation['title']}**", f"   {recommendation['rationale']}",
            f"   Trade-off — {recommendation['tradeoff']}",
        ])
        if sources:
            lines.append(f"   Evidence — {sources}")
    lines.extend(["", "## Actions", ""])
    for index, action in enumerate(plan["actions"], start=1):
        lines.extend([
            f"{index}. **{action['task']}** (recommendation {action['recommendation']})",
            f"   - Owner — {action['owner']}", f"   - Target — {action['target']}",
            f"   - Done when — {action['done_when']}",
        ])
        if action["depends_on"]:
            lines.append("   - Depends on actions " + ", ".join(map(str, action["depends_on"])))
    lines.extend(["", "## Risks and open questions", ""])
    lines.extend(f"- {item}" for item in plan["analysis"]["risks"] + plan["research"]["open_questions"])
    if plan["evidence"]:
        lines.extend(["", "## Source excerpts", ""])
        for item in plan["evidence"]:
            lines.append(f"- **{item['id']}** `{item['source']}`, line {item['line']} — {item['excerpt']}")
    lines.extend(["", "## Approvals", ""])
    for review in plan["reviews"]:
        note = f" — {review['note']}" if review["note"] else ""
        lines.append(f"- {review['stage'].title()} approved by {review['reviewer']} at {review['at']}{note}")
    return "\n".join(lines)


def run(args: argparse.Namespace) -> None:
    starting = args.command == "start"
    if starting:
        objective = args.objective.strip()
        if not objective:
            raise ValueError("Enter a business objective.")
        run_id = uuid4().hex
        model = args.model.strip() if args.model else None
        sources = [read_source(path) for path in args.source]
    else:
        run_id = args.run_id
    database = args.db.resolve()
    if not starting and not database.is_file():
        raise ValueError(f"No runs database was found at {database}.")
    database.parent.mkdir(parents=True, exist_ok=True)
    config = {"configurable": {"thread_id": run_id}}

    # Keep snapshot validation and checkpoint updates together across CLI processes.
    with FileLock(f"{database}.lock", timeout=10), SqliteSaver.from_conn_string(str(database)) as saver:
        graph = build_workflow(saver)
        if starting:
            print(f"Run {run_id}", file=sys.stderr, flush=True)
            graph.invoke({"objective": objective, "model": model, "sources": sources}, config, durability="sync")
            show_status(run_id, graph.get_state(config))
            return

        snapshot = graph.get_state(config)
        if "objective" not in snapshot.values:
            raise ValueError(f"Unknown run {run_id}.")
        pending = pending_review(snapshot)

        if args.command == "review":
            if pending is None or pending.value["stage"] != args.stage:
                stage = pending.value["stage"] if pending else "none"
                raise ValueError(f"Cannot review {args.stage}. Pending checkpoint: {stage}.")
            decision = Review(decision=args.decision, reviewer=args.reviewer, note=args.note)
            graph.invoke(Command(resume=decision.model_dump()), config, durability="sync")
            snapshot = graph.get_state(config)
        elif args.command == "retry":
            if pending or not snapshot.next:
                raise ValueError("Retry requires unfinished work without a pending review.")
            graph.invoke(None, config, durability="sync")
            snapshot = graph.get_state(config)

        if args.command == "trace":
            show_json({key: snapshot.values.get(key, []) for key in ("trace", "messages", "reviews")})
        elif args.command == "plan":
            plan = snapshot.values.get("final_plan")
            if plan is None:
                raise ValueError("This run has no approved plan. Use status to inspect the run.")
            if args.json:
                show_json(plan)
            else:
                print(markdown(plan, run_id))
        else:
            show_status(run_id, snapshot)


def main() -> int:
    args = parser().parse_args()
    try:
        run(args)
    except (ValueError, RuntimeError, OSError, sqlite3.Error, ImportError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
