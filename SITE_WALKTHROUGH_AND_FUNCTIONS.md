# API Change Impact Simulator — Site Walkthrough & Function Reference

> Complete guided walkthrough of the live application (`https://api-change-impact-simulator.onrender.com/`) paired with a verified function-by-function map across the FastAPI backend (`impact/`) and React + TypeScript frontend (`frontend/src/`).

---

## Part 1: Step-by-Step Site Walkthrough

### 1. Header, Theme Controls & Global Chrome
When you open the application (`App.tsx`), the top bar and overlay controls provide:
- **Engine Status Pill (`ENGINE ONLINE · v1.0.0`):** Polls `GET /api/health` on load to verify the FastAPI backend is reachable and displays engine/AI readiness (`ai_configured`).
- **How It Works Button (`ScoringGuideModal`):** Opens a modal explaining OpenAPI 3.0/3.1 contract diffing, BFS dependency discovery, deterministic risk weights (`0` / `30` / `60`, Direct `+25` cap `40`, Downstream `+5` cap `15`), release gates (`0`, `1–69`, `70–100`), and optional AI evidence ordering.
- **API `/docs` Link:** Opens FastAPI's interactive Swagger UI (`/docs`).
- **Bright / Dark Bulb (`ThemeBulb`):** Animated hanging pull-cord lightbulb that toggles `.dark` mode across the whole interface.
- **Cursor Tracker (`CursorTracker`):** Ambient mouse cursor glow/ring animation layered softly behind interactive panels.
- **Footer:** Displays `Release Analysis Engine | OpenAPI 3.0/3.1 | Deployed on Render`.

---

### 2. Primary 4 Tabs

#### Tab 1: Release Analyzer (`App.tsx` + `BlastGraph.tsx` + `RiskGauge.tsx` + `EvidenceStream.tsx`)
1. **Starter Specs & Editors:** Load one of three OpenAPI 3.1 presets (`Users & Profile Service`, `Payments & Checkout API`, `Orders & Fulfillment API`), paste specifications into **BASELINE SPEC (OLD / CURRENT)** and **PROPOSED SPEC (NEW / CANDIDATE)**, or upload `.json` / `.yaml` / `.yml` files (validated up to `2 MiB` by `validateUploadedSpecFile`). Failed uploads or invalid specs display categorized errors (`Invalid JSON specification`, `Invalid YAML specification`, malformed OpenAPI) without overwriting user editor text.
2. **AI-Assisted Evidence Ordering (Optional):** Toggleable checkbox (`explain_with_ai`) telling the backend whether to try OpenAI to reorder server-generated evidence statements (never alters scores, classifications, or mitigations). Shows clear deterministic fallback status when `OPENAI_API_KEY` is absent or unavailable.
3. **Analyze Release Impact:** Disables duplicate clicks, posts to `POST /api/analyze-specs`, and renders:
   - **Release Gate Banner & Score:** Shows `SAFE TO SHIP` (`0`), `REVIEW REQUIRED` (`1–69`), or `BLOCK RELEASE` (`70–100`), timestamp, and processing duration metadata.
   - **Detected Changes List:** Cards classifying each contract delta strictly as **Non-breaking**, **Potentially breaking**, or **Breaking**, with per-change point breakdowns (`Base`, `Direct`, `Downstream`).
   - **Consumer Blast-Radius Topology (`BlastGraph`):** Interactive responsive SVG + service cards showing `OPENAPI ENDPOINT` -> `API DELTA` -> direct services (**Confirmed Direct Impact** / **No Confirmed Impact**) -> downstream pipelines (**Potential Downstream Impact**) discovered via BFS.
   - **Risk Gauge (`RiskGauge`):** SVG radial arc showing all three gate thresholds (`0`, `1–69`, `70–100`), deterministic score disclaimer, and exact component weights.
   - **Audit Evidence & Mitigations (`EvidenceStream`):** Deterministic evidence statements cited by evidence ID alongside clear mitigation guidance options.
