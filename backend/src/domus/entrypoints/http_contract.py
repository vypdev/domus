"""Common strict wire models are separate from application and domain records."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from domus.domain.identity import MAX_REVISION


def revision_pattern(*, allow_zero: bool) -> str:
    # JSON Schema applies a numeric maximum to numbers only. For a decimal
    # string, match shorter values and each prefix that first falls below the limit.
    maximum = str(MAX_REVISION)
    alternatives = ["0"] if allow_zero else []
    alternatives.extend((f"[1-9][0-9]{{0,{len(maximum) - 2}}}", maximum))
    for index, digit in enumerate(maximum):
        first_digit = 1 if index == 0 else 0
        last_digit = int(digit) - 1
        if first_digit <= last_digit:
            remaining = len(maximum) - index - 1
            alternatives.append(
                f"{maximum[:index]}[{first_digit}-{last_digit}][0-9]{{{remaining}}}"
            )
    return "^(?:" + "|".join(alternatives) + ")$"


PositiveRevision = Annotated[
    int,
    Field(
        ge=1,
        le=2**63 - 1,
        json_schema_extra={"minimum": 1, "maximum": 2**63 - 1, "format": "int64"},
    ),
]
NonnegativeRevision = Annotated[
    int,
    Field(
        ge=0,
        le=2**63 - 1,
        json_schema_extra={"minimum": 0, "maximum": 2**63 - 1, "format": "int64"},
    ),
]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, from_attributes=True)


class ErrorResponse(StrictModel):
    state: Literal["blocked"]
    code: str
    message: str
    action_required: str
    correlation_id: str
