from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator


Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Classification(StrEnum):
    NON_BREAKING = "non_breaking"
    POTENTIAL = "potentially_breaking"
    BREAKING = "breaking"


class ImpactStatus(StrEnum):
    CONFIRMED_DIRECT = "confirmed_direct"
    POTENTIAL_DIRECT = "potential_direct"
    POTENTIAL_DOWNSTREAM = "potential_downstream"
    NO_CONFIRMED_IMPACT = "no_confirmed_impact"


class ConsumerImpact(Record):
    consumer_id: Label
    consumer_name: Label
    status: ImpactStatus


class Change(Record):
    change_id: Label
    endpoint: Label
    kind: Label
    field: Label | None = None
    rule_id: Label
    classification: Classification
    impacts: tuple[ConsumerImpact, ...] = Field(default=(), max_length=200)


class AnalysisInput(Record):
    changes: tuple[Change, ...] = Field(max_length=100)

    @model_validator(mode="after")
    def validate_ids(self):
        ids = set()
        names = {}
        for change in self.changes:
            if change.change_id in ids:
                raise ValueError("Change IDs must be unique within an analysis")
            ids.add(change.change_id)
            for impact in change.impacts:
                name = names.setdefault(impact.consumer_id, impact.consumer_name)
                if name != impact.consumer_name:
                    raise ValueError("A consumer ID must consistently identify the same name")
        return self
