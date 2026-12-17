import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from impact.api import app
from impact.evaluate import run_evaluation
from impact.history import HistoryStore
from impact.openapi_diff import diff_openapi_specs
from impact.registry import ConsumerRegistryStore, ConsumerSubscription, RegisteredConsumer


class IntegrationTests(unittest.TestCase):
    def test_labelled_cases(self):
        evaluation = run_evaluation()
        for case in evaluation["cases"]:
            with self.subTest(case=case["case_id"]):
                self.assertEqual(case["actual"], case["expected"])

    def test_yaml_ref_and_multihop_graph(self):
        baseline_yaml = """
openapi: 3.1.0
info:
  title: Billing API
  version: "1.0.0"
paths:
  /invoices/{id}:
    get:
      responses:
        "200":
          description: Invoice
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Invoice"
components:
  schemas:
    Invoice:
      type: object
      required: [id, total]
      properties:
        id: { type: string }
        total: { type: integer }
"""
        proposed_yaml = """
openapi: 3.1.0
info:
  title: Billing API
  version: "2.0.0"
paths:
  /invoices/{id}:
    get:
      responses:
        "200":
          description: Invoice
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Invoice"
components:
  schemas:
    Invoice:
      type: object
      required: [id, total]
      properties:
        id: { type: string }
        total: { type: string }
"""
        consumers = [
            RegisteredConsumer(
                consumer_id="app",
                consumer_name="Core App",
                subscriptions=(
                    ConsumerSubscription(
                        endpoint="GET /invoices/{id}",
                        required_fields=("id", "total"),
                    ),
                ),
            ),
            RegisteredConsumer(
                consumer_id="warehouse",
                consumer_name="Data Warehouse",
                depends_on=("app",),
            ),
            RegisteredConsumer(
                consumer_id="finops",
                consumer_name="FinOps Alerts",
                depends_on=("warehouse",),
            ),
        ]
        analysis, meta = diff_openapi_specs(baseline_yaml, proposed_yaml, consumers)
        self.assertEqual(meta["counts"]["breaking"], 1)
        self.assertEqual(len(analysis.changes), 1)
        impacts = {i.consumer_id: i.status.value for i in analysis.changes[0].impacts}
        self.assertEqual(
            impacts,
            {
                "app": "confirmed_direct",
                "warehouse": "potential_downstream",
                "finops": "potential_downstream",
            },
        )

    def test_production_endpoints_specs_what_if_and_registry(self):
        with TemporaryDirectory() as tmpdir:
            temp_registry = ConsumerRegistryStore(Path(tmpdir) / "consumers.json")
            temp_history = HistoryStore(Path(tmpdir) / "history.json")
            from impact import api as api_mod

            orig_reg, orig_hist = api_mod.registry_store, api_mod.history_store
            api_mod.registry_store = temp_registry
            api_mod.history_store = temp_history
            try:
                with TestClient(app) as client:
                    health = client.get("/api/health")
                    self.assertEqual(health.status_code, 200)
                    self.assertEqual(health.json()["status"], "ok")

                    presets = client.get("/api/presets")
                    self.assertEqual(presets.status_code, 200)
                    first = presets.json()[0]

                    analyzed = client.post(
                        "/api/analyze-specs",
                        json={
                            "baseline_spec": first["baseline"],
                            "proposed_spec": first["proposed"],
                            "save_to_history": True,
                        },
                    )
                    self.assertEqual(analyzed.status_code, 200)
                    body = analyzed.json()
                    self.assertEqual(body["gate"], "REVIEW_REQUIRED")
                    self.assertGreater(body["report"]["risk"]["release_score"], 0)
                    change_ids = [
                        c["change_id"] for c in body["report"]["input"]["changes"]
                    ]
                    breaking_id = next(cid for cid in change_ids if "rem-email" in cid)

                    what_if = client.post(
                        "/api/what-if-specs",
                        json={
                            "baseline_spec": first["baseline"],
                            "proposed_spec": first["proposed"],
                            "reverted_change_ids": [breaking_id],
                        },
                    )
                    self.assertEqual(what_if.status_code, 200)
                    wi_data = what_if.json()
                    self.assertEqual(wi_data["scenario_gate"], "SAFE_TO_SHIP")
                    self.assertLess(wi_data["score_delta"], 0)

                    # Consumer CRUD
                    upserted = client.post(
                        "/api/consumers",
                        json={
                            "consumer_id": "cli-tool",
                            "consumer_name": "Developer CLI",
                            "tier": "internal",
                            "owner": "DX Team",
                            "subscriptions": [
                                {"endpoint": "GET /users/{id}", "required_fields": ["id"]}
                            ],
                            "depends_on": [],
                        },
                    )
                    self.assertEqual(upserted.status_code, 200)
                    self.assertTrue(any(c["consumer_id"] == "cli-tool" for c in upserted.json()))

                    deleted = client.delete("/api/consumers/cli-tool")
                    self.assertEqual(deleted.status_code, 200)
                    self.assertFalse(any(c["consumer_id"] == "cli-tool" for c in deleted.json()))

                    # History check
                    hist = client.get("/api/history")
                    self.assertEqual(hist.status_code, 200)
                    self.assertEqual(len(hist.json()), 1)

                    # Invalid OpenAPI error check
                    bad = client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": "not: [valid", "proposed_spec": "{}"},
                    )
                    self.assertEqual(bad.status_code, 400)
            finally:
                api_mod.registry_store = orig_reg
                api_mod.history_store = orig_hist

    def test_request_contract_breaking_rules(self):
        old_spec = {
            "openapi": "3.1.0",
            "info": {"title": "Auth", "version": "1.0.0"},
            "paths": {
                "/login": {
                    "post": {
                        "parameters": [
                            {"name": "tenant", "in": "query", "required": False, "schema": {"type": "string"}}
                        ],
                        "requestBody": {
                            "content": {
                                "application/json": {
                                    "schema": {
                                        "type": "object",
                                        "properties": {"pin": {"type": "integer"}},
                                    }
                                }
                            }
                        },
                        "responses": {"200": {"description": "OK"}},
                    }
                }
            },
        }
        new_spec = {
            "openapi": "3.1.0",
            "info": {"title": "Auth", "version": "2.0.0"},
            "paths": {
                "/login": {
                    "post": {
                        "parameters": [
                            {"name": "tenant", "in": "query", "required": True, "schema": {"type": "string"}}
                        ],
                        "requestBody": {
                            "content": {
                                "application/json": {
                                    "schema": {
                                        "type": "object",
                                        "properties": {"pin": {"type": "string"}},
                                    }
                                }
                            }
                        },
                        "responses": {"200": {"description": "OK"}},
                    }
                }
            },
        }
        consumers = [
            RegisteredConsumer(
                consumer_id="mobile",
                consumer_name="Mobile",
                subscriptions=(ConsumerSubscription(endpoint="POST /login", required_fields=()),),
            )
        ]
        analysis, meta = diff_openapi_specs(old_spec, new_spec, consumers)
        kinds = {c.kind for c in analysis.changes}
        self.assertEqual(kinds, {"request_became_required", "request_type_changed"})
        self.assertEqual(meta["counts"]["breaking"], 2)

    def test_project_guide_assistant(self):
        with TestClient(app) as client:
            resp = client.post(
                "/api/assistant",
                json={
                    "message": "Explain my current risk score",
                    "active_tab": "analyzer",
                    "context": {
                        "api_title": "Payments Checkout API",
                        "release_score": 100,
                        "gate": "BLOCK_RELEASE",
                        "total_changes": 1,
                        "consumers_count": 5,
                        "changes": [
                            {
                                "endpoint": "POST /checkout",
                                "field": "amount",
                                "rule_id": "RESP-TYPE-CHANGE-001",
                                "classification": "breaking",
                                "score": 100,
                                "affected_consumers": ["Mobile App (confirmed_direct)"],
                            }
                        ],
                    },
                },
            )
            self.assertEqual(resp.status_code, 200)
            body = resp.json()
            self.assertIn("100/100", body["reply"])
            self.assertIn("RESP-TYPE-CHANGE-001", body["reply"])
            self.assertEqual(body["action"]["tab"], "what-if")

            # Compound arbitrary technical question (not pre-fed chip)
            compound = client.post(
                "/api/assistant",
                json={
                    "message": "Does this use PostgreSQL or NetworkX for BFS?",
                    "active_tab": "analyzer",
                    "context": {},
                },
            )
            self.assertEqual(compound.status_code, 200)
            c_reply = compound.json()["reply"]
            self.assertIn("JSON", c_reply)
            self.assertIn("deque", c_reply)

            # Deployment / file architecture question
            deploy = client.post(
                "/api/assistant",
                json={
                    "message": "How do I publish live to Vercel or Docker?",
                    "active_tab": "analyzer",
                    "context": {},
                },
            )
            self.assertEqual(deploy.status_code, 200)
            self.assertIn("vercel.json", deploy.json()["reply"])

            # Concise greeting without dumping live snapshot
            hi = client.post(
                "/api/assistant",
                json={
                    "message": "hi",
                    "active_tab": "analyzer",
                    "context": {"api_title": "Users & Profile API", "release_score": 65},
                },
            )
            self.assertEqual(hi.status_code, 200)
            hi_reply = hi.json()["reply"]
            self.assertNotIn("65/100", hi_reply)
            self.assertLess(len(hi_reply), 120)

    def test_distinguishes_invalid_json_yaml_and_malformed_openapi(self):
        valid = '{"openapi": "3.1.0", "info": {"title": "OK", "version": "1"}, "paths": {}}'
        with TestClient(app) as client:
            bad_json = client.post(
                "/api/analyze-specs",
                json={"baseline_spec": '{"openapi": "3.1.0",', "proposed_spec": valid, "save_to_history": False},
            )
            self.assertEqual(bad_json.status_code, 400)
            self.assertIn("Invalid JSON", bad_json.json()["detail"])

            bad_yaml = client.post(
                "/api/analyze-specs",
                json={"baseline_spec": "openapi: 3.1.0\npaths: [unclosed", "proposed_spec": valid, "save_to_history": False},
            )
            self.assertEqual(bad_yaml.status_code, 400)
            self.assertIn("Invalid YAML", bad_yaml.json()["detail"])

            missing_paths = client.post(
                "/api/analyze-specs",
                json={"baseline_spec": '{"openapi": "3.1.0"}', "proposed_spec": valid, "save_to_history": False},
            )
            self.assertEqual(missing_paths.status_code, 400)
            self.assertIn("paths", missing_paths.json()["detail"])

            # Verify overall release score is strictly max(individual change scores)
            presets = client.get("/api/presets").json()
            payments = next(p for p in presets if p["id"] == "payments-checkout")
            with patch.dict(os.environ, {"OPENAI_API_KEY": "", "IMPACT_AI_MODEL": ""}):
                analyzed = client.post(
                    "/api/analyze-specs",
                    json={
                        "baseline_spec": payments["baseline"],
                        "proposed_spec": payments["proposed"],
                        "explain_with_ai": True,
                        "save_to_history": False,
                    },
                )
            self.assertEqual(analyzed.status_code, 200)
            payload = analyzed.json()
            self.assertIn("analyzed_at", payload["metadata"])
            self.assertIsInstance(payload["metadata"]["duration_ms"], (int, float))
            self.assertGreaterEqual(payload["metadata"]["duration_ms"], 0.0)
            rep = payload["report"]
            change_scores = [c["score"] for c in rep["risk"]["changes"]]
            self.assertEqual(rep["risk"]["release_score"], max(change_scores))
            self.assertGreater(len(set(change_scores)), 1)
            # Without OPENAI_API_KEY configured, AI ordering falls back to template
            self.assertTrue(all(e["source"] == "template" for e in rep["explanations"]))

    def test_downstream_score_reflects_registry_dependency_graph(self):
        with TemporaryDirectory() as tmpdir:
            from impact import api as api_mod
            orig_reg, orig_hist = api_mod.registry_store, api_mod.history_store
            api_mod.registry_store = ConsumerRegistryStore(Path(tmpdir) / "consumers.json")
            api_mod.history_store = HistoryStore(Path(tmpdir) / "history.json")
            try:
                with TestClient(app) as client:
                    presets = client.get("/api/presets").json()
                    users = next(p for p in presets if p["id"] == "users-service")

                    base_res = client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "save_to_history": False},
                    ).json()
                    email_score = next(
                        c for c in base_res["report"]["risk"]["changes"] if "rem-email" in c["change_id"]
                    )
                    self.assertEqual(email_score["additional_downstream_ids"], ["billing-sync", "reporting"])
                    self.assertEqual(email_score["downstream_points"], 10)
                    explanations_blob = " ".join(
                        stmt["text"]
                        for exp in base_res["report"]["explanations"]
                        for stmt in exp["statements"]
                    )
                    self.assertIn("Potentially breaking", explanations_blob)
                    self.assertIn("Non-breaking", explanations_blob)
                    self.assertNotIn("non breaking", explanations_blob.lower())

                    # Add a third downstream consumer depending on billing-sync -> +5 downstream points (total 15)
                    client.post(
                        "/api/consumers",
                        json={
                            "consumer_id": "audit-sink",
                            "consumer_name": "Audit Sink",
                            "tier": "internal",
                            "owner": "SecOps",
                            "subscriptions": [],
                            "depends_on": ["billing-sync"],
                        },
                    )
                    after_res = client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "save_to_history": False},
                    ).json()
                    updated_score = next(
                        c for c in after_res["report"]["risk"]["changes"] if "rem-email" in c["change_id"]
                    )
                    self.assertEqual(updated_score["additional_downstream_ids"], ["audit-sink", "billing-sync", "reporting"])
                    self.assertEqual(updated_score["downstream_points"], 15)
            finally:
                api_mod.registry_store = orig_reg
                api_mod.history_store = orig_hist

    def test_what_if_simulator_scenarios_and_validation(self):
        with TemporaryDirectory() as tmpdir:
            from impact import api as api_mod
            orig_reg, orig_hist = api_mod.registry_store, api_mod.history_store
            api_mod.registry_store = ConsumerRegistryStore(Path(tmpdir) / "consumers.json")
            api_mod.history_store = HistoryStore(Path(tmpdir) / "history.json")
            try:
                with TestClient(app) as client:
                    presets = client.get("/api/presets").json()
                    users = next(p for p in presets if p["id"] == "users-service")
                    payments = next(p for p in presets if p["id"] == "payments-checkout")

                    # Baseline Users & Profile API analysis
                    base_res = client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "save_to_history": False},
                    )
                    self.assertEqual(base_res.status_code, 200)
                    base_data = base_res.json()
                    self.assertEqual(base_data["report"]["risk"]["release_score"], 65)
                    self.assertEqual(base_data["gate"], "REVIEW_REQUIRED")
                    email_chg = next(c for c in base_data["report"]["input"]["changes"] if c.get("field") == "email")
                    avatar_chg = next(c for c in base_data["report"]["input"]["changes"] if c.get("field") == "avatar_url")
                    email_score = next(s for s in base_data["report"]["risk"]["changes"] if s["change_id"] == email_chg["change_id"])
                    self.assertEqual(email_score["base_points"], 30)
                    self.assertEqual(email_score["direct_points"], 25)
                    self.assertEqual(email_score["downstream_points"], 10)

                    # 1. No changes selected
                    none_res = client.post(
                        "/api/what-if-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "reverted_change_ids": []},
                    ).json()
                    self.assertEqual(none_res["scenario"]["risk"]["release_score"], 65)
                    self.assertEqual(none_res["scenario_gate"], "REVIEW_REQUIRED")
                    self.assertEqual(none_res["score_delta"], 0)
                    self.assertEqual(len(none_res["scenario"]["input"]["changes"]), 2)

                    # 2. Revert only the potentially breaking change (email) -> score 0 Safe to Ship
                    rev_email = client.post(
                        "/api/what-if-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "reverted_change_ids": [email_chg["change_id"]]},
                    ).json()
                    self.assertEqual(rev_email["scenario"]["risk"]["release_score"], 0)
                    self.assertEqual(rev_email["scenario_gate"], "SAFE_TO_SHIP")
                    self.assertEqual(rev_email["score_delta"], -65)
                    self.assertEqual([c["field"] for c in rev_email["scenario"]["input"]["changes"]], ["avatar_url"])

                    # 3. Revert only the non-breaking change (avatar_url) -> score remains 65 Review Required
                    rev_avatar = client.post(
                        "/api/what-if-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "reverted_change_ids": [avatar_chg["change_id"]]},
                    ).json()
                    self.assertEqual(rev_avatar["scenario"]["risk"]["release_score"], 65)
                    self.assertEqual(rev_avatar["scenario_gate"], "REVIEW_REQUIRED")
                    self.assertEqual(rev_avatar["score_delta"], 0)
                    self.assertEqual([c["field"] for c in rev_avatar["scenario"]["input"]["changes"]], ["email"])
                    self.assertEqual(rev_avatar["scenario"]["risk"]["changes"][0]["downstream_points"], 10)

                    # 4. Revert every detected change -> 0 remaining changes, 0 score
                    rev_all = client.post(
                        "/api/what-if-specs",
                        json={
                            "baseline_spec": users["baseline"],
                            "proposed_spec": users["proposed"],
                            "reverted_change_ids": [email_chg["change_id"], avatar_chg["change_id"]],
                        },
                    ).json()
                    self.assertEqual(rev_all["scenario"]["input"]["changes"], [])
                    self.assertEqual(rev_all["scenario"]["risk"]["release_score"], 0)
                    self.assertEqual(rev_all["scenario_gate"], "SAFE_TO_SHIP")
                    self.assertEqual(rev_all["score_delta"], -65)

                    # 5. Multiple changes rollback on Payments & Checkout API (revert two Breaking changes -> drops from 100 Block to 65 Review)
                    pay_base = client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": payments["baseline"], "proposed_spec": payments["proposed"], "save_to_history": False},
                    ).json()
                    breaking_ids = [
                        c["change_id"] for c in pay_base["report"]["input"]["changes"] if c["classification"] == "breaking"
                    ]
                    self.assertEqual(len(breaking_ids), 2)
                    pay_sim = client.post(
                        "/api/what-if-specs",
                        json={"baseline_spec": payments["baseline"], "proposed_spec": payments["proposed"], "reverted_change_ids": breaking_ids},
                    ).json()
                    self.assertEqual(pay_sim["baseline_gate"], "BLOCK_RELEASE")
                    self.assertEqual(pay_sim["scenario"]["risk"]["release_score"], 65)
                    self.assertEqual(pay_sim["scenario_gate"], "REVIEW_REQUIRED")
                    self.assertEqual(pay_sim["score_delta"], -35)

                    # 6. Invalid / unknown change ID returns HTTP 400
                    invalid = client.post(
                        "/api/what-if-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "reverted_change_ids": ["nonexistent-id-999"]},
                    )
                    self.assertEqual(invalid.status_code, 400)
                    self.assertIn("Unknown or invalid change ID", invalid.json()["detail"])

                    # 7. Original analysis remains unmodified after consecutive simulations
                    recheck = client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "save_to_history": False},
                    ).json()
                    self.assertEqual(recheck["report"]["risk"]["release_score"], 65)
                    self.assertEqual(recheck["gate"], "REVIEW_REQUIRED")
            finally:
                api_mod.registry_store = orig_reg
                api_mod.history_store = orig_hist

    def test_consumer_registry_crud_persistence_validation_and_bfs_chain(self):
        with TemporaryDirectory() as tmpdir:
            from impact import api as api_mod
            reg_path = Path(tmpdir) / "consumers.json"
            hist_path = Path(tmpdir) / "history.json"
            orig_reg, orig_hist = api_mod.registry_store, api_mod.history_store
            api_mod.registry_store = ConsumerRegistryStore(reg_path)
            api_mod.history_store = HistoryStore(hist_path)
            try:
                with TestClient(app) as client:
                    presets = client.get("/api/presets").json()
                    users = next(p for p in presets if p["id"] == "users-service")

                    # Record unrelated history entry to verify registry reset doesn't touch history
                    client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "save_to_history": True},
                    )
                    self.assertEqual(len(client.get("/api/history").json()), 1)

                    # Self-dependency and unknown upstream dependency are rejected (HTTP 400)
                    self_dep = client.post(
                        "/api/consumers",
                        json={"consumer_id": "self-svc", "consumer_name": "Self Service", "depends_on": ["self-svc"]},
                    )
                    self.assertEqual(self_dep.status_code, 400)
                    unknown_dep = client.post(
                        "/api/consumers",
                        json={"consumer_id": "bad-svc", "consumer_name": "Bad Service", "depends_on": ["missing-upstream"]},
                    )
                    self.assertEqual(unknown_dep.status_code, 400)

                    # Duplicate ID prevention in store create_consumer
                    with self.assertRaises(ValueError):
                        api_mod.registry_store.create_consumer(
                            RegisteredConsumer(consumer_id="mobile", consumer_name="Duplicate Mobile")
                        )

                    # Update missing consumer via PUT -> 404
                    missing_put = client.put(
                        "/api/consumers/nonexistent",
                        json={"consumer_id": "nonexistent", "consumer_name": "Ghost"},
                    )
                    self.assertEqual(missing_put.status_code, 404)

                    # Controlled chain: Mobile App -> Analytics Service -> Reporting Worker -> Billing Worker (+ Unrelated + Diamond + Cycle)
                    for cid in ("mobile", "web", "partner-webhook", "reporting", "billing-sync"):
                        client.delete(f"/api/consumers/{cid}")

                    chain = [
                        {
                            "consumer_id": "mobile-app",
                            "consumer_name": "Mobile App",
                            "tier": "critical",
                            "owner": "Mobile",
                            "subscriptions": [{"endpoint": "GET /users/{id}", "required_fields": ["email"]}],
                            "depends_on": [],
                        },
                        {
                            "consumer_id": "analytics-svc",
                            "consumer_name": "Analytics Service",
                            "tier": "standard",
                            "owner": "Data",
                            "subscriptions": [],
                            "depends_on": ["mobile-app"],
                        },
                        {
                            "consumer_id": "reporting-worker",
                            "consumer_name": "Reporting Worker",
                            "tier": "standard",
                            "owner": "BI",
                            "subscriptions": [],
                            "depends_on": ["analytics-svc"],
                        },
                        {
                            "consumer_id": "billing-worker",
                            "consumer_name": "Billing Worker",
                            "tier": "critical",
                            "owner": "FinOps",
                            "subscriptions": [],
                            "depends_on": ["reporting-worker", "analytics-svc"],  # diamond path
                        },
                        {
                            "consumer_id": "unrelated-svc",
                            "consumer_name": "Healthcheck Bot",
                            "tier": "internal",
                            "owner": "Infra",
                            "subscriptions": [],
                            "depends_on": [],
                        },
                    ]
                    for item in chain:
                        res = client.post("/api/consumers", json=item)
                        self.assertEqual(res.status_code, 200, res.text)

                    # Edit Analytics Service via PUT -> persists in-place & adds cycle edge from Billing Worker
                    put_analytics = client.put(
                        "/api/consumers/analytics-svc",
                        json={
                            "consumer_id": "analytics-svc",
                            "consumer_name": "Analytics Service v2",
                            "tier": "critical",
                            "owner": "Data Platform",
                            "subscriptions": [],
                            "depends_on": ["mobile-app", "billing-worker"],  # cycle!
                        },
                    )
                    self.assertEqual(put_analytics.status_code, 200)

                    # Simulate backend restart: fresh ConsumerRegistryStore reading same consumers.json
                    restarted_store = ConsumerRegistryStore(reg_path)
                    restarted_list = restarted_store.list_consumers()
                    self.assertEqual(
                        [c.consumer_id for c in restarted_list],
                        ["mobile-app", "analytics-svc", "reporting-worker", "billing-worker", "unrelated-svc"],
                    )
                    self.assertEqual(
                        next(c for c in restarted_list if c.consumer_id == "analytics-svc").consumer_name,
                        "Analytics Service v2",
                    )

                    # Analyze Users & Profile API against this chain (must terminate despite cycle, dedup diamond, skip unrelated)
                    analyzed = client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "save_to_history": False},
                    ).json()
                    email_change = next(c for c in analyzed["report"]["input"]["changes"] if c.get("field") == "email")
                    impacts_by_id = {i["consumer_id"]: i["status"] for i in email_change["impacts"]}
                    self.assertEqual(
                        impacts_by_id,
                        {
                            "mobile-app": "confirmed_direct",
                            "analytics-svc": "potential_downstream",
                            "reporting-worker": "potential_downstream",
                            "billing-worker": "potential_downstream",
                        },
                    )
                    self.assertNotIn("unrelated-svc", impacts_by_id)
                    # Score: Base 30 + Direct 25 + Downstream 15 (3 downstream * 5 = 15) = 70
                    email_score = next(s for s in analyzed["report"]["risk"]["changes"] if s["change_id"] == email_change["change_id"])
                    self.assertEqual(email_score["score"], 70)
                    self.assertEqual(email_score["downstream_points"], 15)

                    # Delete reporting-worker -> billing-worker retains analytics-svc without dangling reporting-worker ref
                    deleted = client.delete("/api/consumers/reporting-worker")
                    self.assertEqual(deleted.status_code, 200)
                    billing_after_del = next(c for c in deleted.json() if c["consumer_id"] == "billing-worker")
                    self.assertEqual(billing_after_del["depends_on"], ["analytics-svc"])

                    after_del_analysis = client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "save_to_history": False},
                    ).json()
                    email_after_del = next(c for c in after_del_analysis["report"]["input"]["changes"] if c.get("field") == "email")
                    self.assertNotIn("reporting-worker", [i["consumer_id"] for i in email_after_del["impacts"]])
                    self.assertIn("billing-worker", [i["consumer_id"] for i in email_after_del["impacts"]])

                    # Reset registry -> restores default 5 consumers, persists to disk, does not touch history
                    reset_res = client.post("/api/consumers/reset")
                    self.assertEqual(reset_res.status_code, 200)
                    self.assertEqual(len(ConsumerRegistryStore(reg_path).list_consumers()), 5)
                    self.assertEqual(len(client.get("/api/history").json()), 1)
            finally:
                api_mod.registry_store = orig_reg
                api_mod.history_store = orig_hist

    def test_history_snapshots_integrity_persistence_and_errors(self):
        with TemporaryDirectory() as tmpdir:
            from impact import api as api_mod
            reg_path = Path(tmpdir) / "consumers.json"
            hist_path = Path(tmpdir) / "history.json"
            orig_reg, orig_hist = api_mod.registry_store, api_mod.history_store
            api_mod.registry_store = ConsumerRegistryStore(reg_path)
            api_mod.history_store = HistoryStore(hist_path)
            try:
                with TestClient(app) as client:
                    presets = client.get("/api/presets").json()
                    users = next(p for p in presets if p["id"] == "users-service")

                    # Record first analysis
                    first = client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "save_to_history": True},
                    )
                    self.assertEqual(first.status_code, 200)

                    # Repeated analysis run creates a second distinct record
                    second = client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": users["baseline"], "proposed_spec": users["proposed"], "save_to_history": True},
                    )
                    self.assertEqual(second.status_code, 200)

                    # Failed analysis does NOT write to history
                    failed = client.post(
                        "/api/analyze-specs",
                        json={"baseline_spec": "{invalid-json", "proposed_spec": users["proposed"], "save_to_history": True},
                    )
                    self.assertEqual(failed.status_code, 400)

                    entries = client.get("/api/history").json()
                    self.assertEqual(len(entries), 2)
                    self.assertNotEqual(entries[0]["id"], entries[1]["id"])
                    entry_id_latest = entries[0]["id"]
                    entry_id_oldest = entries[1]["id"]
                    self.assertEqual(entries[0]["release_score"], 65)
                    self.assertEqual(entries[0]["gate"], "REVIEW_REQUIRED")
                    self.assertIn("snapshot", entries[0])

                    # Mutate registry + run What-If simulation -> historical snapshot must stay immutable
                    client.delete("/api/consumers/mobile")
                    client.post(
                        "/api/what-if-specs",
                        json={
                            "baseline_spec": users["baseline"],
                            "proposed_spec": users["proposed"],
                            "reverted_change_ids": ["get-users-id-resp-rem-email"],
                        },
                    )
                    fetched = client.get(f"/api/history/{entry_id_oldest}")
                    self.assertEqual(fetched.status_code, 200)
                    snap = fetched.json()["snapshot"]
                    self.assertEqual(snap["report"]["risk"]["release_score"], 65)
                    self.assertEqual(snap["gate"], "REVIEW_REQUIRED")
                    email_chg = next(c for c in snap["report"]["input"]["changes"] if c.get("field") == "email")
                    self.assertEqual(
                        {i["consumer_id"]: i["status"] for i in email_chg["impacts"]}["mobile"],
                        "confirmed_direct",
                    )

                    # Missing history IDs return 404
                    self.assertEqual(client.get("/api/history/missing-id").status_code, 404)
                    self.assertEqual(client.delete("/api/history/missing-id").status_code, 404)

                    # Delete one record -> persists across simulated backend restart
                    del_res = client.delete(f"/api/history/{entry_id_oldest}")
                    self.assertEqual(del_res.status_code, 200)
                    restarted = HistoryStore(hist_path).list_entries()
                    self.assertEqual([e["id"] for e in restarted], [entry_id_latest])

                    # Malformed history.json surfaces structured JSON error instead of silent empty or crash
                    hist_path.write_text("{broken-json", encoding="utf-8")
                    corrupt_res = client.get("/api/history")
                    self.assertEqual(corrupt_res.status_code, 500)
                    self.assertIn("malformed", corrupt_res.json()["detail"].lower())
            finally:
                api_mod.registry_store = orig_reg
                api_mod.history_store = orig_hist

    def test_impactbot_fallbacks_context_and_openai_validation(self):
        sample_ctx = {
            "api_title": "Users & Profile API",
            "release_score": 65,
            "gate": "REVIEW_REQUIRED",
            "total_changes": 2,
            "consumers_count": 5,
            "changes": [
                {
                    "endpoint": "GET /users/{id}",
                    "field": "email",
                    "rule_id": "RESP-PROP-REMOVE-001",
                    "classification": "potentially_breaking",
                    "score": 65,
                    "base_points": 30,
                    "direct_points": 25,
                    "downstream_points": 10,
                    "affected_consumers": [
                        "Mobile App (iOS / Android) (confirmed_direct)",
                        "Analytics & Reporting Warehouse (potential_downstream)",
                    ],
                    "mitigations": ["Consider retaining email or migrating callers first."],
                }
            ],
        }

        with TestClient(app) as client:
            # 1. Empty / whitespace question validation -> HTTP 400
            blank = client.post("/api/assistant", json={"message": "   ", "context": sample_ctx})
            self.assertEqual(blank.status_code, 400)
            self.assertIn("empty", blank.json()["detail"].lower())

            # 2. Missing analysis context & grounded fallback (hermetic without OpenAI creds)
            with patch.dict(os.environ, {"OPENAI_API_KEY": "", "IMPACT_AI_MODEL": ""}):
                no_ctx = client.post(
                    "/api/assistant",
                    json={"message": "Explain my current risk score", "context": {}},
                )
                self.assertEqual(no_ctx.status_code, 200)
                self.assertIn("No release analysis is loaded yet", no_ctx.json()["reply"])
                self.assertEqual(no_ctx.json()["fallback_reason"], "missing_credentials")

                # 2b. Generic "Explain the risk score" uses live run context when loaded
                live_risk = client.post(
                    "/api/assistant",
                    json={"message": "Explain the risk score", "context": sample_ctx},
                )
                self.assertEqual(live_risk.status_code, 200)
                self.assertIn("65/100", live_risk.json()["reply"])
                self.assertIn("Review Required", live_risk.json()["reply"])

                # 2c. Formula-only question still explains scoring weights cleanly
                formula_risk = client.post(
                    "/api/assistant",
                    json={"message": "What is the scoring formula?", "context": sample_ctx},
                )
                self.assertEqual(formula_risk.status_code, 200)
                self.assertIn("+25", formula_risk.json()["reply"])
                self.assertIn("Block Release", formula_risk.json()["reply"])

                # 3. Grounded risk breakdown, consumers & clearly separated mitigations
                mit = client.post(
                    "/api/assistant",
                    json={
                        "message": "Explain why email is breaking and suggest mitigation steps",
                        "context": sample_ctx,
                    },
                )
            self.assertEqual(mit.status_code, 200)
            mit_reply = mit.json()["reply"]
            for snippet in (
                "65/100",
                "Review Required",
                "Potentially breaking",
                "Base +30, Direct +25, Downstream +10",
                "Confirmed Direct Impact",
                "Potential Downstream Impact",
                "Recommended Mitigations (guidance options",
                "Consider retaining email",
            ):
                self.assertIn(snippet, mit_reply)

            # 4. OpenAI integration path (mocked) + all fallback error scenarios
            with patch.dict(os.environ, {"OPENAI_API_KEY": "sk-secret-test-key", "IMPACT_AI_MODEL": "gpt-4o-mini"}):
                # 4a. Valid AI response (reads env model and does not echo key)
                def ok_post(url, *, headers, json, timeout):
                    self.assertEqual(headers["Authorization"], "Bearer sk-secret-test-key")
                    self.assertEqual(json["model"], "gpt-4o-mini")
                    self.assertGreater(timeout, 0)
                    return httpx.Response(
                        200,
                        request=httpx.Request("POST", url),
                        json={"choices": [{"message": {"content": "Grounded answer: score 65/100 (Review Required)."}}]},
                    )

                with patch("impact.assistant.httpx.post", side_effect=ok_post):
                    ai_ok = client.post("/api/assistant", json={"message": "Explain my current risk score", "context": sample_ctx})
                self.assertEqual(ai_ok.status_code, 200)
                self.assertEqual(ai_ok.json()["source"], "ai")
                self.assertIsNone(ai_ok.json()["fallback_reason"])
                self.assertNotIn("sk-secret-test-key", ai_ok.text)

                # 4b. Invalid API key (401) -> fallback without leaking key
                def auth_fail(url, **kwargs):
                    return httpx.Response(401, request=httpx.Request("POST", url), json={"error": "invalid"})

                with patch("impact.assistant.httpx.post", side_effect=auth_fail):
                    r_401 = client.post("/api/assistant", json={"message": "Explain my current risk score", "context": sample_ctx})
                self.assertEqual(r_401.json()["source"], "knowledge_engine")
                self.assertEqual(r_401.json()["fallback_reason"], "invalid_api_key")
                self.assertNotIn("sk-secret-test-key", r_401.text)
                self.assertIn("65/100", r_401.json()["reply"])

                # 4c. Rate limit (429) vs quota exhausted (429 insufficient_quota) -> fallback
                def rate_limit(url, **kwargs):
                    return httpx.Response(429, request=httpx.Request("POST", url))

                with patch("impact.assistant.httpx.post", side_effect=rate_limit):
                    r_429 = client.post("/api/assistant", json={"message": "Explain my current risk score", "context": sample_ctx})
                self.assertEqual(r_429.json()["fallback_reason"], "rate_limited")

                def quota_fail(url, **kwargs):
                    return httpx.Response(
                        429,
                        request=httpx.Request("POST", url),
                        json={"error": {"type": "insufficient_quota", "code": "credit_balance_exhausted"}},
                    )

                with patch("impact.assistant.httpx.post", side_effect=quota_fail):
                    r_quota = client.post("/api/assistant", json={"message": "Explain my current risk score", "context": sample_ctx})
                self.assertEqual(r_quota.json()["fallback_reason"], "quota_exhausted")

                # 4d. Timeout -> fallback
                with patch("impact.assistant.httpx.post", side_effect=httpx.ReadTimeout("timed out")):
                    r_to = client.post("/api/assistant", json={"message": "Explain my current risk score", "context": sample_ctx})
                self.assertEqual(r_to.json()["fallback_reason"], "timeout")

                # 4e. Network failure -> fallback
                with patch("impact.assistant.httpx.post", side_effect=httpx.ConnectError("dns fail")):
                    r_net = client.post("/api/assistant", json={"message": "Explain my current risk score", "context": sample_ctx})
                self.assertEqual(r_net.json()["fallback_reason"], "network_error")

                # 4f. Malformed AI payload -> fallback
                def bad_payload(url, **kwargs):
                    return httpx.Response(200, request=httpx.Request("POST", url), json={"choices": [{"message": {"content": "   "}}]})

                with patch("impact.assistant.httpx.post", side_effect=bad_payload):
                    r_bad = client.post("/api/assistant", json={"message": "Explain my current risk score", "context": sample_ctx})
                self.assertEqual(r_bad.json()["fallback_reason"], "malformed_ai_response")

    def test_import_validation_openapi_versions_security_and_api_docs(self):
        with TemporaryDirectory() as tmpdir:
            from impact import api as api_mod
            from impact.openapi_diff import MAX_SPEC_BYTES
            orig_reg, orig_hist = api_mod.registry_store, api_mod.history_store
            api_mod.registry_store = ConsumerRegistryStore(Path(tmpdir) / "consumers.json")
            api_mod.history_store = HistoryStore(Path(tmpdir) / "history.json")
            try:
                with TestClient(app) as client:
                    # 1. Valid OpenAPI 3.0 & 3.1 in JSON and YAML
                    valid_30_json = '{"openapi":"3.0.3","info":{"title":"Sample","version":"1.0"},"paths":{"/ping":{"get":{"responses":{"200":{"description":"ok"}}}}}}'
                    valid_31_json = '{"openapi":"3.1.0","info":{"title":"Sample","version":"1.1"},"paths":{"/ping":{"get":{"responses":{"200":{"description":"ok"}}}}}}'
                    valid_30_yaml = "openapi: 3.0.3\ninfo:\n  title: Sample\n  version: '1.0'\npaths:\n  /ping:\n    get:\n      responses:\n        '200':\n          description: ok\n"
                    valid_31_yaml = "openapi: 3.1.0\ninfo:\n  title: Sample\n  version: '1.1'\npaths:\n  /ping:\n    get:\n      responses:\n        '200':\n          description: ok\n"

                    for pair in (
                        (valid_30_json, valid_31_json),
                        (valid_30_yaml, valid_31_yaml),
                        (valid_30_json, valid_31_yaml),
                    ):
                        r = client.post(
                            "/api/analyze-specs",
                            json={"baseline_spec": pair[0], "proposed_spec": pair[1], "save_to_history": False},
                        )
                        self.assertEqual(r.status_code, 200, r.text)
                        self.assertEqual(r.json()["gate"], "SAFE_TO_SHIP")

                    # 2. Invalid / unsupported / malformed / oversized specs -> 400 (never 500)
                    invalid_inputs = [
                        "",
                        '{"openapi": "3.1.0",',
                        "openapi: 3.1.0\npaths: [broken",
                        '{"swagger":"2.0","info":{"title":"Old","version":"1"},"paths":{}}',
                        '{"openapi":"4.0.0","info":{"title":"Future","version":"1"},"paths":{}}',
                        '{"info":{"title":"No Version","version":"1"},"paths":{}}',
                        '{"openapi":"3.1.0","paths":{"no_leading_slash":{"get":{"responses":{}}}}}',
                        '{"openapi":"3.1.0","paths":{"/ok":"not-an-object"}}',
                        '{"openapi":"3.1.0","paths":{"/ok":{"get":"not-an-object"}}}',
                        '{"openapi":"3.1.0","paths":{"/ok":{"get":{"responses":"not-an-object"}}}}',
                        '{"openapi":"3.1.0","paths":{"/ok":{"get":{"responses":{"200":{"content":"bad"}}}}}}',
                        '{"openapi":"3.1.0","paths":{"/ok":{"get":{"parameters":"bad","responses":{}}}}}',
                        '{"openapi":"3.1.0","paths":{"/ok":{"get":{"responses":{"200":{"content":{"application/json":{"schema":{"type":"object","required":"bad","properties":{}}}}}}}}}}',
                        "openapi: 3.1.0\ninfo:\n  title: TooBig\npaths:\n  /big:\n    description: " + ("x" * (MAX_SPEC_BYTES + 100)),
                    ]
                    for bad_spec in invalid_inputs:
                        with self.subTest(spec=bad_spec[:60]):
                            res = client.post(
                                "/api/analyze-specs",
                                json={"baseline_spec": bad_spec, "proposed_spec": valid_31_json, "save_to_history": False},
                            )
                            self.assertEqual(res.status_code, 400, f"Expected 400 for {bad_spec[:50]}, got {res.status_code}: {res.text}")
                            self.assertIn("detail", res.json())

                    # 3. FastAPI docs, OpenAPI schema & sensitive info check
                    docs = client.get("/docs")
                    self.assertEqual(docs.status_code, 200)
                    schema_res = client.get("/openapi.json")
                    self.assertEqual(schema_res.status_code, 200)
                    paths = schema_res.json()["paths"]
                    for route in (
                        "/api/analyze-specs",
                        "/api/what-if-specs",
                        "/api/consumers",
                        "/api/consumers/{consumer_id}",
                        "/api/consumers/reset",
                        "/api/history",
                        "/api/history/{entry_id}",
                        "/api/assistant",
                    ):
                        self.assertIn(route, paths)

                    # 4. Path traversal attempt cannot expose backend source files
                    traversal = client.get("/../impact/api.py")
                    self.assertNotIn("OPENAI_API_KEY", traversal.text)
                    self.assertNotIn("def analyze_specs", traversal.text)

                    # 5. _load_local_env reads .env cleanly without overriding explicit env vars
                    env_file = Path(tmpdir) / ".env"
                    env_file.write_text('CUSTOM_ENV_TEST="from-file"\nEXISTING_ENV_TEST=ignored\n', encoding="utf-8")
                    with patch.dict(os.environ, {"EXISTING_ENV_TEST": "already-set"}, clear=False):
                        with patch.object(api_mod.Path, "home", return_value=Path(tmpdir)):
                            api_mod._load_local_env()
                            self.assertEqual(os.environ.get("CUSTOM_ENV_TEST"), "from-file")
                            self.assertEqual(os.environ.get("EXISTING_ENV_TEST"), "already-set")
                        os.environ.pop("CUSTOM_ENV_TEST", None)
            finally:
                api_mod.registry_store = orig_reg
                api_mod.history_store = orig_hist


if __name__ == "__main__":
    unittest.main()