4. **Report Exports (`exportReport.ts`):** **Export .HTML**, **Export .MD**, and **Export .JSON** download self-contained reports representing the exact current analysis (with XSS-safe HTML escaping).

#### Tab 2: What-If Simulator (`WhatIfPanel.tsx` + `whatIfUtils.ts`)
1. Lists every detected change with checkboxes to select one or more candidate rollbacks (plus **Revert All** / **Clear** controls).
2. Calls **`POST /api/what-if-specs`** (never computes scores in React) so the backend excludes reverted change IDs from the scenario and re-runs deterministic risk scoring and BFS impact resolution.
3. Displays an **Original Release vs. Simulated Release** comparison table (detected changes count, release score delta, release gate transition, and removed vs. remaining consumer impacts), plus clean **Reverted** vs. **Remaining** lists and an empty-change state when all changes are reverted.

#### Tab 3: Consumer Registry (`RegistryPanel.tsx` + `registryUtils.ts`)
1. Displays all registered services and pipelines persisted in local JSON (`data/consumers.json`), clearly showing **Direct Subscriptions** (`method`, `endpoint`, `fields`) vs. **`depends_on` Downstream Graph**.
2. **Add / Edit Consumer (`POST /api/consumers`, `PUT /api/consumers/{consumer_id}`):** Validates unique IDs, required fields, non-empty endpoint subscriptions, preserves multi-endpoint subscriptions during edits, and blocks self-dependencies or unknown dependencies.
3. **Delete & Reset (`DELETE /api/consumers/{consumer_id}`, `POST /api/consumers/reset`):** Uses inline confirmation buttons before deleting consumers (cleaning dangling dependency references safely) or restoring the 5 default consumers (`Mobile App (iOS / Android)`, `Web Customer Portal`, `Partner Webhook Dispatcher`, `Analytics & Reporting Warehouse`, `Billing Reconciliation Worker`).

#### Tab 4: History & Audit (`HistoryAuditPanel.tsx`)
1. Lists up to 25 immutable release analysis snapshots saved in `data/history.json` (`GET /api/history`), along with the live benchmark status (`GET /api/evaluation`).
2. **Inspect Snapshot (`GET /api/history/{entry_id}`):** Opens preserved detected changes, risk breakdown, consumer impacts, and audit evidence from the moment of analysis—unaffected by later edits to the Consumer Registry or What-If simulations.
3. **Delete / Clear (`DELETE /api/history/{entry_id}`, `DELETE /api/history`):** Uses inline confirmation before permanently deleting a snapshot or clearing history.

---

### 3. Floating ImpactBot Guide (`ProjectChatbot.tsx` + `impact/assistant.py`)
- Floating animated mascot button at bottom-right opens the **ImpactBot** assistant (`POST /api/assistant`).
- Displays animated thinking dots (`1.2s–2.3s` pacing) while querying the backend.
- Keeps greetings concise (e.g., `"hi"`), explains the **currently loaded analysis** when asked about risk/changes/consumers/mitigations (including `"Explain the risk score"`), and answers codebase architecture questions (storage, `collections.deque` BFS, OpenAPI `$ref`/`allOf` diffing, scoring formula, exports, deployment).
- Runs via `OPENAI_API_KEY` + `IMPACT_AI_MODEL` with strict anti-hallucination guardrails when configured, or switches cleanly to `knowledge_engine` deterministic fallback (`missing_credentials`, timeouts, HTTP 401/429/5xx, malformed responses) with clear UI status indicators and zero credential exposure.

---

## Part 2: Backend Python Functions & Endpoints (`impact/`)

### `impact/api.py` — Central FastAPI Application & Routes
*Mounted at both `/` and `/api` via `APIRouter` (`app.include_router`).*

