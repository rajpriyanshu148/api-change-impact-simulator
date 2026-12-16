import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function transpileTs(relPath) {
  const source = readFileSync(path.join(frontendDir, relPath), "utf8");
  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
}

function loadWhatIfUtils() {
  const mod = { exports: {} };
  const ctx = vm.createContext({ module: mod, exports: mod.exports });
  new vm.Script(transpileTs("src/whatIfUtils.ts")).runInContext(ctx);
  return mod.exports;
}

function loadWhatIfPanel() {
  const utils = loadWhatIfUtils();
  const typesMod = { exports: {} };
  new vm.Script(transpileTs("src/types.ts")).runInContext(
    vm.createContext({ module: typesMod, exports: typesMod.exports })
  );

  const iconStub = () => React.createElement("span", null);
  const motionProps = new Set(["layout", "initial", "animate", "exit", "transition", "whileHover", "whileTap"]);
  const motionProxy = new Proxy(
    {},
    {
      get: (_target, prop) => (props) => {
        const cleanProps = {};
        for (const [k, v] of Object.entries(props)) {
          if (!motionProps.has(k)) cleanProps[k] = v;
        }
        return React.createElement(String(prop), cleanProps, props.children);
      },
    }
  );

  const localRequire = (id) => {
    if (id === "react") return React;
    if (id === "react/jsx-runtime") return require("react/jsx-runtime");
    if (id === "motion/react") return { motion: motionProxy };
    if (id === "lucide-react") {
      return new Proxy({}, { get: () => iconStub });
    }
    if (id === "../api") {
      return { api: { whatIfSpecs: async () => null } };
    }
    if (id === "../types") return typesMod.exports;
    if (id === "../whatIfUtils") return utils;
    if (id === "./RiskGauge") {
      return {
        RiskGauge: ({ title, score }) =>
          React.createElement("div", { "data-testid": "risk-gauge" }, `${title}:${score}`),
      };
    }
    throw new Error(`Unexpected require in test: ${id}`);
  };

  const panelMod = { exports: {} };
  const ctx = vm.createContext({
    module: panelMod,
    exports: panelMod.exports,
    require: localRequire,
  });
  new vm.Script(transpileTs("src/components/WhatIfPanel.tsx")).runInContext(ctx);
  return { WhatIfPanel: panelMod.exports.WhatIfPanel, utils };
}

function usersBaselineFixture() {
  const emailChange = {
    change_id: "get-users-id-resp-rem-email",
    endpoint: "GET /users/{id}",
    kind: "response_property_removed",
    field: "email",
    rule_id: "RESP-PROP-REMOVE-001",
    classification: "potentially_breaking",
    impacts: [
      { consumer_id: "mobile", consumer_name: "Mobile App (iOS / Android)", status: "confirmed_direct" },
      { consumer_id: "reporting", consumer_name: "Analytics & Reporting Warehouse", status: "potential_downstream" },
      { consumer_id: "billing-sync", consumer_name: "Billing Reconciliation Worker", status: "potential_downstream" },
    ],
  };
  const avatarChange = {
    change_id: "get-users-id-resp-add-avatar_url",
    endpoint: "GET /users/{id}",
    kind: "response_property_added",
    field: "avatar_url",
    rule_id: "RESP-PROP-ADD-001",
    classification: "non_breaking",
    impacts: [
      { consumer_id: "mobile", consumer_name: "Mobile App (iOS / Android)", status: "no_confirmed_impact" },
    ],
  };
  const emailScore = {
    change_id: emailChange.change_id,
    classification: "potentially_breaking",
    score: 65,
    uncapped_score: 65,
    base_points: 30,
    direct_points: 25,
    downstream_points: 10,
    confirmed_direct_ids: ["mobile"],
    potential_direct_ids: [],
    additional_downstream_ids: ["billing-sync", "reporting"],
  };
  const avatarScore = {
    change_id: avatarChange.change_id,
    classification: "non_breaking",
    score: 0,
    uncapped_score: 0,
    base_points: 0,
    direct_points: 0,
    downstream_points: 0,
    confirmed_direct_ids: [],
    potential_direct_ids: [],
    additional_downstream_ids: [],
  };
  const analysis = {
    gate: "REVIEW_REQUIRED",
    consumers: [],
    metadata: {
      api_title: "Users & Profile API",
      baseline_version: "1.0.0",
      proposed_version: "1.1.0",
      endpoints_scanned: 1,
      total_changes: 2,
      counts: { breaking: 0, potentially_breaking: 1, non_breaking: 1 },
      analyzed_at: "2026-12-17T02:00:00Z",
      duration_ms: 1.4,
    },
    report: {
      input: { changes: [emailChange, avatarChange] },
      risk: {
        model_version: "prototype-v1",
        scope: "contract-only",
        weights: {
          non_breaking: 0,
          potentially_breaking: 30,
          breaking: 60,
          confirmed_direct_each: 25,
          confirmed_direct_cap: 40,
          potential_downstream_each: 5,
          potential_downstream_cap: 15,
        },
        release_score: 65,
        changes: [emailScore, avatarScore],
      },
      explanations: [],
    },
  };
  return { emailChange, avatarChange, emailScore, avatarScore, analysis };
}

