import json
import os
import shutil
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi.testclient import TestClient

from impact import api as api_mod
from impact.api import app
from impact.classification_evaluation import evaluate_classification_dataset
from impact.history import HistoryStore
from impact.performance_evaluation import run_performance_evaluation
from impact.registry import (
    ConsumerRegistryStore,
    ConsumerSubscription,
    RegisteredConsumer,
    resolve_consumer_impacts,
)


class ClassificationDatasetTests(unittest.TestCase):
    def test_larger_labeled_dataset_covers_request_response_operations_and_schemas(self):
        result = evaluate_classification_dataset()
        self.assertEqual(result["total_cases"], 24)
        self.assertEqual(result["measured_changes"], 24)
        self.assertEqual(result["accuracy"], 1.0)
        self.assertEqual(result["macro_average"]["f1"], 1.0)
        matrix = result["confusion_matrix_rows_expected_columns_actual"]
        for label in ("non_breaking", "potentially_breaking", "breaking"):
            self.assertGreater(matrix[label][label], 0)
            self.assertEqual(sum(matrix[label].values()), matrix[label][label])
        self.assertEqual(sum(matrix[label][label] for label in matrix), 24)

    def test_performance_runner_returns_repeatable_sample_structure(self):
        result = run_performance_evaluation((5, 10), warmups=1, repeats=2)
        self.assertEqual(result["warmups_per_size"], 1)
        self.assertEqual(result["measured_repeats_per_size"], 2)
        self.assertEqual([item["endpoints"] for item in result["results"]], [5, 10])
        for item in result["results"]:
            self.assertEqual(item["changes_detected"], 1)
            self.assertEqual(len(item["samples_ms"]), 2)
            self.assertLessEqual(item["min_ms"], item["median_ms"])
            self.assertLessEqual(item["median_ms"], item["max_ms"])


