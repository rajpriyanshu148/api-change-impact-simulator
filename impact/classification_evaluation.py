"""Build and evaluate labeled OpenAPI semantic-diff fixtures."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .models import Classification
from .openapi_diff import diff_openapi_specs


DATASET_PATH = Path(__file__).resolve().parent.parent / "classification_evaluation_dataset.json"
SURFACE_PATH = "/records/{id}"


def _spec_for(case: dict[str, Any], side: str) -> dict[str, Any]:
    is_baseline = side == "baseline"
    document: dict[str, Any] = {
        "openapi": "3.1.0",
        "info": {"title": "Labeled Classification Fixture", "version": "1.0" if is_baseline else "2.0"},
        "paths": {},
    }
    components = case.get(f"{side}_components")
    if components:
        document["components"] = {"schemas": components}

    surface = case["surface"]
    method = case.get("method", "post" if surface in ("request_schema", "parameters") else "get")
    operation: dict[str, Any] = {}

    if surface == "operation":
        exists = case[f"{side}_exists"]
        if exists:
            operation["responses"] = {"200": {"description": "ok"}}
        else:
            return document
    elif surface == "request_schema":
        operation["requestBody"] = {
            "required": True,
            "content": {"application/json": {"schema": case[f"{side}_schema"]}},
        }
        operation["responses"] = {"200": {"description": "ok"}}
    elif surface == "response_schema":
        operation["responses"] = {
            "200": {
                "description": "ok",
                "content": {"application/json": {"schema": case[f"{side}_schema"]}},
            }
        }
    elif surface == "parameters":
        operation["parameters"] = case[f"{side}_parameters"]
        operation["responses"] = {"200": {"description": "ok"}}
    elif surface == "response_status":
        operation["responses"] = {
            status: {"description": "ok"} for status in case[f"{side}_statuses"]
        }
    else:
        raise ValueError(f"Unsupported classification fixture surface: {surface}")

    document["paths"] = {SURFACE_PATH: {method: operation}}
    return document


def evaluate_classification_dataset(path: Path = DATASET_PATH) -> dict[str, Any]:
    """Compare each labeled fixture to the semantic diff classification output."""
    dataset = json.loads(path.read_text(encoding="utf-8"))
    labels = [label.value for label in Classification]
    columns = [*labels, "unclassified"]
    matrix = {label: dict.fromkeys(columns, 0) for label in labels}
    results = []

    for case in dataset["cases"]:
        analysis, _ = diff_openapi_specs(
            _spec_for(case, "baseline"), _spec_for(case, "proposed"), []
        )
        actual = (
            analysis.changes[0].classification.value
            if len(analysis.changes) == 1
            else "unclassified"
        )
        expected = case["expected"]
        if expected not in matrix:
            raise ValueError(f"Unknown expected classification for {case['case_id']}: {expected}")
        matrix[expected][actual if actual in columns else "unclassified"] += 1
        results.append({
            "case_id": case["case_id"],
            "surface": case["surface"],
            "expected": expected,
            "actual": actual,
            "change_count": len(analysis.changes),
            "passed": len(analysis.changes) == 1 and actual == expected,
        })

    total = len(results)
    accuracy = sum(item["passed"] for item in results) / total if total else 0.0
    per_class: dict[str, dict[str, float]] = {}
    for label in labels:
        true_positive = matrix[label][label]
        expected_count = sum(matrix[label].values())
        predicted_count = sum(matrix[row][label] for row in labels)
        precision = true_positive / predicted_count if predicted_count else 0.0
        recall = true_positive / expected_count if expected_count else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        per_class[label] = {"precision": precision, "recall": recall, "f1": f1}

    macro = {
        metric: sum(item[metric] for item in per_class.values()) / len(labels)
        for metric in ("precision", "recall", "f1")
    }
    return {
        "scope": "Synthetic labeled fixtures for supported OpenAPI semantic-diff rules; this measures the rule engine against authored expected outcomes, not generalization to production APIs.",
        "dataset_version": dataset.get("dataset_version", "unspecified"),
        "total_cases": total,
        "measured_changes": sum(item["change_count"] for item in results),
        "accuracy": accuracy,
        "confusion_matrix_rows_expected_columns_actual": matrix,
        "per_class": per_class,
        "macro_average": macro,
        "cases": results,
    }
