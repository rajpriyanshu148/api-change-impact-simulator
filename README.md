<div align="center">

![API Change Impact Simulator Hero Banner](docs/assets/hero-banner.svg)

[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)](requirements.txt)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?style=for-the-badge&logo=fastapi&logoColor=white)](impact/api.py)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](frontend/package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](frontend/tsconfig.json)
[![Evaluation 38/38](https://img.shields.io/badge/Evaluation-38%2F38_Passed-10b981?style=for-the-badge)](evaluation_results.json)
[![Tests 25+13](https://img.shields.io/badge/Tests-25_Backend_%2B_13_Frontend-22d3ee?style=for-the-badge)](tests/test_modules.py)

[![Live on Render](https://img.shields.io/badge/Live_Demo-Render-46E3B7?style=for-the-badge&logo=render&logoColor=black)](https://api-change-impact-simulator.onrender.com/)

### [Live App on Render](https://api-change-impact-simulator.onrender.com/) · [Live Swagger Docs](https://api-change-impact-simulator.onrender.com/docs) · [Site & Function Walkthrough](SITE_WALKTHROUGH_AND_FUNCTIONS.md) · [Interactive Infographic](docs/infographic.html) · [Static Verification Output](API_Impact_Output.html)

</div>

> **Live Deployment:** Hosted via Docker + Blueprint (`render.yaml`) at **[https://api-change-impact-simulator.onrender.com/](https://api-change-impact-simulator.onrender.com/)** (`GET /api/health` verified `200 OK`). Note that the Render free tier spins down after idle periods (cold start ~30–50s) and local JSON persistence (`data/consumers.json`, `data/history.json`) resets on container restarts.

| Live Endpoint | URL |
|---|---|
| **Deployed Application (UI)** | https://api-change-impact-simulator.onrender.com/ |
| **Interactive API Docs (Swagger UI)** | https://api-change-impact-simulator.onrender.com/docs |
| **OpenAPI Schema JSON** | https://api-change-impact-simulator.onrender.com/openapi.json |
| **Engine Health Check** | https://api-change-impact-simulator.onrender.com/api/health |

---

## Animated System Architecture

![End-to-End Deterministic Architecture Pipeline](docs/assets/architecture-flow.svg)

```mermaid
flowchart LR
    A["Baseline & Proposed Specs<br/>(OpenAPI 3.0 / 3.1 JSON/YAML)"] --> B["openapi_diff.py<br/>$ref + allOf Resolver"]
    B --> C["registry.py<br/>collections.deque BFS"]
    C --> D["risk.py<br/>Deterministic 0-100 Scorer"]
    D --> E{"Release Gate"}
    E -->|0| F["Safe to Ship"]
    E -->|1 - 69| G["Review Required"]
    E -->|70 - 100| H["Block Release"]
    D --> I["history.py<br/>Immutable JSON Snapshots"]
    D --> J["What-If Simulator<br/>POST /api/what-if-specs"]
    D --> K["ImpactBot + Exporter<br/>.HTML / .MD / .JSON"]
```

---

## Deterministic Risk Scoring Model

![Deterministic Risk Formula Infographic](docs/assets/risk-formula-infographic.svg)

- **Base Risk:** `0` **Non-breaking** · `30` **Potentially breaking** · `60` **Breaking**
- **Direct Consumer Impact:** `+25` per unique confirmed direct consumer (`cap 40`; potential direct impact adds `0`)
- **Downstream impact:** `+5` per additional potential downstream consumer (`cap 15`)
- **Release Score & Gates:** Maximum individual change score across the diff (`cap 100`): `0` = **Safe to Ship**, `1–69` = **Review Required**, `70–100` = **Block Release**

---

## Quick Start (Local Development)

<details open>
<summary><strong>1. Run Backend & Built React Dashboard Locally (Python 3.11+ & Node.js 20+)</strong></summary>

```powershell
# Backend setup
py -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt

# Frontend build
cd frontend
npm install
npm run build
cd ..

# Launch FastAPI + React SPA on localhost
.venv\Scripts\python.exe -m uvicorn impact.api:app --host 127.0.0.1 --port 8000
```

On macOS/Linux, use `python3 -m venv .venv` and `.venv/bin/python`. Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) or [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

</details>

<details>
<summary><strong>2. Interactive Infographic & Optional GitHub Pages Publishing</strong></summary>

- Open [`docs/infographic.html`](docs/infographic.html) locally in any browser for an interactive walkthrough featuring live scenario switching, a step-by-step `collections.deque` BFS visualizer, and an interactive `0–100` formula calculator.
- `.github/workflows/pages.yml` automatically deploys `docs/` to GitHub Pages on pushes to `main` when GitHub Pages is enabled under **Settings → Pages → Build and deployment → GitHub Actions**.

</details>

<details>
<summary><strong>3. Optional OpenAI Configuration (Deterministic Fallback Included)</strong></summary>

The application works offline with deterministic explanations and fallback guidance. To enable optional OpenAI statement ordering (`impact/explanation.py`) and conversational phrasing in ImpactBot (`impact/assistant.py`), configure `.env` locally or export server-side environment variables:

```powershell
$env:OPENAI_API_KEY="your-key-here"
$env:IMPACT_AI_MODEL="gpt-4o-mini"
```

- Never commit `.env` or API keys to source control or frontend code (`.env` is excluded via `.gitignore`).
- Missing keys, `401`/`403` errors, `429` rate limits/exhausted credits, timeouts, network errors, and malformed responses fall back automatically to deterministic backend output (`fallback_reason` surfaced transparently).

</details>

---

## Architecture & API Endpoints

<details>
<summary><strong>Repository Structure & FastAPI Routes</strong></summary>

| Path | Role |
|---|---|
| `impact/api.py` | Central FastAPI application exposing `/api/*`, compatibility root routes, `.env` loader, `/docs`, and built SPA serving. |
| `impact/openapi_diff.py` | OpenAPI `3.0.x` / `3.1.x` JSON/YAML parser (2 MiB limit), `$ref` / `allOf` resolver, and semantic diff classifier. |
| `impact/registry.py` | JSON-backed `ConsumerRegistryStore` (`data/consumers.json`) and `collections.deque` BFS multi-hop downstream resolver. |
| `impact/risk.py` | Deterministic `0–100` scorer and release gate evaluator. |
| `impact/explanation.py` | Deterministic evidence/mitigation builder + optional OpenAI evidence-orderer with `template` fallback. |
| `impact/history.py` | JSON-backed `HistoryStore` (`data/history.json`, max 25 runs) persisting immutable analysis snapshots. |
| `impact/assistant.py` | ImpactBot API handler combining live analysis context, deterministic fallback, and OpenAI guardrails. |
| `frontend/src/` | React 19 + TypeScript + Tailwind CSS v4 + Motion dashboard (`RiskGauge`, `BlastGraph`, `WhatIfPanel`, `RegistryPanel`, `HistoryAuditPanel`, `ProjectChatbot`, `ThemeBulb`, `ScoringGuideModal`). |
| `docs/` | Interactive infographic (`docs/infographic.html`) + animated SVG banners (`docs/assets/*.svg`). |
| `SITE_WALKTHROUGH_AND_FUNCTIONS.md` | Guided tour of every screen plus complete backend & frontend function reference. |
| `Dockerfile` & `render.yaml` | Multi-stage Node 22 + Python 3.13 container build and Render Blueprint deployment manifest. |

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | Health status, model version (`prototype-v1`), and boolean `ai_configured`. |
| `GET /api/presets` | Starter OpenAPI 3.1 templates (`Users & Profile`, `Payments & Checkout`, `Orders & Fulfillment`). |
| `POST /api/analyze-specs` | Parses specs, resolves BFS impacts, computes risk & explanations, and saves an immutable snapshot when `save_to_history=true`. |
| `POST /api/what-if-specs` | Validates `reverted_change_ids` and recalculates scenario risk and gate server-side. |
| `GET\|POST /api/consumers` | Lists or registers/upserts consumers (rejects self-dependencies and unknown upstream IDs). |
| `PUT\|DELETE /api/consumers/{id}` | Updates consumers in-place or deletes them while pruning dangling `depends_on` edges. |
| `POST /api/consumers/reset` | Restores default 5-service consumer registry without deleting history. |
| `GET\|DELETE /api/history` | Lists persisted runs or clears history. |
| `GET\|DELETE /api/history/{id}` | Retrieves or deletes an individual snapshot record (`404` when absent). |
| `POST /api/assistant` | ImpactBot endpoint rejecting blank queries (`400`) and returning grounded answers or fallback reasons. |
| `GET /api/evaluation` | Returns or re-runs (`?refresh=true`) the 38-check evaluation suite. |

</details>

---

## Verification & Known Limitations

<details>
<summary><strong>Run Automated Test Suites (38 Eval · 25 Backend · 13 Frontend)</strong></summary>

```powershell
# Evaluation suite (38 checks)
.venv\Scripts\python.exe -m impact.output

# Backend Python unit & integration suite (25 tests)
.venv\Scripts\python.exe -m unittest discover -s tests -v

# Frontend TypeScript check & production build
cd frontend; npm run build; cd ..

# Frontend Node test suite (13 tests across 7 files)
node --test frontend\tests\exportReport.test.mjs frontend\tests\exportConsistency.test.mjs frontend\tests\whatIfSimulator.test.mjs frontend\tests\consumerRegistry.test.mjs frontend\tests\historyAudit.test.mjs frontend\tests\impactBot.test.mjs frontend\tests\uploadValidation.test.mjs
```

</details>

- **OpenAPI Support:** Supports OpenAPI `3.0.x` and `3.1.x` JSON/YAML (`2 MiB` max per file); Swagger `2.0` and OpenAPI `3.2` are unsupported.
- **Persistence:** Uses local JSON files (`data/consumers.json` and `data/history.json`, falling back to `$TMPDIR/api_impact_data/` on read-only hosts) rather than a SQL/NoSQL database; ephemeral on stateless serverless hosts.
- **Optional AI Verification:** OpenAI transport, ordering, and error fallbacks are verified via mocks in tests; live testing with the local key hit `HTTP 429` (`credit_balance_exhausted`), confirming deterministic fallback works end-to-end without funded credits.
- **Security Scope:** Academic prototype with wildcard CORS (`allow_origins=["*"]`) and no authentication layer.