test("change selection sanitizes duplicates and rejects invalid IDs", () => {
  const utils = loadWhatIfUtils();
  const { emailChange, avatarChange } = usersBaselineFixture();
  const valid = [emailChange, avatarChange];

  const sanitized = utils.sanitizeChangeSelection(
    [emailChange.change_id, "unknown-id", emailChange.change_id, ""],
    valid
  );
  assert.deepEqual(Array.from(sanitized), [emailChange.change_id]);

  // Ignoring unknown toggle target leaves valid selection untouched
  const afterBadToggle = utils.toggleChangeSelection(sanitized, "bogus-id", valid);
  assert.deepEqual(Array.from(afterBadToggle), [emailChange.change_id]);

  const added = utils.toggleChangeSelection(sanitized, avatarChange.change_id, valid);
  assert.deepEqual(Array.from(added), [emailChange.change_id, avatarChange.change_id]);

  const removed = utils.toggleChangeSelection(added, emailChange.change_id, valid);
  assert.deepEqual(Array.from(removed), [avatarChange.change_id]);
});

test("comparison helper accurately reflects backend rollback of email vs avatar_url", () => {
  const utils = loadWhatIfUtils();
  const { emailChange, avatarChange, emailScore, avatarScore, analysis } = usersBaselineFixture();
  const changes = [emailChange, avatarChange];

  // Revert email -> only avatar_url stays -> score 0 Safe to Ship, all 3 consumers removed
  const simRevertEmail = {
    baseline: analysis.report,
    scenario: {
      input: { changes: [avatarChange] },
      risk: { ...analysis.report.risk, release_score: 0, changes: [avatarScore] },
      explanations: [],
    },
    baseline_gate: "REVIEW_REQUIRED",
    scenario_gate: "SAFE_TO_SHIP",
    score_delta: -65,
    metadata: {},
  };
  const cmpEmail = utils.buildWhatIfComparison(changes, simRevertEmail, analysis, [emailChange.change_id]);
  assert.equal(cmpEmail.originalScore, 65);
  assert.equal(cmpEmail.simulatedScore, 0);
  assert.equal(cmpEmail.originalGate, "REVIEW_REQUIRED");
  assert.equal(cmpEmail.simulatedGate, "SAFE_TO_SHIP");
  assert.equal(cmpEmail.originalChangeCount, 2);
  assert.equal(cmpEmail.simulatedChangeCount, 1);
  assert.deepEqual(Array.from(cmpEmail.revertedChanges.map((c) => c.field)), ["email"]);
  assert.deepEqual(Array.from(cmpEmail.remainingChanges.map((c) => c.field)), ["avatar_url"]);
  assert.equal(cmpEmail.removedConsumers.length, 3);
  assert.equal(cmpEmail.remainingConsumers.length, 0);

  // Revert avatar_url -> email stays -> score remains 65 Review Required, 3 consumers remain
  const simRevertAvatar = {
    baseline: analysis.report,
    scenario: {
      input: { changes: [emailChange] },
      risk: { ...analysis.report.risk, release_score: 65, changes: [emailScore] },
      explanations: [],
    },
    baseline_gate: "REVIEW_REQUIRED",
    scenario_gate: "REVIEW_REQUIRED",
    score_delta: 0,
    metadata: {},
  };
  const cmpAvatar = utils.buildWhatIfComparison(changes, simRevertAvatar, analysis, [avatarChange.change_id]);
  assert.equal(cmpAvatar.simulatedScore, 65);
  assert.equal(cmpAvatar.simulatedGate, "REVIEW_REQUIRED");
  assert.equal(cmpAvatar.removedConsumers.length, 0);
  assert.equal(cmpAvatar.remainingConsumers.length, 3);
});

test("WhatIfPanel renders empty state, comparison table, and standardised labels", () => {
  const { WhatIfPanel } = loadWhatIfPanel();
  const { analysis } = usersBaselineFixture();

  const emptyHtml = renderToStaticMarkup(
    React.createElement(WhatIfPanel, {
      baselineSpec: "",
      proposedSpec: "",
      currentAnalysis: null,
    })
  );
  assert.ok(emptyHtml.includes("No Release Analysis Loaded"));

  const populatedHtml = renderToStaticMarkup(
    React.createElement(WhatIfPanel, {
      baselineSpec: "{\"openapi\":\"3.1.0\"}",
      proposedSpec: "{\"openapi\":\"3.1.0\"}",
      currentAnalysis: analysis,
      hasPendingSpecEdits: true,
      onReanalyzeSpecs: () => {},
    })
  );
  for (const snippet of [
    "Original vs. Simulated Release Comparison",
    "Detected changes",
    "Release score",
    "Release decision",
    "Consumer impacts",
    "Review Required",
    "Potentially breaking",
    "Non-breaking",
    "Changes: Reverted vs. Remaining",
    "Consumer Impacts: Removed vs. Remaining",
    "Re-analyze Edited Specs",
  ]) {
    assert.ok(populatedHtml.includes(snippet), `Rendered WhatIfPanel missing: ${snippet}`);
  }
});
