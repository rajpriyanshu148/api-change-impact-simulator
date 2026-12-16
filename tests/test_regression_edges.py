import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient

from impact import api as api_mod
from impact.api import app, release_gate
from impact.history import HistoryStore
from impact.models import (
    AnalysisInput,
    Change,
    Classification,
    ConsumerImpact,
    ImpactStatus,
)
from impact.openapi_diff import diff_openapi_specs, resolve_ref
from impact.registry import (
    ConsumerRegistryStore,
    ConsumerSubscription,
    RegisteredConsumer,
    resolve_consumer_impacts,
)
from impact.risk import score_release


class SchemaResolutionRegressionTests(unittest.TestCase):
    def test_allof_and_refs_flatten_fields_for_type_comparison(self):
        def document(version, amount_type):
            return {
                "openapi": "3.1.0",
                "info": {"title": "Invoices", "version": version},
                "paths": {
                    "/invoices/{id}": {
                        "get": {
                            "responses": {
                                "200": {
                                    "description": "Invoice",
                                    "content": {
                                        "application/json": {
                                            "schema": {
                                                "$ref": "#/components/schemas/Invoice"
                                            }
                                        }
                                    },
                                }
                            }
                        }
                    }
                },
                "components": {
                    "schemas": {
                        "BaseInvoice": {
                            "type": "object",
                            "properties": {"id": {"type": "string"}},
                        },
                        "Invoice": {
                            "allOf": [
                                {"$ref": "#/components/schemas/BaseInvoice"},
                                {
                                    "type": "object",
                                    "properties": {"amount": {"type": amount_type}},
                                },
                            ]
                        },
                    }
                },
            }

        analysis, metadata = diff_openapi_specs(
            document("1.0", "integer"), document("2.0", "string"), []
        )
        self.assertEqual(metadata["total_changes"], 1)
        change = analysis.changes[0]
        self.assertEqual(change.kind, "response_type_changed")
        self.assertEqual(change.field, "amount")

    def test_cyclic_local_refs_terminate_without_recursion_error(self):
        document = {
            "components": {
                "schemas": {
                    "Alpha": {"$ref": "#/components/schemas/Beta"},
                    "Beta": {"$ref": "#/components/schemas/Alpha"},
                }
            }
        }
        self.assertEqual(
            resolve_ref(document, {"$ref": "#/components/schemas/Alpha"}), {}
        )


class DependencyAndRiskRegressionTests(unittest.TestCase):
    def test_cyclic_depends_on_graph_marks_each_downstream_consumer_once(self):
        consumers = [
            RegisteredConsumer(
                consumer_id="direct",
                consumer_name="Direct Client",
                subscriptions=(
                    ConsumerSubscription(
                        endpoint="GET /users/{id}", required_fields=("email",)
                    ),
                ),
                depends_on=("downstream-c",),
            ),
            RegisteredConsumer(
                consumer_id="downstream-b",
                consumer_name="Downstream B",
                depends_on=("direct",),
            ),
            RegisteredConsumer(
                consumer_id="downstream-c",
                consumer_name="Downstream C",
                depends_on=("downstream-b",),
            ),
        ]
        impacts = resolve_consumer_impacts(
            "GET /users/{id}", "response_property_removed", "email", consumers
        )
        statuses = {impact.consumer_id: impact.status for impact in impacts}
        self.assertEqual(len(impacts), 3)
        self.assertEqual(statuses["direct"], ImpactStatus.CONFIRMED_DIRECT)
        self.assertEqual(statuses["downstream-b"], ImpactStatus.POTENTIAL_DOWNSTREAM)
        self.assertEqual(statuses["downstream-c"], ImpactStatus.POTENTIAL_DOWNSTREAM)

    def test_risk_points_and_69_70_release_gate_boundary(self):
        impacts = [
            ConsumerImpact(
                consumer_id="direct",
                consumer_name="Direct",
                status=ImpactStatus.CONFIRMED_DIRECT,
            ),
            *[
                ConsumerImpact(
                    consumer_id=f"cascade-{index}",
                    consumer_name=f"Cascade {index}",
                    status=ImpactStatus.POTENTIAL_DOWNSTREAM,
                )
                for index in range(3)
            ],
        ]
        change = Change(
            change_id="change-1",
            endpoint="GET /users/{id}",
            kind="response_property_removed",
            field="email",
            rule_id="RESP-PROP-REMOVE-001",
            classification=Classification.POTENTIAL,
            impacts=tuple(impacts),
        )
        scored = score_release(AnalysisInput(changes=(change,)))
        self.assertEqual(scored.release_score, 70)
        self.assertEqual(scored.changes[0].base_points, 30)
        self.assertEqual(scored.changes[0].direct_points, 25)
        self.assertEqual(scored.changes[0].downstream_points, 15)
        self.assertEqual(release_gate(69), "REVIEW_REQUIRED")
        self.assertEqual(release_gate(70), "BLOCK_RELEASE")