| Function / Route | Purpose |
|---|---|
| `_load_local_env()` | Loads `OPENAI_API_KEY` and `IMPACT_AI_MODEL` from local `.env` if not already set in the environment (does not overwrite host variables). |
| `release_gate(score)` | Maps a `0–100` integer score to `SAFE_TO_SHIP` (`0`), `REVIEW_REQUIRED` (`1–69`), or `BLOCK_RELEASE` (`70–100`). |
| `report(analysis, ai=False)` | Runs `score_release` and generates per-change `Explanation`s (using `configured_orderer()` only if `ai=True`), returning `AnalysisReport`. |
| `compare(baseline, scenario)` | Runs `report()` on baseline and scenario inputs and returns `WhatIfReport` (`score_delta`, `baseline_gate`, `scenario_gate`). |
| `GET /api/health` (`health`) | Returns service health (`status`, `version`, `model_version`, `ai_configured`). |
| `POST /api/analyze` (`analyze`) | Low-level analysis endpoint accepting pre-built `AnalysisInput` changes. |
| `POST /api/what-if` (`what_if`) | Low-level What-If endpoint comparing `baseline` and `scenario` `AnalysisInput`s. |
| `GET /api/presets` (`presets`) | Returns starter OpenAPI 3.1 presets from `SPEC_PRESETS`. |
| `GET /api/consumers` (`list_consumers`) | Returns registered consumers from `ConsumerRegistryStore`. |
| `POST /api/consumers` (`upsert_consumer`) | Creates or updates a consumer after subscription/dependency validation. |
| `PUT /api/consumers/{consumer_id}` (`update_consumer`) | Updates an existing consumer by ID (`404` if missing, `422` on path/body mismatch). |
| `DELETE /api/consumers/{consumer_id}` (`delete_consumer`) | Removes a consumer and cleans references cleanly. |
| `POST /api/consumers/reset` (`reset_consumers`) | Resets `data/consumers.json` to the 5 default seeded consumers. |
| `POST /api/analyze-specs` (`analyze_specs`) | Main pipeline: parses JSON/YAML specs -> diffs contracts -> runs BFS consumer resolution -> scores release & builds evidence -> optionally records immutable snapshot in `HistoryStore` -> returns `SpecAnalysisReport`. |
| `POST /api/what-if-specs` (`what_if_specs`) | Reverts selected `reverted_change_ids` (rejecting unknown IDs), recomputes baseline and scenario analyses through the backend engine, and returns `WhatIfSpecsReport` without mutating specs or history. |
| `GET /api/history` (`list_history`) | Lists stored analysis summaries from `HistoryStore`. |
| `GET /api/history/{entry_id}` (`get_history_entry`) | Returns a full immutable history snapshot (`404` if not found). |
| `DELETE /api/history/{entry_id}` (`delete_history_entry`) | Deletes a single history entry (`404` if not found). |
| `DELETE /api/history` (`clear_history`) | Clears all stored history records. |
| `POST /api/assistant` (`assistant`) | Validates non-empty message (`400` if blank) and delegates to `answer_question()`. |
| `GET /api/demo/{scenario}` (`demo`) & `GET /api/demo-what-if` (`demo_what_if`) | Built-in seeded fixture scenarios for quick inspection/tests. |
| `GET /api/evaluation` (`evaluation`) | Returns benchmark + classification evaluation metrics (`refresh=true` recomputes dynamically). |
| `GET /{full_path:path}` (`serve_spa`) | Serves compiled React static assets (`frontend/dist`) and blocks path traversal. |

### `impact/models.py` — Domain Data Models
- `Record`: Base Pydantic `BaseModel` (`extra="forbid"` / strict field validation).
- `Classification`: Enum with `non_breaking`, `potentially_breaking`, `breaking`.
- `ImpactStatus`: Enum with `confirmed_direct`, `potential_downstream`, `no_impact`.
- `ConsumerImpact`, `Change`, `AnalysisInput`: Typed records representing impacted consumers, detected OpenAPI changes, and analyzer inputs.

