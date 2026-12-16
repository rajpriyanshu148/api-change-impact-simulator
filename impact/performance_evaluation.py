"""Repeatable local timing run for OpenAPI analysis at increasing sizes."""

from __future__ import annotations

import json
import platform
import statistics
import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from fastapi.testclient import TestClient

from . import api as api_mod
from .api import app
from .history import HistoryStore
from .registry import ConsumerRegistryStore


DEFAULT_ENDPOINT_COUNTS = (50, 100, 250, 500)
DEFAULT_WARMUPS = 2
DEFAULT_REPEATS = 7
OUTPUT_PATH = Path(__file__).resolve().parent.parent / "performance_results.json"


def build_spec_pair(endpoint_count: int) -> tuple[str, str]:
    """Build a pair with N GET endpoints and one response-type change."""
    if endpoint_count < 1:
        raise ValueError("endpoint_count must be positive")

    def document(version: str, proposed: bool) -> dict[str, Any]:
        paths = {}
        for index in range(endpoint_count):
            value_type = "string"
            if index == endpoint_count - 1:
                value_type = "string" if proposed else "integer"
            paths[f"/benchmark/items/{index}"] = {
                "get": {
                    "responses": {
                        "200": {
                            "description": "Benchmark response",
                            "content": {
                                "application/json": {
                                    "schema": {
                                        "type": "object",
                                        "properties": {"value": {"type": value_type}},
                                    }
                                }
                            },
                        }
                    }
                }
            }
        return {
            "openapi": "3.1.0",
            "info": {"title": "Synthetic Performance API", "version": version},
            "paths": paths,
        }

    baseline = json.dumps(document("1.0", proposed=False), separators=(",", ":"))
    proposed = json.dumps(document("2.0", proposed=True), separators=(",", ":"))
    return baseline, proposed


def run_performance_evaluation(
    endpoint_counts: tuple[int, ...] = DEFAULT_ENDPOINT_COUNTS,
    *,
    warmups: int = DEFAULT_WARMUPS,
    repeats: int = DEFAULT_REPEATS,
) -> dict[str, Any]:
    """Time API analysis, report generation, and response serialization locally."""
    if not endpoint_counts or any(count < 1 for count in endpoint_counts):
        raise ValueError("endpoint_counts must contain positive endpoint counts")
    if warmups < 0 or repeats < 1:
        raise ValueError("warmups must be non-negative and repeats must be positive")

    original_registry, original_history = api_mod.registry_store, api_mod.history_store
    results = []
    try:
        with TemporaryDirectory(prefix="api-impact-perf-") as temp_dir:
            temp_root = Path(temp_dir)
            api_mod.registry_store = ConsumerRegistryStore(temp_root / "consumers.json")
            api_mod.history_store = HistoryStore(temp_root / "history.json")
            with TestClient(app) as client:
                for count in endpoint_counts:
                    baseline, proposed = build_spec_pair(count)
                    request = {
                        "baseline_spec": baseline,
                        "proposed_spec": proposed,
                        "save_to_history": False,
                    }

                    def run_once() -> tuple[float, dict[str, Any]]:
                        started = time.perf_counter()
                        response = client.post("/api/analyze-specs", json=request)
                        elapsed_ms = (time.perf_counter() - started) * 1000
                        if response.status_code != 200:
                            raise RuntimeError(
                                f"Analysis failed for {count} endpoints: "
                                f"HTTP {response.status_code}: {response.text}"
                            )
                        body = response.json()
                        if body["metadata"]["endpoints_scanned"] != count:
                            raise RuntimeError(f"Expected {count} scanned endpoints")
                        if body["metadata"]["total_changes"] != 1:
                            raise RuntimeError("Benchmark pair must produce exactly one finding")
                        return elapsed_ms, body

                    for _ in range(warmups):
                        run_once()

                    samples = []
                    final_body = None
                    for _ in range(repeats):
                        elapsed_ms, final_body = run_once()
                        samples.append(elapsed_ms)

                    median_ms = statistics.median(samples)
                    results.append({
                        "endpoints": count,
                        "changes_detected": final_body["metadata"]["total_changes"],
                        "input_bytes": {
                            "baseline": len(baseline.encode("utf-8")),
                            "proposed": len(proposed.encode("utf-8")),
                        },
                        "samples_ms": [round(value, 3) for value in samples],
                        "min_ms": round(min(samples), 3),
                        "median_ms": round(median_ms, 3),
                        "max_ms": round(max(samples), 3),
                        "endpoints_per_second_at_median": round(count / (median_ms / 1000), 1),
                    })
    finally:
        api_mod.registry_store, api_mod.history_store = original_registry, original_history

    return {
        "method": "POST /api/analyze-specs through in-process FastAPI TestClient",
        "timed_work": "Request encoding, OpenAPI parsing, diffing, registered-consumer impact analysis, risk scoring, explanation generation, and API response serialization.",
        "excluded_work": "Generating the synthetic specs, process startup, external network latency, browser rendering, and live AI calls.",
        "environment": {
            "python": sys.version.split()[0],
            "platform": platform.platform(),
        },
        "warmups_per_size": warmups,
        "measured_repeats_per_size": repeats,
        "results": results,
    }


def main() -> None:
    result = run_performance_evaluation()
    OUTPUT_PATH.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))
    print(f"Saved performance measurements to {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
