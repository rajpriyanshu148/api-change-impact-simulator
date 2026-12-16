"""Run labelled cases through FastAPI and print reproducible JSON."""

import json
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from .api import app
from .classification_evaluation import evaluate_classification_dataset
from .demo import properties, restore_email, spec


def consumer(consumer_id, status):
    return {"consumer_id": consumer_id, "consumer_name": consumer_id, "status": status}


def breaking_fixture(impacts):
    return {"change_id": "remove-operation", "endpoint": "GET /users/{id}",
            "kind": "operation_removed", "rule_id": "DEMO-OP-REMOVE-001",
            "classification": "breaking", "impacts": impacts}


def review(report):
    score = report["risk"]["changes"][0]
    return {
        "classification": score["classification"], "rule": score["rule_id"],
        "release_score": report["risk"]["release_score"],
        "impacts": {item["consumer_id"]: item["status"]
                    for item in report["input"]["changes"][0]["impacts"]},
    }


def run_evaluation():
    results = []

    def record(case_id, expected, actual):
        results.append({"case_id": case_id, "expected": expected, "actual": actual,
                        "passed": expected == actual})

    with TestClient(app) as client:
        def get(path):
            response = client.get(path)
            response.raise_for_status()
            return response.json()

        def analyze(changes, ai=False):
            response = client.post("/analyze", json={"changes": changes, "explain_with_ai": ai})
            response.raise_for_status()
            return response.json()

        removed = get("/demo/remove-email")
        added = get("/demo/add-nickname")
        record("TC-RESP-REMOVE-01", {
            "classification": "potentially_breaking", "rule": "RESP-PROP-REMOVE-001",
            "release_score": 55,
            "impacts": {"mobile": "confirmed_direct", "web": "no_confirmed_impact"},
        }, review(removed))
        record("TC-RESP-ADD-01", {
            "classification": "non_breaking", "rule": "RESP-PROP-ADD-001",
            "release_score": 0,
            "impacts": {"mobile": "no_confirmed_impact", "web": "no_confirmed_impact"},
        }, review(added))
        removed_operation = review(get("/demo/remove-operation"))
        record("TC-DEMO-OP-01", {
            "classification": "breaking", "rule": "DEMO-OP-REMOVE-001",
            "release_score": 100,
            "impacts": {"mobile": "confirmed_direct", "web": "confirmed_direct"},
        }, removed_operation)
        breaking = breaking_fixture([consumer("mobile", "confirmed_direct")])
        reg = analyze([breaking])
        record("TC-RISK-01", {"score": 85, "classification": "breaking"},
               {"score": reg["risk"]["release_score"], "classification": review(reg)["classification"]})

        downstream = get("/demo/downstream")
        record("TC-RISK-02", {"score": 60, "reporting": "potential_downstream"},
               {"score": review(downstream)["release_score"],
                "reporting": review(downstream)["impacts"]["reporting"]})

        change = downstream["input"]["changes"][0]
        change["impacts"] += [change["impacts"][-1], {
            **change["impacts"][0], "status": "potential_downstream",
        }]
        dedup = analyze([change])["risk"]["changes"][0]
        record("TC-RISK-03", {"score": 60, "downstream": ["reporting"]},
               {"score": dedup["score"], "downstream": dedup["additional_downstream_ids"]})

        capped = breaking_fixture(
            [consumer(f"direct-{index}", "confirmed_direct") for index in range(3)]
            + [consumer(f"downstream-{index}", "potential_downstream") for index in range(4)]
        )
        total = analyze([*added["input"]["changes"], capped])["risk"]
        breakdown = total["changes"][1]
        record("TC-RISK-04", [60, 40, 15, 115, 100, 100], [
            breakdown["base_points"], breakdown["direct_points"], breakdown["downstream_points"],
            breakdown["uncapped_score"], breakdown["score"], total["release_score"],
        ])

        removal = removed["input"]["changes"]
        expected = removed["explanations"][0]["statements"]
        with patch("impact.api.configured_orderer", return_value=lambda facts: [
            fact.evidence_id for fact in reversed(facts)
        ]):
            ordered = analyze(removal, ai=True)["explanations"][0]
        record("TC-AI-01", ["ai_ordered", expected[::-1]], [ordered["source"], ordered["statements"]])
        with patch("impact.api.configured_orderer", return_value=lambda _: ["unknown"]):
            fallback = analyze(removal, ai=True)["explanations"][0]
        record("TC-AI-02", ["invalid_evidence_order", expected],
               [fallback["fallback_reason"], fallback["statements"]])

        def timeout(_):
            raise httpx.ReadTimeout("Simulated request timeout")

        with patch("impact.api.configured_orderer", return_value=timeout):
            fallback = analyze(removal, ai=True)["explanations"][0]
        record("TC-AI-03", ["model_unavailable_or_malformed", expected],
               [fallback["fallback_reason"], fallback["statements"]])

        baseline_spec = spec("1.1.0")
        scenario_spec = restore_email(spec("1.0.0"), baseline_spec)
        comparison = get("/demo-what-if")
        record("TC-SIM-01", [55, 0, -55, False, True, []], [
            comparison["baseline"]["risk"]["release_score"],
            comparison["scenario"]["risk"]["release_score"],
            comparison["score_delta"], "email" in properties(baseline_spec),
            "email" in properties(scenario_spec), comparison["scenario"]["input"]["changes"],
        ])
        direct_comparison = client.post("/what-if", json={
            "baseline": removed["input"], "scenario": added["input"],
        })
        direct_comparison.raise_for_status()
        record("TC-API-01", -55, direct_comparison.json()["score_delta"])
        invalid = client.post("/analyze", json={"changes": removal * 2})
        record("TC-API-02", 422, invalid.status_code)
        record("TC-RISK-05", 0, analyze([])["risk"]["release_score"])

    classification = evaluate_classification_dataset()
    for case in classification["cases"]:
        results.append({
            "case_id": f"TC-CLS-{case['case_id']}",
            "expected": case["expected"],
            "actual": case["actual"],
            "passed": case["passed"],
        })

    return {
        "passed": sum(case["passed"] for case in results), "total": len(results),
        "classification": {key: value for key, value in classification.items() if key != "cases"},
        "ai": "Model responses simulated. No live model contacted.",
        "cases": results,
    }


if __name__ == "__main__":
    evaluation = run_evaluation()
    print(json.dumps(evaluation, indent=2))
    raise SystemExit(evaluation["passed"] != evaluation["total"])
