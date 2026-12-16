import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import Field

from .assistant import AssistantRequest, AssistantResponse, answer_question
from .demo import demo_diff, restore_email, spec
from .explanation import Explanation, configured_orderer, explain
from .history import history_store
from .models import AnalysisInput, Record
from .openapi_diff import diff_openapi_specs
from .presets import SPEC_PRESETS
from .registry import RegisteredConsumer, registry_store
from .risk import ReleaseScore, score_release


def _load_local_env() -> None:
    """Load optional key=value pairs from project or home .env without overriding env vars."""
    candidates = (
        Path(__file__).resolve().parent.parent / ".env",
        Path.home() / ".env",
    )
    for env_file in candidates:
        if not env_file.is_file():
            continue
        for raw_line in env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, val = line.partition("=")
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and val:
                os.environ.setdefault(key, val)


_load_local_env()

app = FastAPI(title="API Change Impact Simulator", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def release_gate(score: int) -> str:
    if score == 0:
        return "SAFE_TO_SHIP"
    if score < 70:
        return "REVIEW_REQUIRED"
    return "BLOCK_RELEASE"


class AnalyzeRequest(AnalysisInput):
    explain_with_ai: bool = False


class AnalysisReport(Record):
    input: AnalysisInput
    risk: ReleaseScore
    explanations: tuple[Explanation, ...]


class WhatIfRequest(Record):
    baseline: AnalysisInput
    scenario: AnalysisInput


class WhatIfReport(Record):
    baseline: AnalysisReport
    scenario: AnalysisReport
    score_delta: int = Field(ge=-100, le=100)


class AnalyzeSpecsRequest(Record):
    baseline_spec: str
    proposed_spec: str
    explain_with_ai: bool = False
    save_to_history: bool = True


class SpecAnalysisReport(Record):
    report: AnalysisReport
    gate: str
    metadata: dict
    consumers: tuple[RegisteredConsumer, ...]


class WhatIfSpecsRequest(Record):
    baseline_spec: str
    proposed_spec: str
    reverted_change_ids: tuple[str, ...] = ()
    explain_with_ai: bool = False


class WhatIfSpecsReport(Record):
    baseline: AnalysisReport
    scenario: AnalysisReport
    baseline_gate: str
    scenario_gate: str
    score_delta: int = Field(ge=-100, le=100)
    metadata: dict


def report(analysis: AnalysisInput, ai: bool = False) -> AnalysisReport:
    score = score_release(analysis)
    model = configured_orderer() if ai else None
    return AnalysisReport(
        input=analysis,
        risk=score,
        explanations=tuple(
            explain(change, result, model)
            for change, result in zip(analysis.changes, score.changes, strict=True)
        ),
    )


def compare(baseline: AnalysisInput, scenario: AnalysisInput) -> WhatIfReport:
    before, after = report(baseline), report(scenario)
    return WhatIfReport(
        baseline=before,
        scenario=after,
        score_delta=after.risk.release_score - before.risk.release_score,
    )


router = APIRouter()


@router.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "version": app.version,
        "model_version": "prototype-v1",
        "ai_configured": bool(
            os.getenv("OPENAI_API_KEY") and os.getenv("IMPACT_AI_MODEL")
        ),
    }


@router.post("/analyze", response_model=AnalysisReport)
def analyze(request: AnalyzeRequest) -> AnalysisReport:
    return report(AnalysisInput(changes=request.changes), request.explain_with_ai)


@router.post("/what-if", response_model=WhatIfReport)
def what_if(request: WhatIfRequest) -> WhatIfReport:
    return compare(request.baseline, request.scenario)


@router.get("/presets")
def presets() -> list[dict]:
    return SPEC_PRESETS


@router.get("/consumers", response_model=list[RegisteredConsumer])
def list_consumers() -> list[RegisteredConsumer]:
    return registry_store.list_consumers()


@router.post("/consumers", response_model=list[RegisteredConsumer])
def upsert_consumer(consumer: RegisteredConsumer) -> list[RegisteredConsumer]:
    try:
        return registry_store.upsert_consumer(consumer)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.put("/consumers/{consumer_id}", response_model=list[RegisteredConsumer])
def update_consumer(
    consumer_id: str, consumer: RegisteredConsumer
) -> list[RegisteredConsumer]:
    try:
        return registry_store.update_consumer(consumer_id, consumer)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/consumers/{consumer_id}", response_model=list[RegisteredConsumer])
def delete_consumer(consumer_id: str) -> list[RegisteredConsumer]:
    return registry_store.delete_consumer(consumer_id)


@router.post("/consumers/reset", response_model=list[RegisteredConsumer])
def reset_consumers() -> list[RegisteredConsumer]:
    return registry_store.reset()


