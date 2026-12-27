import os
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path
from threading import Lock
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from langgraph.checkpoint.postgres import PostgresSaver
from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.types import Command
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pydantic import BaseModel, Field, StringConstraints

from .recruiting import recruit, resume_text
from .research import research
from .schemas import Review, Stage
from .workflow import build_workflow

STATIC = Path(__file__).parent / "static"
LOCK = Lock()
Objective = Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=1000)]


@asynccontextmanager
async def lifespan(app: FastAPI):
    database_url = os.getenv("DATABASE_URL")
    if database_url:
        options = {"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row}
        with ConnectionPool(database_url, kwargs=options, min_size=1, max_size=4, open=False) as pool:
            pool.wait(timeout=20)
            saver = PostgresSaver(pool)
            saver.setup()
            app.state.graph = build_workflow(saver)
            yield
    else:
        if os.getenv("RENDER") == "true":
            raise RuntimeError("DATABASE_URL must be configured for persistent checkpoints on Render.")
        path = Path(os.getenv("STARTUP_OPS_DB", ".startup-ops/web.sqlite3"))
        path.parent.mkdir(parents=True, exist_ok=True)
        app.state.sqlite = path
        yield


app = FastAPI(title="Agentic AI Challenge Lab", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/", include_in_schema=False)
def home():
    return FileResponse(STATIC / "index.html")


@app.get("/healthz", include_in_schema=False)
def health():
    return {"status": "ok"}


@app.middleware("http")
async def cache_policy(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(ValueError)
def bad_input(_request, error):
    return JSONResponse({"detail": str(error)}, status_code=422)


@contextmanager
def workflow(request: Request):
    # The web service runs one worker. Serialize snapshot/review updates in that worker.
    with LOCK:
        if hasattr(request.app.state, "graph"):
            yield request.app.state.graph
        else:
            with SqliteSaver.from_conn_string(str(request.app.state.sqlite)) as saver:
                yield build_workflow(saver)


class ResearchInput(BaseModel):
    question: Objective


class Brief(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20000)]


class OpsInput(BaseModel):
    objective: Objective
    sources: list[Brief] = Field(default_factory=list, max_length=5)


class OpsReview(Review):
    stage: Stage
    reviewer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    note: str = Field(default="", max_length=1000)


@app.post("/api/research")
def research_report(data: ResearchInput):
    return research(data.question)


@app.post("/api/recruiting")
def candidate_review(
    description: Annotated[str, Form(min_length=4, max_length=10000)],
    requirements: Annotated[str, Form(max_length=1500)] = "",
    include_demo: Annotated[bool, Form()] = True,
    resume: Annotated[str, Form(max_length=32000)] = "",
    file: Annotated[UploadFile | None, File()] = None,
):
    if file and file.filename:
        size_limit = 2 * 1024 * 1024
        data = file.file.read(size_limit + 1)
        if len(data) > size_limit:
            raise ValueError("Choose a resume file smaller than 2 MB.")
        if resume.strip():
            raise ValueError("Upload a file or paste a resume in a single evaluation.")
        resume = resume_text(file.filename, data)
    return recruit(description, requirements, include_demo, resume)


def config(run_id: UUID) -> dict:
    return {"configurable": {"thread_id": run_id.hex}}


def run_view(graph, run_id: UUID) -> dict:
    snapshot = graph.get_state(config(run_id))
    values = snapshot.values
    if "objective" not in values:
        raise HTTPException(404, "Run not found.")
    pending = next(iter(snapshot.interrupts), None)
    return {
        "run_id": run_id.hex, "objective": values["objective"], "status": values.get("status", "running"),
        "review": pending.value if pending else None, "plan": values.get("final_plan"),
        "trace": values.get("trace", []), "messages": values.get("messages", []),
        "reviews": values.get("reviews", []),
    }


@app.post("/api/operations", status_code=201)
def operations_start(data: OpsInput, request: Request):
    run_id = uuid4()
    context = data.model_dump()
    context["model"] = None
    with workflow(request) as graph:
        graph.invoke(context, config(run_id), durability="sync")
        return run_view(graph, run_id)


@app.get("/api/operations/{run_id}")
def operations_status(run_id: UUID, request: Request):
    with workflow(request) as graph:
        return run_view(graph, run_id)


@app.post("/api/operations/{run_id}/review")
def operations_review(run_id: UUID, data: OpsReview, request: Request):
    with workflow(request) as graph:
        run = run_view(graph, run_id)
        if not run["review"] or run["review"]["stage"] != data.stage:
            raise HTTPException(409, "This checkpoint is no longer waiting for review.")
        graph.invoke(Command(resume=data.model_dump(exclude={"stage"})), config(run_id), durability="sync")
        return run_view(graph, run_id)