### `impact/openapi_diff.py` — OpenAPI 3.0/3.1 Parser & Contract Diff Engine
- `parse_openapi_spec(raw)`: Safely parses JSON or YAML (`yaml.safe_load`), verifies OpenAPI `3.0.x` / `3.1.x` structure and required fields, rejects malformed input with clear errors.
- `resolve_ref(doc, node, seen=None)`: Recursively resolves local `#/components/...` `$ref` pointers with cycle detection (`seen`).
- `extract_schema_properties(doc, schema, ...)`: Flattens object `properties`, `required` fields, and composed `allOf` schemas safely.
- `_extract_response_map(doc, op)`: Extracts HTTP status code -> response field schemas per operation.
- `_extract_request_fields(doc, path_item, op)`: Extracts path/query/header parameters and request-body properties + `required` flags.
- `_slug(text)`: Deterministic URL/field ID sanitizer for generating stable `change_id`s.
- `diff_openapi_specs(baseline_raw, proposed_raw, consumers=None)`: Compares endpoints, request parameters/fields, and response properties between baseline and proposed documents; assigns rule IDs (`RESP-PROP-REMOVE-001`, `RESP-TYPE-CHANGE-001`, `REQ-PARAM-REQ-001`, etc.) and resolves consumer blast radius via `resolve_consumer_impacts()`.

### `impact/registry.py` — Consumer Registry & BFS Dependency Traversal
- `ConsumerSubscription` & `RegisteredConsumer`: Schemas for endpoint/field subscriptions and `depends_on` edges.
- `_storage_path(filename)`: Resolves `data/` storage path and falls back to `tempfile.gettempdir()` if running in a read-only filesystem.
- `ConsumerRegistryStore`: Manages `data/consumers.json` (`list_consumers`, `save_consumers`, `_validate_consumer_deps`, `create_consumer`, `update_consumer`, `upsert_consumer`, `delete_consumer`, `reset`). Prevents duplicate IDs, self-dependencies, and unknown targets.
- `_matches_endpoint(sub_endpoint, target_endpoint)`: Matches consumer endpoint subscriptions cleanly.
- `resolve_consumer_impacts(consumers, endpoint, field, ...)`: Performs **BFS using Python `collections.deque`** from direct subscribers (`confirmed_direct`) across `depends_on` edges to mark reachable downstream consumers (`potential_downstream`) without duplicating diamond or cyclic paths, and unrelated services as `no_impact`.

### `impact/risk.py` — Deterministic Risk Engine
- `ScoringWeights`: Immutable weight configuration (`non_breaking=0`, `potentially_breaking=30`, `breaking=60`, `confirmed_direct_each=25` cap `40`, `potential_downstream_each=5` cap `15`, `change_cap=100`).
- `ChangeScore` & `ReleaseScore`: Per-change point breakdowns and overall release rollup.
- `score_release(analysis)`: Computes each change score capped at `100`, sets `release_score` to the **maximum individual change score** (`0` if no changes).

### `impact/explanation.py` — Evidence Generation & Optional AI Ordering
- `Statement` & `Explanation`: Typed evidence items (`evidence_id`, `text`) plus source/fallback metadata.
- `_classification_label(classification)`: Formats human-readable labels (`Non-breaking`, `Potentially breaking`, `Breaking`).
- `evidence_for(change, score)`: Builds deterministic audit statements covering the change classification, risk math, consumer blast radius, and mitigation options.
- `explain(change, score, orderer=None)`: Applies an optional AI ordering adapter over server-generated statement IDs (falling back safely on any error or invalid ID list without changing scores or text).
- `configured_orderer()`: Inspects `OPENAI_API_KEY` and `IMPACT_AI_MODEL` to provide the OpenAI evidence-ordering adapter when enabled.

