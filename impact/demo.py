"""Small, intentionally scoped adapter for the synopsis examples."""

from copy import deepcopy

from .models import AnalysisInput, Change, Classification, ConsumerImpact, ImpactStatus

ENDPOINT = "GET /users/{id}"
PATH = "/users/{id}"
VERSIONS = {
    "1.0.0": ("id", "name", "email"),
    "1.1.0": ("id", "name"),
    "1.2.0": ("id", "name", "nickname"),
}
REGISTRY = {
    "mobile": ("Mobile App", {"id", "name", "email"}),
    "web": ("Web Dashboard", {"id", "name"}),
}


def spec(version: str) -> dict:
    properties = {field: {"type": "string"} for field in VERSIONS[version]}
    schema = {"type": "object", "properties": properties, "required": ["id", "name"]}
    return {
        "openapi": "3.1.0",
        "info": {"title": "Users API", "version": version},
        "paths": {PATH: {"parameters": [{"name": "id", "in": "path",
                                       "required": True, "schema": {"type": "string"}}],
                         "get": {"responses": {"200": {
            "description": "One user", "content": {"application/json": {"schema": schema}},
        }}}}},
    }


def properties(document: dict) -> dict:
    response = document["paths"][PATH]["get"]["responses"]["200"]
    return response["content"]["application/json"]["schema"]["properties"]


def demo_diff(old: dict, proposed: dict, downstream: bool = False) -> AnalysisInput:
    if "get" not in proposed["paths"].get(PATH, {}):
        if "get" not in old["paths"].get(PATH, {}):
            return AnalysisInput(changes=())
        return AnalysisInput(changes=(Change(
            change_id="demo-remove-operation", endpoint=ENDPOINT,
            kind="operation_removed", rule_id="DEMO-OP-REMOVE-001",
            classification=Classification.BREAKING,
            impacts=tuple(
                ConsumerImpact(consumer_id=consumer_id, consumer_name=name,
                               status=ImpactStatus.CONFIRMED_DIRECT)
                for consumer_id, (name, _) in REGISTRY.items()
            ),
        ),))
    before, after = properties(old), properties(proposed)
    changes = []
    for field in sorted(before.keys() - after.keys()):
        impacts = [
            ConsumerImpact(
                consumer_id=consumer_id, consumer_name=name,
                status=(ImpactStatus.CONFIRMED_DIRECT if field in required
                        else ImpactStatus.NO_CONFIRMED_IMPACT),
            )
            for consumer_id, (name, required) in REGISTRY.items()
        ]
        if downstream and any(item.status == ImpactStatus.CONFIRMED_DIRECT for item in impacts):
            impacts.append(ConsumerImpact(consumer_id="reporting", consumer_name="Reporting Service",
                                          status=ImpactStatus.POTENTIAL_DOWNSTREAM))
        changes.append(Change(
            change_id=f"demo-remove-{field}", endpoint=ENDPOINT, field=field,
            kind="response_property_removed", rule_id="RESP-PROP-REMOVE-001",
            classification=Classification.POTENTIAL, impacts=tuple(impacts),
        ))
    for field in sorted(after.keys() - before.keys()):
        impacts = tuple(
            ConsumerImpact(consumer_id=consumer_id, consumer_name=name,
                           status=ImpactStatus.NO_CONFIRMED_IMPACT)
            for consumer_id, (name, _) in REGISTRY.items()
        )
        changes.append(Change(
            change_id=f"demo-add-{field}", endpoint=ENDPOINT, field=field,
            kind="response_property_added", rule_id="RESP-PROP-ADD-001",
            classification=Classification.NON_BREAKING, impacts=impacts,
        ))
    return AnalysisInput(changes=tuple(changes))


def restore_email(old: dict, proposed: dict) -> dict:
    scenario = deepcopy(proposed)
    properties(scenario)["email"] = deepcopy(properties(old)["email"])
    return scenario
