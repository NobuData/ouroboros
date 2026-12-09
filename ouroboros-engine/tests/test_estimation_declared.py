"""A declared "Level of effort" is the estimate, and no model is asked (#2204)."""

from __future__ import annotations

import pytest

from ouroboros_engine.estimation.contract import Estimate, EstimateRequest
from ouroboros_engine.estimation.declared import (
    DECLARED,
    DECLARED_CONFIDENCE,
    DeclaredEstimator,
    declared_effort,
)
from ouroboros_engine.estimation.estimator import Estimator, honours_context
from ouroboros_engine.estimation.heuristic import (
    EFFORT_BUDGETS,
    NEEDS_HUMAN_CONFIDENCE_FLOOR,
    HeuristicEstimator,
)


class Counting:
    """An estimator that records each call and answers with the heuristic."""

    name = "counting"

    def __init__(self) -> None:
        """Start with no calls."""
        self.calls = 0

    def estimate(self, request: EstimateRequest) -> Estimate:
        """Count the call; answer as the heuristic would."""
        self.calls += 1
        return HeuristicEstimator().estimate(request)


def with_body(request: EstimateRequest, body: str | None) -> EstimateRequest:
    """The request, its issue carrying ``body``."""
    return request.model_copy(
        update={"issue": request.issue.model_copy(update={"body": body})}
    )


@pytest.mark.parametrize(
    ("body", "effort"),
    [
        ("| **Level of effort** | M |", "m"),
        ("| **Level of Effort** | XL |", "xl"),
        ("| Level of effort | xs |", "xs"),
        ("Level of effort: S", "s"),
        ("**LEVEL OF EFFORT** - L", "l"),
        (
            "intro\n\n|  |  |\n|---|---|\n| **Level of effort** | L |\n| **Effort** | High |",
            "l",
        ),
    ],
)
def test_a_declared_t_shirt_size_is_read(body: str, effort: str) -> None:
    found = declared_effort(body)

    assert found is not None
    assert found[0] == effort


@pytest.mark.parametrize(
    "body",
    [
        None,
        "",
        "No size here.",
        "| **Effort** | Medium |",
        "Level of effort: Medium",
        "The level of effort is unclear, see M for details",
        "| **Level of effort** | XXL |",
    ],
)
def test_a_body_without_a_declared_size_declares_nothing(body: str | None) -> None:
    assert declared_effort(body) is None


def test_the_first_declaration_wins() -> None:
    found = declared_effort("Level of effort: S\nLevel of effort: XL")

    assert found == ("s", "Level of effort: S")


def test_it_is_an_estimator() -> None:
    assert isinstance(DeclaredEstimator(Counting()), Estimator)


def test_a_declared_size_is_the_estimate_and_nothing_else_is_asked(
    estimate_request: EstimateRequest,
) -> None:
    inner = Counting()
    request = with_body(estimate_request, "| **Level of effort** | L |\n\nBody text.")

    estimate = DeclaredEstimator(inner).estimate(request)

    assert inner.calls == 0
    assert estimate.effort == "l"
    assert estimate.confidence == DECLARED_CONFIDENCE
    assert estimate.confidence >= NEEDS_HUMAN_CONFIDENCE_FLOOR
    assert estimate.trace.estimator == DECLARED
    assert estimate.trace.tokens_used == 0
    assert estimate.trace.signals[0] == "declared: | **Level of effort** | L |"
    budget = EFFORT_BUDGETS["l"]
    assert estimate.breakdown.est_minutes == budget.est_minutes
    assert estimate.breakdown.est_tokens == budget.est_tokens
    honours_context(estimate, request.context)


def test_an_issue_without_a_declared_size_goes_to_the_wrapped_estimator(
    estimate_request: EstimateRequest,
) -> None:
    inner = Counting()

    estimate = DeclaredEstimator(inner).estimate(with_body(estimate_request, "Fix it."))

    assert inner.calls == 1
    assert estimate.trace.estimator != DECLARED


def test_its_name_is_the_wrapped_estimator_s() -> None:
    assert DeclaredEstimator(Counting()).name == "counting"