class RemainingApiAndStorageRegressionTests(unittest.TestCase):
    def test_consumer_reset_and_history_delete_routes(self):
        with TemporaryDirectory() as tmpdir:
            registry = ConsumerRegistryStore(Path(tmpdir) / "consumers.json")
            history = HistoryStore(Path(tmpdir) / "history.json")
            old_registry, old_history = api_mod.registry_store, api_mod.history_store
            api_mod.registry_store, api_mod.history_store = registry, history
            try:
                with TestClient(app) as client:
                    client.post(
                        "/api/consumers",
                        json={
                            "consumer_id": "temporary",
                            "consumer_name": "Temporary Client",
                            "subscriptions": [],
                            "depends_on": [],
                        },
                    )
                    reset = client.post("/api/consumers/reset")
                    self.assertEqual(reset.status_code, 200)
                    self.assertNotIn("temporary", {c["consumer_id"] for c in reset.json()})
                    self.assertTrue(registry.path.exists())

                    history.record_analysis(
                        api_title="Users API",
                        baseline_version="1",
                        proposed_version="2",
                        release_score=70,
                        gate="BLOCK_RELEASE",
                        total_changes=1,
                        baseline_spec="{}",
                        proposed_spec="{}",
                    )
                    entry_id = client.get("/api/history").json()[0]["id"]
                    deleted = client.delete(f"/api/history/{entry_id}")
                    self.assertEqual(deleted.status_code, 200)
                    self.assertEqual(deleted.json(), [])

                    history.record_analysis(
                        api_title="Orders API",
                        baseline_version="1",
                        proposed_version="2",
                        release_score=0,
                        gate="SAFE_TO_SHIP",
                        total_changes=0,
                        baseline_spec="{}",
                        proposed_spec="{}",
                    )
                    cleared = client.delete("/api/history")
                    self.assertEqual(cleared.status_code, 200)
                    self.assertEqual(cleared.json(), [])
                    self.assertEqual(history.list_entries(), [])

                    evaluation = client.get("/api/evaluation")
                    self.assertEqual(evaluation.status_code, 200)
                    self.assertIn("cases", evaluation.json())
                    self.assertEqual(evaluation.json()["classification"]["total_cases"], 24)
            finally:
                api_mod.registry_store, api_mod.history_store = old_registry, old_history

    def test_consumer_store_uses_tmpdir_when_local_data_is_read_only(self):
        with TemporaryDirectory() as tmpdir:
            local_data_dir = Path(__file__).resolve().parents[1] / "data"
            original_mkdir = Path.mkdir

            def deny_local_data(self, *args, **kwargs):
                if self == local_data_dir:
                    raise PermissionError("simulated read-only application directory")
                return original_mkdir(self, *args, **kwargs)

            with patch.dict(os.environ, {"TMPDIR": tmpdir}), patch(
                "impact.registry.Path.mkdir", new=deny_local_data
            ):
                store = ConsumerRegistryStore()
                consumers = store.list_consumers()
                self.assertTrue(consumers)
                self.assertEqual(
                    store.path,
                    Path(tmpdir) / "api_impact_data" / "consumers.json",
                )
                self.assertTrue(store.path.exists())
                self.assertEqual(len(store.list_consumers()), len(consumers))

                history = HistoryStore()
                entry = history.record_analysis(
                    api_title="Fallback History",
                    baseline_version="1",
                    proposed_version="2",
                    release_score=0,
                    gate="SAFE_TO_SHIP",
                    total_changes=0,
                    baseline_spec="{}",
                    proposed_spec="{}",
                )
                self.assertEqual(
                    history.path,
                    Path(tmpdir) / "api_impact_data" / "history.json",
                )
                self.assertEqual(history.list_entries(), [entry])


if __name__ == "__main__":
    unittest.main()
