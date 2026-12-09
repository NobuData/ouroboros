"""A size the issue already declares — read before any model is asked (#2204).

Issues filed by ``create-issues`` (and by people following the same template) carry their
size in the body, as a row of the *Quick Summary* table::

    | **Level of effort** | M |

When the body states it, that size *is* the estimate: the person or workflow that wrote the
issue has already sized it, and asking a model again costs money to second-guess them. The
match is deliberately narrow — the words "Level of effort", then only markdown punctuation,
then one T-shirt size standing alone — so "Level of effort: Medium" or a sentence that merely
mentions the phrase does not count, and the model sizes those as before.

:class:`DeclaredEstimator` wraps the estimator that would otherwise answer (the model
estimator, with the heuristic behind it), so every sizing path — sync, *Re-estimate all*,
*Re-estimate* and *Size selected* — reads the declared size first.
"""

import re
from typing import cast

from ouroboros_engine.estimation.contract import (
    EFFORTS,
    MAX_SIGNAL_LENGTH,
    Breakdown,
    Effort,
    Estimate,
    EstimateRequest,
    Trace,
)
from ouroboros_engine.estimation.estimator import Estimator
from ouroboros_engine.estimation.heuristic import (
    EFFORT_BUDGETS,
    HeuristicEstimator,
    risk_for,
)

#: What goes in ``trace.estimator`` for a size the issue declared.
DECLARED = "declared"

#: How much a declared size is trusted — above the needs-a-person floor, because a person or
#: a workflow sized the issue on purpose, and short of 100 because nothing checked it.
DECLARED_CONFIDENCE = 90

#: "Level of effort", any case, then only markdown punctuation and spaces (``**``, ``|``,
#: ``:``, ``-``, ``_``), then a T-shirt size that is a whole word. ``XS`` and ``XL`` are tried
#: before ``S`` and ``L`` so the longer size wins.
_DECLARED = re.compile(
    r"level\s+of\s+effort[\s*_|:\-]*\b(XS|XL|S|M|L)\b",
    re.IGNORECASE,
)


def declared_effort(body: str | None) -> tuple[Effort, str] | None:
    """The size an issue body declares, and the line that declares it.

    Args:
        body: The issue body, or ``None`` when the issue has none.

    Returns:
        The declared effort (lower case, one of :data:`EFFORTS`) and the stripped line it was
        read from, or ``None`` when the body declares no size. Only the first declaration
        counts.
    """
    if not body:
        return None

    for line in body.splitlines():
        match = _DECLARED.search(line)
        if match is not None:
            effort = match.group(1).lower()
            if effort in EFFORTS:
                return cast("Effort", effort), line.strip()

    return None


class DeclaredEstimator:
    """Uses the size an issue declares; asks the wrapped estimator only when it declares none.

    Attributes:
        name: The wrapped estimator's name, which is what answers most requests.
    """

    def __init__(
        self, inner: Estimator, floor: HeuristicEstimator | None = None
    ) -> None:
        """Hold the estimator to fall through to, and the heuristic the rest comes from.

        Args:
            inner: What sizes an issue that declares no size — the model estimator.
            floor: What supplies the workflow, model, breakdown and risk around a declared
                size; ``heuristic-v0`` by default.
        """
        self._inner = inner
        self._floor = floor or HeuristicEstimator()
        self.name = inner.name

    def estimate(self, request: EstimateRequest) -> Estimate:
        """Size one issue: its declared size when it has one, else the wrapped estimator's.

        Args:
            request: The issue, the vocabularies, and the model to ask.

        Returns:
            For a declared size: that effort at :data:`DECLARED_CONFIDENCE`, the heuristic's
            workflow and model, the budget and risk for that effort, ``0`` tokens, and a
            trace naming :data:`DECLARED` and quoting the line. Otherwise whatever the wrapped
            estimator answers — no model is called for a declared size.
        """
        declared = declared_effort(request.issue.body)
        if declared is None:
            return self._inner.estimate(request)

        effort, line = declared
        floor = self._floor.estimate(request)
        budget = EFFORT_BUDGETS[effort]
        risk, risk_note, risk_line = risk_for(effort, request.issue)

        return Estimate(
            effort=effort,
            confidence=DECLARED_CONFIDENCE,
            suggested_workflow=floor.suggested_workflow,
            routed_model=floor.routed_model,
            breakdown=Breakdown(
                files=floor.breakdown.files,
                est_tokens=budget.est_tokens,
                cycle_min=budget.cycle_min,
                cycle_max=budget.cycle_max,
                est_minutes=budget.est_minutes,
            ),
            risk=risk,
            risk_note=risk_note,
            trace=Trace(
                estimator=DECLARED,
                tokens_used=0,
                signals=[
                    f"declared: {line}"[:MAX_SIGNAL_LENGTH],
                    f"effort: declared in the issue -> {effort}",
                    risk_line[:MAX_SIGNAL_LENGTH],
                ],
            ),
        )