class EndToEndWorkflowTests(unittest.TestCase):
    def test_upload_analyze_impact_what_if_and_frontend_exports(self):
        with TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            original_registry, original_history = api_mod.registry_store, api_mod.history_store
            api_mod.registry_store = ConsumerRegistryStore(root / "consumers.json")
            api_mod.history_store = HistoryStore(root / "history.json")
            try:
                with TestClient(app) as client:
                    registrations = [
                        {
                            "consumer_id": "portal",
                            "consumer_name": "Web <Portal>",
                            "tier": "critical",
                            "owner": "Web Team",
                            "subscriptions": [{
                                "endpoint": "GET /invoices/{id}",
                                "required_fields": ["amount"],
                            }],
                            "depends_on": [],
                        },
                        {
                            "consumer_id": "cascade-a",
                            "consumer_name": "Cascade A",
                            "depends_on": ["portal"],
                        },
                        {
                            "consumer_id": "cascade-b",
                            "consumer_name": "Cascade B",
                            "depends_on": ["cascade-a"],
                        },
                        {
                            "consumer_id": "cascade-c",
                            "consumer_name": "Cascade C",
                            "depends_on": ["cascade-b"],
                        },
                    ]
                    for consumer in registrations:
                        registered = client.post("/api/consumers", json=consumer)
                        self.assertEqual(registered.status_code, 200, registered.text)

                    baseline = {
                        "openapi": "3.1.0",
                        "info": {"title": "Billing & Payments API", "version": "1.0"},
                        "paths": {"/invoices/{id}": {"get": {"responses": {
                            "200": {"description": "Invoice", "content": {
                                "application/json": {"schema": {"$ref": "#/components/schemas/Invoice"}}
                            }},
                        }}}},
                        "components": {"schemas": {"Invoice": {
                            "type": "object",
                            "required": ["id"],
                            "properties": {"id": {"type": "string"}, "amount": {"type": "number"}},
                        }}},
                    }
                    proposed = json.loads(json.dumps(baseline))
                    proposed["info"]["version"] = "2.0"
                    proposed["components"]["schemas"]["Invoice"]["properties"].pop("amount")
                    analyze_response = client.post("/api/analyze-specs", json={
                        "baseline_spec": json.dumps(baseline),
                        "proposed_spec": json.dumps(proposed),
                        "save_to_history": True,
                    })
                    self.assertEqual(analyze_response.status_code, 200, analyze_response.text)
                    report = analyze_response.json()
                    self.assertEqual(report["metadata"]["total_changes"], 1)
                    self.assertEqual(report["metadata"]["api_title"], "Billing & Payments API")
                    self.assertEqual(report["gate"], "BLOCK_RELEASE")
                    change = report["report"]["input"]["changes"][0]
                    self.assertEqual(change["classification"], "potentially_breaking")
                    self.assertEqual(change["field"], "amount")
                    impacts = {impact["consumer_id"]: impact["status"] for impact in change["impacts"]}
                    self.assertEqual(impacts["portal"], "confirmed_direct")
                    self.assertEqual(
                        {cid for cid, status in impacts.items() if status == "potential_downstream"},
                        {"cascade-a", "cascade-b", "cascade-c"},
                    )
                    self.assertEqual(report["report"]["risk"]["release_score"], 70)

                    change_id = change["change_id"]
                    what_if_response = client.post("/api/what-if-specs", json={
                        "baseline_spec": json.dumps(baseline),
                        "proposed_spec": json.dumps(proposed),
                        "reverted_change_ids": [change_id],
                    })
                    self.assertEqual(what_if_response.status_code, 200, what_if_response.text)
                    what_if = what_if_response.json()
                    self.assertEqual(what_if["baseline_gate"], "BLOCK_RELEASE")
                    self.assertEqual(what_if["scenario_gate"], "SAFE_TO_SHIP")
                    self.assertEqual(what_if["score_delta"], -70)
                    self.assertEqual(what_if["scenario"]["input"]["changes"], [])

                    history = client.get("/api/history")
                    self.assertEqual(history.status_code, 200)
                    self.assertEqual(len(history.json()), 1)
                    self.assertEqual(history.json()[0]["gate"], "BLOCK_RELEASE")

                node = shutil.which("node")
                if node is None:
                    self.skipTest("Node.js is required to exercise browser download exports")
                report_path = root / "workflow-report.json"
                report_path.write_text(json.dumps(report), encoding="utf-8")
                frontend = Path(__file__).resolve().parents[1] / "frontend"
                env = os.environ.copy()
                env["API_WORKFLOW_REPORT"] = str(report_path)
                exported = subprocess.run(
                    [node, "--test", "tests/exportReport.test.mjs"],
                    cwd=frontend,
                    env=env,
                    capture_output=True,
                    text=True,
                    check=False,
                )
                self.assertEqual(exported.returncode, 0, exported.stdout + exported.stderr)
                self.assertIn("pass 3", exported.stdout)
            finally:
                api_mod.registry_store, api_mod.history_store = original_registry, original_history


