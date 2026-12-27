# Agentic AI Challenge Lab

The web app includes all three Agentic AI Engineer challenges.

| Challenge | What the demo does |
| --- | --- |
| AI Research Assistant | Builds a query from the question, searches Wikipedia and Crossref, refines thin results, and returns cited excerpts, related topics, and source limitations. |
| AI Recruiting Agent | Searches a fictional internal candidate catalog, accepts a pasted or uploaded resume, and compares quoted evidence with job criteria. It suggests recruiter follow-ups for gaps in the evidence. |
| Multi-Agent Startup Operations | Delegates work across four LangGraph agents and persists scope and plan approvals, messages, trace events, and the execution plan. |

## Run the web app

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e '.[web]'
.\.venv\Scripts\python.exe -m uvicorn startup_ops.web:app
```

Open `http://127.0.0.1:8000` and use **Load example** in each challenge. Research queries are sent to public source providers. Candidate reviews run against the fictional catalog and any resume supplied for the current request. The web app saves startup runs locally in SQLite or in Postgres when `DATABASE_URL` is set. Keep the operations run ID to reopen its reviews and plan. Anyone who has that ID can access the run, so use demo briefs on the public deployment.

The Render Blueprint provisions one free web service and one free Postgres database in Singapore. Render supplies the private database URL. The free database expires after 30 days. [Render free tier](https://render.com/docs/free#free-postgres)

## Multi-Agent Startup Operations CLI

Give four collaborating LangGraph agents a startup objective and optional source briefs. The system scopes the work, gathers evidence, ranks recommendations, and drafts an execution plan with owners, deadlines, dependencies, and completion criteria. A reviewer approves the scope before research starts and approves the draft before the plan is finalized.

## Run the challenge demo

Install with Python 3.11 or newer. The default rules-based agents run without a model server or API key. The sample briefs use fictional data.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e .
$cli = '.\.venv\Scripts\startup-ops.exe'

$scope = & $cli start 'Raise seven-day trial onboarding activation from 40% to 55% in six weeks' `
  --source examples/onboarding-metrics.md --source examples/customer-feedback.md | ConvertFrom-Json
$id = $scope.run_id
& $cli status $id

& $cli review $id scope approve --reviewer 'Operations lead'
& $cli status $id
& $cli review $id plan approve --reviewer 'Founder' --note 'Proceed with a baseline check and pilot decision'

& $cli plan $id
& $cli trace $id
```

Each command opens the SQLite database independently. The same run ID works after closing and reopening PowerShell. Use `--db PATH` before the subcommand to select a database. By default, briefs, agent messages, trace events and approvals are stored in `.startup-ops/checkpoints.sqlite3`.

At either review, use `reject` in place of `approve` to end the run. `status` displays the current checkpoint and material to review. `trace` prints timestamped agent events, messages and reviewer decisions as JSON. `plan --json` returns the approved plan as structured JSON. If an agent fails, resolve the reported error and run `startup-ops retry RUN_ID` against the same database to resume from the saved state.

## Use a language model

Install the optional Ollama integration with `python -m pip install -e ".[ollama]"` in your virtual environment. With Ollama running and a model that supports structured output installed, add `--model MODEL_TAG` to `start`. The planner, researcher, analyst and execution agent use role-specific prompts and structured responses. Source lookup still uses local briefs, and citation and dependency references are validated. The model tag is saved with the run so subsequent commands use the same model. [ChatOllama documentation](https://docs.langchain.com/oss/python/integrations/chat/ollama)

## How the agents collaborate

```mermaid
flowchart LR
    P[Planner] --> S{Scope approval}
    S -->|Approve| R[Researcher]
    R --> A[Analyst]
    A --> E[Execution agent]
    E --> D{Draft approval}
    D -->|Approve| F[Approved plan]
    S -->|Reject| X[Run rejected]
    D -->|Reject| X
```

| Agent | Work and handoff |
| --- | --- |
| Planner | Defines success and sends assignments to the researcher, analyst, and execution agent. |
| Researcher | Searches the supplied UTF-8 briefs by the delegated questions, records line-level excerpts and open questions, and sends findings to the analyst. |
| Analyst | Reads both its assignment and the research handoff, then sends prioritized recommendations, evidence references, and risks to the execution agent. |
| Execution | Turns the recommendations into ordered actions and sends the draft back to the planner for human review. The approved plan gives the team its next actions. |

Agent inboxes read addressed messages from LangGraph's shared state. The SQLite checkpointer persists that state, including the trace and review decisions, under each run ID. Each human decision resumes a LangGraph interrupt. Reviewer names are operator-supplied labels in this local CLI. [LangGraph persistence](https://docs.langchain.com/oss/python/langgraph/persistence), [LangGraph interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)
