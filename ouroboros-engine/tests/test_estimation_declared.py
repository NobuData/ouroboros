"""A declared level of effort is the estimate, and no model is asked (#2204, #2209)."""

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
        "The level of effort is unclear, see M for details",
        "This effort is high priority",
        "| **Priority** | High |",
        "| **Risk** | Low |",
        "A low-effort change: high value",
        "Effort: Low-Medium",
        "Effort: medium / high",
        "Level of effort: M/L",
        "Effort: Medium to High",
        "Effort: Moderate",
        "```\n| **Level of effort** | M |\n```",
        "~~~md\nEffort: High\n~~~",
        "| **Level of effort** | XXL |",
    ],
)
def test_a_body_without_a_declared_size_declares_nothing(body: str | None) -> None:
    assert declared_effort(body) is None


@pytest.mark.parametrize(
    ("body", "effort"),
    [
        ("| **Effort** | Low |", "s"),
        ("| **Effort** | Medium |", "m"),
        ("Level of effort: Medium", "m"),
        ("Effort: Mid", "m"),
        ("Effort - High", "l"),
        ("- **Estimated effort:** high", "l"),
        ("| LEVEL OF EFFORT | low |", "s"),
        ("Effort \u2014 Medium-sized, see below", "m"),
        ("Level of effort: M - see notes", "m"),
    ],
)
def test_a_declared_level_word_is_read(body: str, effort: str) -> None:
    found = declared_effort(body)

    assert found is not None
    assert found[0] == effort
    assert found[1] == body.strip()


def test_a_t_shirt_size_wins_over_an_earlier_level_word() -> None:
    body = "| **Effort** | High |\n| **Level of effort** | S |"

    assert declared_effort(body) == ("s", "| **Level of effort** | S |")


def test_a_level_word_after_a_fenced_block_is_read() -> None:
    body = "```\nLevel of effort: XL\n```\n| **Effort** | Low |"

    assert declared_effort(body) == ("s", "| **Effort** | Low |")


def test_the_first_level_word_wins() -> None:
    assert declared_effort("Effort: High\nEffort: Low") == ("l", "Effort: High")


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


def test_a_declared_level_word_is_the_estimate_and_nothing_else_is_asked(
    estimate_request: EstimateRequest,
) -> None:
    inner = Counting()
    request = with_body(estimate_request, "| **Effort** | Medium |\n\nBody text.")

    estimate = DeclaredEstimator(inner).estimate(request)

    assert inner.calls == 0
    assert estimate.effort == "m"
    assert estimate.trace.estimator == DECLARED
    assert estimate.trace.tokens_used == 0
    assert estimate.trace.signals[0] == "declared: | **Effort** | Medium |"
    assert estimate.breakdown.est_minutes == EFFORT_BUDGETS["m"].est_minutes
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
