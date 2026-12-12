"""A size the issue already declares — read before any model is asked (#2204).

Issues filed by ``create-issues`` (and by people following the same template) carry their
size in the body, as rows of the *Quick Summary* table::

    | **Level of effort** | M |
    | **Effort** | Medium |

When the body states it, that size *is* the estimate: the person or workflow that wrote the
issue has already sized it, and asking a model again costs money to second-guess them.

Two forms count (#2209):

* a **T-shirt size** — ``XS``, ``S``, ``M``, ``L`` or ``XL`` — after *Level of effort* or
  *Effort*;
* a **level word** — *Low* (``s``), *Medium* or *Mid* (``m``), *High* (``l``) — after the
  same labels.

The label must be followed only by markdown punctuation and spaces, then the value as a whole
word, so a sentence that merely mentions effort ("this effort is high priority") and other rows
(*Priority*, *Risk*) do not count. A range (``Low-Medium``, ``M/L``, ``Medium to High``) is not
a declaration. Text inside fenced code blocks is ignored, so a quoted template does not size the
issue. A T-shirt size anywhere in the body wins over a level word, because it is the more precise
of the two; otherwise the first declaration counts. Anything else is sized by the model as before.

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

#: The label: "Level of effort" or "Effort", any case, not glued to a word or hyphen before it
#: (so "low-effort" is not a label), then only markdown punctuation and spaces (``**``, ``|``,
#: ``:``, ``-``, ``_``, ``=``, dashes).
_LABEL = r"(?<![\w-])(?:level\s+of\s+)?effort[\s*_|:=\-\u2013\u2014]*"

#: Every value either form allows — what may follow a value to make it a range.
_ANY_VALUE = r"(?:xs|xl|s|m|l|low|medium|mid|high)\b"

#: After a value: not the start of a range such as ``-Medium``, ``/ L`` or `` to High``.
_NOT_A_RANGE = rf"(?!\s*(?:-|/|\u2013|\u2014|\bto\b|\bor\b)\s*{_ANY_VALUE})"

#: A declared T-shirt size. ``XS`` and ``XL`` are tried before ``S`` and ``L`` so the longer
#: size wins.
_DECLARED_SIZE = re.compile(
    rf"{_LABEL}\b(XS|XL|S|M|L)\b{_NOT_A_RANGE}",
    re.IGNORECASE,
)

#: A declared level word — *Low*, *Medium*, *Mid* or *High* — mapped by :data:`LEVEL_EFFORTS`.
_DECLARED_LEVEL = re.compile(
    rf"{_LABEL}\b(low|medium|mid|high)\b{_NOT_A_RANGE}",
    re.IGNORECASE,
)

#: The size each level word stands for.
LEVEL_EFFORTS: dict[str, Effort] = {
    "low": "s",
    "medium": "m",
    "mid": "m",
    "high": "l",
}

#: A fenced code block's opening or closing line: three or more backticks or tildes.
_FENCE = re.compile(r"^\s*(```|~~~)")


def _prose_lines(body: str) -> list[str]:
    """The body's lines outside fenced code blocks.

    Args:
        body: The issue body.

    Returns:
        Every line that is not a fence or inside one. An unclosed fence hides the rest of the
        body, as a markdown renderer would.
    """
    lines: list[str] = []
    fence: str | None = None
    for line in body.splitlines():
        opening = _FENCE.match(line)
        if opening is not None:
            marker = opening.group(1)
            if fence is None:
                fence = marker
            elif marker == fence:
                fence = None
            continue
        if fence is None:
            lines.append(line)
    return lines


def declared_effort(body: str | None) -> tuple[Effort, str] | None:
    """The size an issue body declares, and the line that declares it.

    Args:
        body: The issue body, or ``None`` when the issue has none.

    Returns:
        The declared effort (lower case, one of :data:`EFFORTS`) and the stripped line it was
        read from, or ``None`` when the body declares no size. The first T-shirt size wins;
        failing one, the first level word (:data:`LEVEL_EFFORTS`).
    """
    if not body:
        return None

    level: tuple[Effort, str] | None = None
    for line in _prose_lines(body):
        size = _DECLARED_SIZE.search(line)
        if size is not None:
            effort = size.group(1).lower()
            if effort in EFFORTS:
                return cast("Effort", effort), line.strip()
        if level is None:
            word = _DECLARED_LEVEL.search(line)
            if word is not None:
                level = LEVEL_EFFORTS[word.group(1).lower()], line.strip()

    return level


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