class RobustnessTests(unittest.TestCase):
    def test_malformed_specs_missing_fields_and_invalid_api_requests(self):
        with TemporaryDirectory() as tmpdir:
            old_registry, old_history = api_mod.registry_store, api_mod.history_store
            api_mod.registry_store = ConsumerRegistryStore(Path(tmpdir) / "consumers.json")
            api_mod.history_store = HistoryStore(Path(tmpdir) / "history.json")
            try:
                valid = json.dumps({"openapi": "3.1.0", "info": {"title": "x", "version": "1"}, "paths": {}})
                with TestClient(app) as client:
                    malformed_yaml = client.post("/api/analyze-specs", json={
                        "baseline_spec": "not: [valid", "proposed_spec": valid,
                        "save_to_history": False,
                    })
                    self.assertEqual(malformed_yaml.status_code, 400)
                    missing_paths = client.post("/api/analyze-specs", json={
                        "baseline_spec": json.dumps({"openapi": "3.1.0"}),
                        "proposed_spec": valid,
                        "save_to_history": False,
                    })
                    self.assertEqual(missing_paths.status_code, 400)
                    missing_request_field = client.post("/api/analyze-specs", json={
                        "baseline_spec": valid,
                        "save_to_history": False,
                    })
                    self.assertEqual(missing_request_field.status_code, 422)
                    incomplete_change = client.post("/api/analyze", json={"changes": [{}]})
                    self.assertEqual(incomplete_change.status_code, 422)
                    invalid_enum = client.post("/api/analyze", json={
                        "changes": [{
                            "change_id": "bad", "endpoint": "GET /x", "kind": "removed",
                            "rule_id": "R-1", "classification": "unknown", "impacts": [],
                        }]
                    })
                    self.assertEqual(invalid_enum.status_code, 422)
                    invalid_what_if = client.post("/api/what-if-specs", json={
                        "baseline_spec": valid, "proposed_spec": valid,
                        "reverted_change_ids": "not-a-list",
                    })
                    self.assertEqual(invalid_what_if.status_code, 422)
            finally:
                api_mod.registry_store, api_mod.history_store = old_registry, old_history

    def test_large_spec_scans_many_endpoints_and_returns_a_bounded_change_set(self):
        with TemporaryDirectory() as tmpdir:
            old_registry, old_history = api_mod.registry_store, api_mod.history_store
            api_mod.registry_store = ConsumerRegistryStore(Path(tmpdir) / "consumers.json")
            api_mod.history_store = HistoryStore(Path(tmpdir) / "history.json")
            try:
                baseline = {
                    "openapi": "3.1.0",
                    "info": {"title": "Large API", "version": "1"},
                    "paths": {},
                }
                proposed = json.loads(json.dumps(baseline))
                for index in range(250):
                    path = f"/records/{index}"
                    response_type = "integer" if index == 125 else "string"
                    baseline["paths"][path] = {"get": {"responses": {
                        "200": {"description": "ok", "content": {"application/json": {
                            "schema": {"type": "object", "properties": {"value": {"type": "string"}}}
                        }}}
                    }}}
                    proposed["paths"][path] = {"get": {"responses": {
                        "200": {"description": "ok", "content": {"application/json": {
                            "schema": {"type": "object", "properties": {"value": {"type": response_type}}}
                        }}}
                    }}}
                with TestClient(app) as client:
                    response = client.post("/api/analyze-specs", json={
                        "baseline_spec": json.dumps(baseline),
                        "proposed_spec": json.dumps(proposed),
                        "save_to_history": False,
                    })
                self.assertEqual(response.status_code, 200, response.text)
                result = response.json()
                self.assertEqual(result["metadata"]["endpoints_scanned"], 250)
                self.assertEqual(result["metadata"]["total_changes"], 1)
                self.assertEqual(result["report"]["input"]["changes"][0]["classification"], "breaking")
            finally:
                api_mod.registry_store, api_mod.history_store = old_registry, old_history

    def test_diamond_cycle_and_dangling_dependencies_do_not_duplicate_impacts(self):
        consumers = [
            RegisteredConsumer(
                consumer_id="root", consumer_name="Root",
                subscriptions=(ConsumerSubscription(endpoint="DELETE /orders/{id}", required_fields=("id",)),),
                depends_on=("join",),
            ),
            RegisteredConsumer(consumer_id="left", consumer_name="Left", depends_on=("root",)),
            RegisteredConsumer(consumer_id="right", consumer_name="Right", depends_on=("root",)),
            RegisteredConsumer(consumer_id="join", consumer_name="Join", depends_on=("left", "right")),
            RegisteredConsumer(consumer_id="orphan", consumer_name="Orphan", depends_on=("missing",)),
        ]
        impacts = resolve_consumer_impacts(
            "DELETE /orders/{id}", "operation_removed", None, consumers
        )
        statuses = {impact.consumer_id: impact.status.value for impact in impacts}
        self.assertEqual(len(impacts), 4)
        self.assertEqual(statuses["root"], "confirmed_direct")
        self.assertEqual(statuses["left"], "potential_downstream")
        self.assertEqual(statuses["right"], "potential_downstream")
        self.assertEqual(statuses["join"], "potential_downstream")
        self.assertNotIn("orphan", statuses)


if __name__ == "__main__":
    unittest.main()