### `impact/history.py` — Immutable Snapshot Storage
- `HistoryStore`: Manages `data/history.json` (`list_entries`, `get_entry`, `record_analysis`, `delete_entry`, `clear`), persisting deep-copied snapshot records (max `25` entries) safely so historical audits cannot be mutated by future registry edits.

### `impact/assistant.py` — ImpactBot Service & Guardrails
- `ChatTurn`, `AssistantRequest`, `AssistantAction`, `AssistantResponse`: Request/response models for multi-turn chat and tab navigation shortcuts.
- `_tokenize`, `_format_gate`, `_format_classification`, `_format_impact_text`: Text normalization and canonical terminology formatters.
- `_knowledge_topics()`: Curated codebase knowledge covering storage (`data/consumers.json`, `data/history.json`), `collections.deque` BFS, OpenAPI diffing, risk formulas, What-If simulation, ImpactBot guardrails, and deployment files.
- `_default_mitigation_for(change)`: Deterministic rule-specific mitigation guidance separated from factual evidence.
- `_live_analysis_answer(ctx, effective_text)`: Formats verified live run risk scores, per-change breakdowns, affected consumers, release gate thresholds, and optional mitigations.
- `_try_openai(message, active_tab, context, history, model)`: Calls OpenAI Chat Completions using environment config (`OPENAI_API_KEY` + `IMPACT_AI_MODEL`), grounding prompts strictly in the active context and returning structured fallback reasons (`missing_credentials`, `auth_error`, `quota_exhausted`, `rate_limited`, `timeout`, `network_error`, `malformed_response`) on failure.
- `answer_question(request)`: Handles concise greetings, OpenAI delegation when configured, or deterministic knowledge/context matching (`asks_live` vs formula/architecture queries).

### `impact/evaluate.py`, `impact/classification_evaluation.py`, `impact/performance_evaluation.py`, `impact/output.py`, `impact/demo.py`
- `evaluate.py` (`consumer`, `breaking_fixture`, `review`, `run_evaluation`): Runs core risk/rule verification checks (`14` fixture checks + benchmark suite).
- `classification_evaluation.py` (`_spec_for`, `evaluate_classification_dataset`): Evaluates the extended `24`-case contract classification dataset (`classification_evaluation_dataset.json`, totaling `38` combined checks with `output.collect()`).
- `performance_evaluation.py` (`build_spec_pair`, `run_performance_evaluation`, `main`): Measures multi-endpoint OpenAPI diff + BFS throughput and writes reproducible latency stats.
- `output.py` (`collect`, `html_report`): CLI runner (`python -m impact.output`) printing `"38 of 38 checks passed."` and building standalone HTML check output.
- `demo.py` (`spec`, `properties`, `demo_diff`, `restore_email`): Seeded fixture helpers used by tests and `/api/demo/*` routes.

---

## Part 3: Frontend TypeScript & React Modules (`frontend/src/`)

