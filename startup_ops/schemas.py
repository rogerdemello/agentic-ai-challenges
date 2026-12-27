from typing import Annotated, Literal, TypedDict
from operator import add

from pydantic import BaseModel, Field, StringConstraints

Role = Literal["planner", "researcher", "analyst", "execution"]
Stage = Literal["scope", "plan"]
NonEmpty = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class Scope(BaseModel):
    objective_summary: NonEmpty
    success_measure: NonEmpty
    research_questions: list[NonEmpty] = Field(min_length=1, max_length=6)
    analysis_assignment: NonEmpty
    execution_assignment: NonEmpty


class Finding(BaseModel):
    statement: NonEmpty
    evidence_ids: list[str] = Field(min_length=1)


class Research(BaseModel):
    findings: list[Finding] = Field(max_length=8)
    open_questions: list[NonEmpty] = Field(max_length=8)


class Recommendation(BaseModel):
    title: NonEmpty
    rationale: NonEmpty
    tradeoff: NonEmpty
    evidence_ids: list[str]


class Analysis(BaseModel):
    recommendations: list[Recommendation] = Field(min_length=1, max_length=5)
    risks: list[NonEmpty] = Field(min_length=1, max_length=8)


class Action(BaseModel):
    task: NonEmpty
    recommendation: int = Field(ge=1)
    owner: NonEmpty
    target: NonEmpty
    done_when: NonEmpty
    depends_on: list[int]


class Plan(BaseModel):
    actions: list[Action] = Field(min_length=1, max_length=12)


class Review(BaseModel):
    decision: Literal["approve", "reject"]
    reviewer: NonEmpty
    note: str = ""


class Source(TypedDict):
    name: str
    text: str


class Evidence(TypedDict):
    id: str
    source: str
    line: int
    excerpt: str


class Message(TypedDict):
    sender: Role
    recipient: Role
    kind: Literal["assignment", "handoff"]
    payload: dict


class TraceEvent(TypedDict):
    at: str
    actor: str
    event: str
    detail: str


class State(TypedDict, total=False):
    objective: str
    sources: list[Source]
    model: str | None
    scope: dict
    evidence: list[Evidence]
    research: dict
    analysis: dict
    draft: dict
    final_plan: dict
    status: str
    messages: Annotated[list[Message], add]
    trace: Annotated[list[TraceEvent], add]
    reviews: Annotated[list[dict], add]
