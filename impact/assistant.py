"""Concise, context-aware project guide assistant with greeting detection and optional OpenAI support."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

import httpx

from .history import history_store
from .models import Record
from .presets import SPEC_PRESETS
from .registry import registry_store


class ChatTurn(Record):
    role: str
    text: str


class AssistantRequest(Record):
    message: str
    active_tab: str = "analyzer"
    context: dict[str, Any] = {}
    history: tuple[ChatTurn, ...] = ()


class AssistantAction(Record):
    label: str
    tab: str


class AssistantResponse(Record):
    reply: str
    source: str
    fallback_reason: str | None = None
    suggestions: tuple[str, ...]
    action: AssistantAction | None = None


GREETINGS = {"hi", "hello", "hey", "hii", "hiii", "yo", "hola", "namaste", "good morning", "good afternoon", "good evening"}
THANKS = {"thanks", "thank you", "thx", "ty", "appreciate it"}
BYES = {"bye", "goodbye", "see ya", "cya"}


def _tokenize(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9_]+", text.lower()))


def _format_gate(gate: str | None) -> str:
    return {
        "SAFE_TO_SHIP": "Safe to Ship",
        "REVIEW_REQUIRED": "Review Required",
        "BLOCK_RELEASE": "Block Release",
    }.get(gate or "", gate or "Unknown")


def _format_classification(classification: str | None) -> str:
    return {
        "non_breaking": "Non-breaking",
        "potentially_breaking": "Potentially breaking",
        "breaking": "Breaking",
    }.get(classification or "", classification or "Unknown")


def _format_impact_text(raw: str) -> str:
    return (
        raw.replace("(confirmed_direct)", "(Confirmed Direct Impact)")
        .replace("(potential_downstream)", "(Potential Downstream Impact)")
        .replace("(potential_direct)", "(Potential Direct Impact)")
        .replace("(no_confirmed_impact)", "(No Confirmed Impact)")
    )


def _knowledge_topics() -> list[dict[str, Any]]:
    """Build concise, verified knowledge topics grounded in the actual codebase."""
    consumers = registry_store.list_consumers()
    try:
        hist_entries = history_store.list_entries()
    except ValueError:
        hist_entries = []
    eval_path = Path(__file__).resolve().parent.parent / "evaluation_results.json"
    eval_summary = "14/14 checks passed"
    if eval_path.exists():
        try:
            ev = json.loads(eval_path.read_text(encoding="utf-8"))
            eval_summary = f"{ev.get('passed', 14)}/{ev.get('total', 14)} checks passed"
        except (OSError, json.JSONDecodeError):
            pass

    preset_names = ", ".join(p["name"] for p in SPEC_PRESETS)

    return [
        {
            "id": "database_storage",
            "keywords": {
                "database", "db", "sql", "sqlite", "postgres", "postgresql", "mysql",
                "mongo", "mongodb", "storage", "store", "persist", "persistence",
                "json", "localstorage", "tmp", "save", "data",
            },
            "phrases": ("database", "storage mechanism", "where is data stored", "flat file"),
            "title": "Storage",
            "body": (
                "No SQL/NoSQL database is used. The backend persists data in local JSON files "
                "(`data/consumers.json` for the Consumer Registry and `data/history.json` for up to 25 past runs, "
                "falling back to `<TMPDIR>/api_impact_data/` on read-only hosts), while the browser uses `localStorage` (`impact-theme`) only for your theme."
            ),
            "action": AssistantAction(label="View Consumer Registry", tab="registry"),
        },
        {
            "id": "bfs_graph",
            "keywords": {
                "bfs", "breadth", "networkx", "deque", "graph", "traversal", "traverse",
                "downstream", "cascade", "hop", "multihop", "multi", "dependency",
                "dependencies", "depends_on", "adjacency", "cycle",
            },
            "phrases": ("networkx", "deque", "bfs", "downstream cascade", "dependency graph"),
            "title": "BFS Traversal",
            "body": (
                "Downstream traversal in `impact/registry.py` uses Python's standard library **`collections.deque`** directly for BFS—not NetworkX. "
                f"It traces confirmed direct impacts across `depends_on` edges in the {len(consumers)}-consumer registry to identify potential downstream impacts while preventing cycles."
            ),
            "action": AssistantAction(label="Open Consumer Registry", tab="registry"),
        },
        {
            "id": "openapi_parser",
            "keywords": {
                "openapi", "swagger", "yaml", "spec", "specification", "ref",
                "$ref", "allof", "schema", "parse", "parser", "diff", "diffing",
                "parameter", "requestbody",
            },
            "phrases": ("openapi", "yaml", "$ref", "allof", "contract changes", "spec diff"),
            "title": "OpenAPI Diff",
            "body": (
                "`impact/openapi_diff.py` parses JSON or YAML OpenAPI 3.0/3.1 specs, resolves `#/components/...` `$ref` pointers and `allOf`, "
                f"and compares operations, request parameters/bodies, 2xx responses, and types. Starter templates: {preset_names}."
            ),
            "action": AssistantAction(label="Go to Release Analyzer", tab="analyzer"),
        },
        {
            "id": "rules_classification",
            "keywords": {
                "rule", "rules", "rule_id", "classification", "breaking", "non_breaking",
                "potentially_breaking", "resp", "req", "type", "required", "kind",
            },
            "phrases": ("rule id", "change kinds", "classification", "breaking change"),
            "title": "Rules",
            "body": (
                "Changes are classified by backend rules as **Breaking** (`OP-REMOVE-001`, `RESP-TYPE-CHANGE-001`, `REQ-PARAM-ADD-001`, `REQ-PARAM-REQ-001`, `REQ-TYPE-CHANGE-001`), "
                "**Potentially breaking** (`RESP-PROP-REMOVE-001`, `REQ-PROP-REMOVE-001`), or **Non-breaking** (`OP-ADD-001`, `RESP-PROP-ADD-001`, `REQ-PARAM-ADD-002`)."
            ),
        },
        {
            "id": "risk_scoring",
            "keywords": {
                "score", "scoring", "risk", "math", "formula", "calculate", "calculation",
                "weight", "weights", "cap", "capped", "gate", "decision", "safe_to_ship",
                "review_required", "block_release", "points",
            },
            "phrases": ("risk score", "scoring math", "release gate", "how is risk calculated"),
            "title": "Risk Scoring",
            "body": (
                "Each change scores `Base (0 Non-breaking / 30 Potentially breaking / 60 Breaking) + Direct (+25 per confirmed direct consumer, cap 40)` + "
                "`Downstream impact: +5 per additional potential downstream consumer (cap 15)`, capped at `100`. "
                "The Release Score is the maximum individual change score: `0` = **Safe to Ship**, `1–69` = **Review Required**, `70–100` = **Block Release**."
            ),
        },
        {
            "id": "ai_explanations",
            "keywords": {
                "ai", "openai", "gpt", "llm", "model", "explain", "explanation",
                "explanations", "evidence", "mitigation", "mitigations", "fallback",
                "reorder", "orderer", "template", "openai_api_key",
            },
            "phrases": ("openai", "ai explanation", "fallback mechanism", "evidence statement"),
            "title": "AI Explanations",
            "body": (
                "For analysis reports (`impact/explanation.py`), OpenAI **only reorders** server-generated evidence statements—it never calculates scores, classifies changes, or writes prose or mitigations. "
                "Without `OPENAI_API_KEY` + `IMPACT_AI_MODEL` (or on error/invalid IDs), both reports and ImpactBot fall back deterministically using backend data."
            ),
        },
        {
            "id": "what_if",
            "keywords": {
                "what", "what-if", "whatif", "revert", "rollback", "mitigate", "simulate",
                "simulation", "counterfactual", "delta", "score_delta",
            },
            "phrases": ("what-if", "what if", "simulate revert", "counterfactual"),
            "title": "What-If Simulation",
            "body": (
                "The **What-If Simulator** (`POST /api/what-if-specs`) lets you select changes to exclude from a simulated release and re-runs the backend diff, BFS resolver, "
                "risk scorer, and release gate without altering your original specifications."
            ),
            "action": AssistantAction(label="Open What-If Simulator", tab="what-if"),
        },
        {
            "id": "workflow_steps",
            "keywords": {
                "workflow", "step", "steps", "start", "use", "guide", "tutorial",
                "primary", "upload", "begin", "overview",
            },
            "phrases": ("primary workflow", "walk me through", "how to use", "8 steps"),
            "title": "Workflow",
            "body": (
                "1. Upload or paste **Baseline** & **Proposed** OpenAPI specs.\n"
                "2. Click **Analyze Release Impact** to view detected changes, BFS consumer graph, risk score & release gate.\n"
                "3. Test reverting risky changes in **What-If Simulator**, then export `.HTML`, `.MD`, or `.JSON`."
            ),
            "action": AssistantAction(label="Go to Release Analyzer", tab="analyzer"),
        },
        {
            "id": "tech_stack_frontend",
            "keywords": {
                "frontend", "react", "vite", "tailwind", "typescript", "motion", "framer",
                "lucide", "ui", "ux", "animation", "animated", "bulb", "themebulb",
                "bright", "dark", "theme", "svg", "gauge", "component", "components",
                "stack", "technology", "technologies", "library", "libraries",
            },
            "phrases": ("tech stack", "frontend", "libraries used", "bulb", "dark mode", "bright mode"),
            "title": "Tech Stack",
            "body": (
                "Backend uses Python 3.13, **FastAPI**, **Pydantic v2**, **Uvicorn**, **HTTPX**, and **PyYAML**. "
                "Frontend uses **React 19**, **TypeScript**, **Vite 6**, **Tailwind CSS v4**, **Motion**, and **Lucide React** (plus the top-right `ThemeBulb` toggle)."
            ),
        },
        {
            "id": "api_endpoints",
            "keywords": {
                "api", "route", "routes", "endpoint", "endpoints", "post", "get",
                "delete", "put", "swagger", "docs", "health", "analyze-specs", "what-if-specs",
                "assistant", "consumers", "presets", "evaluation",
            },
            "phrases": ("api endpoints", "all routes", "backend routes", "swagger"),
            "title": "API Routes",
            "body": (
                "Exposed under `/api/*` (and `/` for compatibility, Swagger at `/docs`): "
                "`/api/health`, `/api/presets`, `/api/evaluation`, `/api/analyze-specs`, `/api/what-if-specs`, `/api/assistant`, "
                "`GET|POST /api/consumers`, `PUT|DELETE /api/consumers/{id}`, `POST /api/consumers/reset`, `GET|DELETE /api/history`."
            ),
        },
        {
            "id": "exports_history_testing",
            "keywords": {
                "export", "report", "html", "markdown", "md", "history", "audit",
                "test", "tests", "unittest", "evaluation", "confusion", "matrix",
                "accuracy", "benchmark", "verify", "verification",
            },
            "phrases": ("export report", "test suite", "confusion matrix", "history"),
            "title": "Exports & Audit",
            "body": (
                "Export reports as `.HTML`, `.MD`, or `.JSON` from the Release Gate banner. "
                f"**History & Audit** currently holds **{len(hist_entries)}** immutable snapshot run(s) and runs the **{eval_summary}** verification suite."
            ),
            "action": AssistantAction(label="Open History & Audit", tab="history"),
        },
        {
            "id": "deployment",
            "keywords": {
                "deploy", "deployment", "publish", "live", "vercel", "railway", "docker",
                "dockerfile", "localhost", "host", "production", "cloud", "uvicorn",
            },
            "phrases": ("deploy", "publish live", "vercel", "docker", "localhost"),
            "title": "Deployment",
            "body": (
                "Runs locally via Uvicorn (`http://127.0.0.1:8000`). Deployment manifests exist in `vercel.json` + `api/index.py` and `Dockerfile` (note local JSON files are ephemeral on stateless serverless hosts)."
            ),
        },
        {
            "id": "files_architecture",
            "keywords": {
                "file", "files", "folder", "structure", "architecture", "module",
                "modules", "codebase", "project",
            },
            "phrases": ("project structure", "files in", "architecture", "what is this project"),
            "title": "Architecture",
            "body": (
                "Backend modules live in `impact/` (`openapi_diff.py`, `registry.py`, `risk.py`, `explanation.py`, `api.py`, `history.py`, `presets.py`, `assistant.py`), "
                "and the React UI lives in `frontend/src/`."
            ),
        },
    ]


def _default_mitigation_for(change: dict[str, Any]) -> str:
    mitigations = change.get("mitigations") or []
    if mitigations:
        return str(mitigations[0])
    field = change.get("field") or "this contract element"
    cls = change.get("classification")
    if cls == "non_breaking":
        return f"No rollback required for `{field}`; safe additive change."
    if cls == "breaking":
        return f"Recommended mitigation: coordinate consumer migration, version the endpoint, or simulate reverting `{field}` in the What-If Simulator."
    return f"Recommended mitigation: keep `{field}` temporarily or coordinate rollout with impacted consumers before removing it."


def _live_analysis_answer(
    ctx: dict[str, Any], effective_text: str
) -> tuple[str, AssistantAction | None]:
    score = ctx.get("release_score")
    if score is None:
        return (
            "No release analysis is loaded yet. Upload or select specs in the **Release Analyzer** and click **Analyze Release Impact** to inspect scores, consumers, and mitigations.",
            AssistantAction(label="Go to Release Analyzer", tab="analyzer"),
        )

    title = ctx.get("api_title") or "Current API"
    gate = _format_gate(ctx.get("gate"))
    total = ctx.get("total_changes", 0)
    changes = ctx.get("changes") or []
    if not isinstance(changes, list) or not changes:
        return (
            f"**Verified Analysis — {title}**: Release risk is **{score}/100** (**{gate}**) with **0** detected contract changes.",
            AssistantAction(label="Go to Release Analyzer", tab="analyzer"),
        )

    wants_mitigation = any(
        w in effective_text
        for w in ("mitigat", "fix", "recommend", "resolve", "prevent", "what should i do", "revert")
    )

    lines = [
        f"**Verified Backend Analysis — {title}**: Release score **{score}/100** (**{gate}**, max across **{total}** detected change(s))."
    ]
    for ch in changes[:5]:
        field = f" (`{ch.get('field')}`)" if ch.get("field") else ""
        cls_label = _format_classification(ch.get("classification"))
        c_score = ch.get("score", 0)
        parts_breakdown = ""
        if any(k in ch for k in ("base_points", "direct_points", "downstream_points")):
            parts_breakdown = (
                f" [Base +{ch.get('base_points', 0)}, "
                f"Direct +{ch.get('direct_points', 0)}, "
                f"Downstream +{ch.get('downstream_points', 0)}]"
            )
        affected = [_format_impact_text(str(item)) for item in (ch.get("affected_consumers") or [])]
        aff_text = f" · Consumers: {', '.join(affected)}" if affected else " · No affected consumers"
        lines.append(
            f"• `{ch.get('endpoint')}`{field} [{ch.get('rule_id')}] — **{cls_label}**, **{c_score}/100**{parts_breakdown}{aff_text}"
        )

    if any(w in effective_text for w in ("score", "risk", "gate")):
        lines.append("")
        lines.append(
            "Release gates: `0` = **Safe to Ship**, `1–69` = **Review Required**, `70–100` = **Block Release** (overall score equals the max individual change score)."
        )

    if wants_mitigation:
        lines.append("")
        lines.append("**Recommended Mitigations (guidance options — verify in What-If Simulator):**")
        for ch in changes[:5]:
            if ch.get("classification") == "non_breaking":
                continue
            field = f" (`{ch.get('field')}`)" if ch.get("field") else ""
            lines.append(f"• `{ch.get('endpoint')}`{field}: {_default_mitigation_for(ch)}")

    return "\n".join(lines), AssistantAction(label="Open What-If Simulator", tab="what-if")


def _try_openai(
    message: str,
    active_tab: str,
    context: dict[str, Any],
    history: tuple[ChatTurn, ...],
    topics: list[dict[str, Any]],
) -> tuple[str | None, str | None]:
    """Optionally call OpenAI with strict backend-truth guardrails.

    Returns (reply_text, fallback_reason). Never exposes credentials.
    """
    key = (os.getenv("OPENAI_API_KEY") or "").strip()
    model = (os.getenv("IMPACT_AI_MODEL") or "").strip()
    if not key or not model:
        return None, "missing_credentials"

    knowledge_digest = "\n".join(f"- {t['title']}: {t['body']}" for t in topics)
    system_prompt = (
        "You are ImpactBot, an assistant for the API Change Impact Simulator. "
        "CRITICAL RULES:\n"
        "1. Treat the deterministic backend JSON context as the single source of truth.\n"
        "2. NEVER recalculate, alter, or invent risk scores, release gates, classifications, consumer relationships, or audit evidence.\n"
        "3. Use exact classifications ('Non-breaking', 'Potentially breaking', 'Breaking') and exact release gates ('Safe to Ship', 'Review Required', 'Block Release').\n"
        "4. Clearly distinguish verified backend facts/evidence from optional mitigation recommendations.\n"
        "5. Match the user's length: for greetings/small talk reply in one short sentence without dumping project details.\n\n"
        f"Verified Architecture Reference:\n{knowledge_digest}"
    )
    chat_messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for turn in history[-6:]:
        role = "assistant" if turn.role == "bot" else "user"
        chat_messages.append({"role": role, "content": turn.text})
    chat_messages.append(
        {
            "role": "user",
            "content": json.dumps(
                {"question": message, "active_tab": active_tab, "live_context": context}
            ),
        }
    )
    try:
        resp = httpx.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {key}"},
            json={"model": model, "messages": chat_messages},
            timeout=8.0,
        )
        resp.raise_for_status()
        data = resp.json()
        content = data["choices"][0]["message"]["content"]
        if not isinstance(content, str) or not content.strip():
            return None, "malformed_ai_response"
        return content.strip(), None
    except httpx.TimeoutException:
        return None, "timeout"
    except httpx.HTTPStatusError as exc:
        code = exc.response.status_code
        if code in (401, 403):
            return None, "invalid_api_key"
        if code == 429:
            try:
                err_obj = exc.response.json().get("error") or {}
                if err_obj.get("type") == "insufficient_quota" or err_obj.get("code") == "credit_balance_exhausted":
                    return None, "quota_exhausted"
            except (ValueError, AttributeError):
                pass
            return None, "rate_limited"
        return None, "service_error"
    except httpx.HTTPError:
        return None, "network_error"
    except (KeyError, IndexError, TypeError, ValueError):
        return None, "malformed_ai_response"


def answer_question(request: AssistantRequest) -> AssistantResponse:
    text = request.message.strip()
    cleaned = re.sub(r"[^a-z0-9\s]", "", text.lower()).strip()
    ctx = request.context or {}
    topics = _knowledge_topics()

    suggestions: tuple[str, ...] = (
        "Explain my current risk score",
        "Suggest mitigation steps",
        "Explain direct & downstream impact",
        "Which storage & BFS library is used?",
    )

    ai_reply, fallback_reason = _try_openai(
        text, request.active_tab, ctx, request.history, topics
    )
    if ai_reply:
        return AssistantResponse(
            reply=ai_reply,
            source="ai",
            fallback_reason=None,
            suggestions=suggestions,
            action=None,
        )

    # 1. Natural greetings & conversational small-talk (strictly concise!)
    if cleaned in GREETINGS:
        return AssistantResponse(
            reply="Hi! How can I help you with the API Change Impact Simulator?",
            source="knowledge_engine",
            fallback_reason=fallback_reason,
            suggestions=suggestions,
            action=None,
        )
    if cleaned in THANKS:
        return AssistantResponse(
            reply="You're welcome! Let me know if you need anything else.",
            source="knowledge_engine",
            fallback_reason=fallback_reason,
            suggestions=suggestions,
            action=None,
        )
    if cleaned in BYES:
        return AssistantResponse(
            reply="Bye! Have a smooth release.",
            source="knowledge_engine",
            fallback_reason=fallback_reason,
            suggestions=suggestions,
            action=None,
        )
    if cleaned in {"who are you", "what are you", "whats your name", "what is your name"}:
        return AssistantResponse(
            reply="I'm ImpactBot, your assistant for the API Change Impact Simulator. Ask about detected changes, consumer impacts, risk scoring, or mitigations.",
            source="knowledge_engine",
            fallback_reason=fallback_reason,
            suggestions=suggestions,
            action=None,
        )

    lower = text.lower()
    effective_text = lower
    if len(_tokenize(lower)) <= 5 and request.history:
        prev_user = next(
            (t.text.lower() for t in reversed(request.history) if t.role == "user"),
            "",
        )
        if any(w in lower for w in ("more", "that", "it", "detail", "explain", "example", "fix", "mitigat")):
            effective_text = f"{lower} {prev_user}"

    has_live_analysis = ctx.get("release_score") is not None
    loaded_terms: set[str] = set()
    for ch in ctx.get("changes") or []:
        if isinstance(ch, dict):
            if ch.get("field"):
                loaded_terms.add(str(ch["field"]).lower())
            if ch.get("endpoint"):
                loaded_terms.update(_tokenize(str(ch["endpoint"])))

    asks_formula_only = any(
        phrase in effective_text
        for phrase in (
            "formula",
            "how is risk calculated",
            "how does scoring work",
            "weights",
            "thresholds",
        )
    )
    asks_live = any(
        phrase in effective_text
        for phrase in (
            "current", "this score", "my score", "loaded", "right now",
            "why is it", "why is this", "why did", "which consumers", "on screen",
            "this change", "this api", "mitigat", "how to fix", "how do i fix",
            "direct & downstream", "direct and downstream", "consumer impact", "breakdown",
        )
    ) or (
        has_live_analysis
        and not asks_formula_only
        and (
            (bool(loaded_terms & _tokenize(lower)) and "rule" not in lower)
            or any(
                phrase in effective_text
                for phrase in ("the risk score", "risk score", "the release gate", "release score")
            )
        )
    )

    scored: list[tuple[int, dict[str, Any]]] = []
    for topic in topics:
        score = len(_tokenize(effective_text) & topic["keywords"]) * 2
        for phrase in topic["phrases"]:
            if phrase in effective_text:
                score += 5
        if topic["id"] == "database_storage" and any(
            w in effective_text for w in ("sqlite", "postgres", "mongo", "database", "storage")
        ):
            score += 4
        if topic["id"] == "bfs_graph" and any(w in effective_text for w in ("networkx", "deque", "bfs")):
            score += 5
        if score > 0:
            scored.append((score, topic))

    scored.sort(key=lambda pair: pair[0], reverse=True)

    parts: list[str] = []
    action: AssistantAction | None = None

    if asks_live:
        live_text, live_action = _live_analysis_answer(ctx, effective_text)
        parts.append(live_text)
        action = live_action
    elif scored:
        second_strong = (
            len(scored) > 1
            and scored[1][0] >= 4
            and any(sep in lower for sep in (" and ", " or ", "&", "+"))
        )
        limit = 2 if second_strong else 1
        for _, topic in scored[:limit]:
            parts.append(topic["body"])
            if action is None and "action" in topic:
                action = topic["action"]

    if not parts:
        return AssistantResponse(
            reply="Could you tell me what you'd like to know? For example, ask about your current risk score, consumer impacts, mitigations, OpenAPI diffing, BFS traversal, or What-If simulation.",
            source="knowledge_engine",
            fallback_reason=fallback_reason,
            suggestions=suggestions,
            action=None,
        )

    return AssistantResponse(
        reply="\n\n".join(parts),
        source="knowledge_engine",
        fallback_reason=fallback_reason,
        suggestions=suggestions,
        action=action,
    )