### Core Client, Types & Utilities
- **`api.ts` (`request`, `api`):** Typed HTTP client wrapping `/api/*` endpoints (`health`, `presets`, `analyzeSpecs`, `whatIfSpecs`, `listConsumers`, `upsertConsumer`, `updateConsumer`, `deleteConsumer`, `resetConsumers`, `listHistory`, `getHistoryEntry`, `deleteHistoryEntry`, `clearHistory`, `evaluation`, `askAssistant`).
- **`types.ts`:** Canonical union types (`Classification`, `ImpactStatus`, `ReleaseGate`), formatter (`formatClassification`), and interfaces matching FastAPI Pydantic responses.
- **`uploadUtils.ts` (`MAX_UPLOAD_BYTES`, `getExtension`, `validateUploadedSpecFile`):** Validates `.json`, `.yaml`, `.yml` extensions, rejects empty files and oversized uploads (`> 2 MiB`), and preserves existing editor contents on failure.
- **`exportReport.ts` (`downloadBlob`, `exportAsJson`, `formatClassificationLabel`, `exportAsMarkdown`, `escapeHtml`, `exportAsHtml`):** Generates consistent `.json`, `.md`, and `.html` audit reports from the exact original analysis without mutation.
- **`whatIfUtils.ts` (`gateLabel`, `gateOutcomeDescription`, `sanitizeChangeSelection`, `toggleChangeSelection`, `collectUniqueImpacts`, `formatImpactStatusLabel`, `formatConsumerSummaryText`, `buildWhatIfComparison`, `countAffectedByChange`):** Manages rollback checkbox state cleanly (deduplicates/drops invalid IDs) and builds side-by-side comparison summaries strictly from backend `WhatIfSpecsReport` responses.
- **`registryUtils.ts` (`subscriptionsToDrafts`, `draftsToSubscriptions`, `validateConsumerDraft`, `getDownstreamDependents`):** Converts subscription arrays to editable form rows without losing secondary endpoints, validates duplicate IDs / missing endpoints / self-dependencies, and previews downstream links.

### UI Components (`frontend/src/components/` + `App.tsx`)
- **`App.tsx` (`gateBannerStyle`, `classifyAnalysisError`, `formatBytes`):** Top-level application state, tab navigation (`Release Analyzer`, `What-If Simulator`, `Consumer Registry`, `History & Audit`), editor & file upload handlers, export triggers, categorized backend/JSON/YAML error banners, and responsive layout shell.
- **`BlastGraph.tsx` (`statusMeta`, `consumerIcon`, `renderConsumerCardName`, `wrapLabel`, `BlastGraph`):** Renders the responsive SVG Consumer Blast-Radius Topology with balanced node text wrapping and status badges (`Confirmed Direct Impact`, `Potential Downstream Impact`, `No Confirmed Impact`), plus detailed consumer cards.
- **`RiskGauge.tsx` (`getRiskTheme`, `RiskGauge`):** SVG semicircular gauge displaying the deterministic `0–100` score, marked `0` / `1–69` / `70–100` threshold arcs, and weight breakdown explanation.
- **`EvidenceStream.tsx` (`formatExplanationSource`, `EvidenceStream`):** Displays deterministic audit statements (`evidence_id` tags), OpenAI vs. template ordering badge, and clearly separated mitigation recommendations.
- **`WhatIfPanel.tsx` (`defaultSelection`, `classificationBadgeClass`, `gatePillClass`, `WhatIfPanel`):** Interactive change rollback selector, **Simulate Scenario** runner (`AbortController` cancellation for rapid toggles), side-by-side gauges, comparison table, and Reverted/Remaining breakdown.
- **`RegistryPanel.tsx`:** Consumer Registry CRUD workspace supporting multi-endpoint subscription rows, dependency checkboxes, validation alerts, and two-step inline confirmation for Delete and Reset.
- **`HistoryAuditPanel.tsx`:** Historical snapshot browser, immutable snapshot detail inspector, live `38/38` check badge, and two-step Delete / Clear confirmations.
- **`ProjectChatbot.tsx` (`formatFallbackAttribution`, `CuteMascotIcon`, `FormattedText`, `ProjectChatbot`):** Floating cute mascot launcher, chat drawer with 1.2s–2.3s thinking animation dots, markdown bullet/code formatting, context-aware quick chips, deterministic fallback attribution badge, and tab-navigation buttons.
- **`ScoringGuideModal.tsx`:** Reference dialog detailing diffing rules, BFS propagation, deterministic scoring math, release gates, and AI evidence-ordering scope.
- **`ThemeBulb.tsx`:** SVG hanging filament lightbulb button that triggers smooth spring bounce animation when switching Dark/Bright mode.
- **`CursorTracker.tsx`:** Lightweight pointer-tracking ambient glow and outer ring animation (respecting touch devices and reduced-motion preferences).