@router.post("/analyze-specs", response_model=SpecAnalysisReport)
def analyze_specs(request: AnalyzeSpecsRequest) -> SpecAnalysisReport:
    t0 = time.perf_counter()
    consumers = registry_store.list_consumers()
    try:
        analysis_input, metadata = diff_openapi_specs(
            request.baseline_spec, request.proposed_spec, consumers
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    analysis_report = report(analysis_input, request.explain_with_ai)
    gate = release_gate(analysis_report.risk.release_score)
    duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    enriched_metadata = {
        **metadata,
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
        "duration_ms": duration_ms,
    }

    result = SpecAnalysisReport(
        report=analysis_report,
        gate=gate,
        metadata=enriched_metadata,
        consumers=tuple(consumers),
    )

    if request.save_to_history:
        history_store.record_analysis(
            api_title=enriched_metadata["api_title"],
            baseline_version=enriched_metadata["baseline_version"],
            proposed_version=enriched_metadata["proposed_version"],
            release_score=analysis_report.risk.release_score,
            gate=gate,
            total_changes=enriched_metadata["total_changes"],
            baseline_spec=request.baseline_spec,
            proposed_spec=request.proposed_spec,
            snapshot=result.model_dump(),
        )

    return result


@router.post("/what-if-specs", response_model=WhatIfSpecsReport)
def what_if_specs(request: WhatIfSpecsRequest) -> WhatIfSpecsReport:
    consumers = registry_store.list_consumers()
    try:
        baseline_input, base_meta = diff_openapi_specs(
            request.baseline_spec, request.proposed_spec, consumers
        )
        valid_ids = {change.change_id for change in baseline_input.changes}
        cleaned_ids = tuple(dict.fromkeys(cid.strip() for cid in request.reverted_change_ids))
        invalid_ids = [cid for cid in cleaned_ids if not cid or cid not in valid_ids]
        if invalid_ids:
            raise HTTPException(
                status_code=400,
                detail=(
                    "Unknown or invalid change ID(s) for rollback simulation: "
                    f"{', '.join(invalid_ids)}"
                ),
            )
        scenario_input, scenario_meta = diff_openapi_specs(
            request.baseline_spec,
            request.proposed_spec,
            consumers,
            reverted_change_ids=set(cleaned_ids),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    before = report(baseline_input, request.explain_with_ai)
    after = report(scenario_input, request.explain_with_ai)
    return WhatIfSpecsReport(
        baseline=before,
        scenario=after,
        baseline_gate=release_gate(before.risk.release_score),
        scenario_gate=release_gate(after.risk.release_score),
        score_delta=after.risk.release_score - before.risk.release_score,
        metadata={"baseline": base_meta, "scenario": scenario_meta},
    )


@router.get("/history")
def list_history() -> list[dict]:
    try:
        return history_store.list_entries()
    except ValueError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/history/{entry_id}")
def get_history_entry(entry_id: str) -> dict:
    try:
        return history_store.get_entry(entry_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.delete("/history/{entry_id}")
def delete_history_entry(entry_id: str) -> list[dict]:
    try:
        return history_store.delete_entry(entry_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.delete("/history")
def clear_history() -> list[dict]:
    return history_store.clear()


@router.post("/assistant", response_model=AssistantResponse)
def assistant(request: AssistantRequest) -> AssistantResponse:
    if not request.message.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty.")
    return answer_question(request)


@router.get("/demo/{scenario}", response_model=AnalysisReport)
def demo(
    scenario: Literal[
        "remove-email", "add-nickname", "downstream", "remove-operation"
    ],
) -> AnalysisReport:
    if scenario == "remove-operation":
        old, proposed = spec("1.0.0"), spec("1.1.0")
        proposed["paths"] = {}
        return report(demo_diff(old, proposed))
    if scenario == "add-nickname":
        return report(demo_diff(spec("1.1.0"), spec("1.2.0")))
    return report(demo_diff(spec("1.0.0"), spec("1.1.0"), scenario == "downstream"))


@router.get("/demo-what-if", response_model=WhatIfReport)
def demo_what_if() -> WhatIfReport:
    old, proposed = spec("1.0.0"), spec("1.1.0")
    return compare(
        demo_diff(old, proposed), demo_diff(old, restore_email(old, proposed))
    )


@router.get("/evaluation")
def evaluation(refresh: bool = False) -> dict:
    eval_path = Path(__file__).resolve().parent.parent / "evaluation_results.json"
    if not refresh and eval_path.exists():
        return json.loads(eval_path.read_text(encoding="utf-8"))
    from .evaluate import run_evaluation

    return run_evaluation()


# Expose routes both at root (for compatibility with original endpoints/tests) and under /api
app.include_router(router)
app.include_router(router, prefix="/api")

FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if FRONTEND_DIST.is_dir():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        candidate = (FRONTEND_DIST / full_path).resolve()
        if (
            full_path
            and candidate.is_file()
            and candidate.is_relative_to(FRONTEND_DIST.resolve())
        ):
            return FileResponse(candidate)
        return FileResponse(
            FRONTEND_DIST / "index.html",
            headers={
                "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
                "Pragma": "no-cache",
                "Expires": "0",
            },
        )
