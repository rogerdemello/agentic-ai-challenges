from typing import Literal

from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

from .agents import analyst, execution, now, planner, receive, researcher, trace
from .schemas import Review, Stage, State


def request_review(stage: Stage, content: dict) -> tuple[Review, dict]:
    review = Review.model_validate(interrupt({"stage": stage, "content": content}))
    update = {
        "reviews": [{"stage": stage, "at": now(), **review.model_dump()}],
        "trace": [trace("human", "approval_decided", f"{review.reviewer} chose {review.decision} for {stage}.")],
        "status": "running" if review.decision == "approve" else "rejected",
    }
    return review, update


def review_scope(state: State) -> Command[Literal["researcher", "__end__"]]:
    review, update = request_review("scope", state["scope"])
    return Command(update=update, goto="researcher" if review.decision == "approve" else END)


def review_plan(state: State) -> Command[Literal["finalize", "__end__"]]:
    review, update = request_review("plan", {
        "scope": state["scope"],
        "research": state["research"],
        "evidence": state["evidence"],
        "analysis": state["analysis"],
        "draft": receive(state, "planner", "execution", "handoff"),
    })
    return Command(update=update, goto="finalize" if review.decision == "approve" else END)


def finalize(state: State) -> dict:
    draft = receive(state, "planner", "execution", "handoff")
    return {
        "final_plan": {
            "objective": state["objective"],
            "scope": state["scope"],
            "research": state["research"],
            "evidence": state["evidence"],
            "analysis": state["analysis"],
            "actions": draft["actions"],
            "reviews": state["reviews"],
        },
        "status": "approved",
        "trace": [trace("execution", "plan_finalized", "Published the approved plan to shared memory.")],
    }


def build_workflow(checkpointer):
    graph = StateGraph(State)
    graph.add_node("planner", planner)
    graph.add_node("review_scope", review_scope)
    graph.add_node("researcher", researcher)
    graph.add_node("analyst", analyst)
    graph.add_node("execution", execution)
    graph.add_node("review_plan", review_plan)
    graph.add_node("finalize", finalize)
    graph.add_edge(START, "planner")
    graph.add_edge("planner", "review_scope")
    graph.add_edge("researcher", "analyst")
    graph.add_edge("analyst", "execution")
    graph.add_edge("execution", "review_plan")
    graph.add_edge("finalize", END)
    return graph.compile(checkpointer=checkpointer)
