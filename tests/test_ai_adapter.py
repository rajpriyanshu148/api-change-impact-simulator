import json as json_lib
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from impact.api import app


class AdapterTests(unittest.TestCase):
    def test_model_transport_and_evidence_rendering(self):
        urls = []

        def fake_post(url, *, headers, json, timeout):
            urls.append(url)
            self.assertEqual(headers["Authorization"], "Bearer test-key")
            self.assertEqual(json["model"], "test-model")
            self.assertGreater(timeout, 0)
            facts = json_lib.loads(json["messages"][-1]["content"])
            content = json_lib.dumps({
                "evidence_order": [fact["evidence_id"] for fact in reversed(facts)],
                "text": "Unsupported prose that must never appear in the report.",
            })
            return httpx.Response(
                200, request=httpx.Request("POST", url),
                json={"choices": [{"message": {"content": content}}]},
            )

        with TestClient(app) as client:
            initial = client.get("/demo/remove-email").json()
            with patch.dict("os.environ", {"OPENAI_API_KEY": "test-key", "IMPACT_AI_MODEL": "test-model"}):
                with patch("impact.explanation.httpx.post", side_effect=fake_post):
                    result = client.post("/analyze", json={**initial["input"], "explain_with_ai": True})
            result.raise_for_status()
        actual = result.json()
        self.assertEqual(len(urls), 1)
        self.assertEqual(actual["risk"], initial["risk"])
        self.assertEqual(actual["explanations"][0]["source"], "ai_ordered")
        self.assertEqual(actual["explanations"][0]["statements"],
                         initial["explanations"][0]["statements"][::-1])
        self.assertNotIn("Unsupported prose", json_lib.dumps(actual))
