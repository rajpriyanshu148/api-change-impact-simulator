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

function loadHistoryAuditPanel() {
  const typesMod = { exports: {} };
  new vm.Script(transpileTs("src/types.ts")).runInContext(
    vm.createContext({ module: typesMod, exports: typesMod.exports })
  );
  const whatIfUtilsMod = { exports: {} };
  new vm.Script(transpileTs("src/whatIfUtils.ts")).runInContext(
    vm.createContext({ module: whatIfUtilsMod, exports: whatIfUtilsMod.exports })
  );

  const iconStub = () => React.createElement("span", null);
  const motionProps = new Set([
    "layout",
    "initial",
    "animate",
    "exit",
    "transition",
    "whileHover",
    "whileTap",
  ]);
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
      return { api: { evaluation: async () => null } };
    }
    if (id === "../types") return typesMod.exports;
    if (id === "../whatIfUtils") return whatIfUtilsMod.exports;
    throw new Error(`Unexpected require in test: ${id}`);
  };

  const panelMod = { exports: {} };
  const ctx = vm.createContext({
    module: panelMod,
    exports: panelMod.exports,
    require: localRequire,
  });
  new vm.Script(transpileTs("src/components/HistoryAuditPanel.tsx")).runInContext(ctx);
  return panelMod.exports.HistoryAuditPanel;
}

function sampleHistoryEntry() {
  return {
    id: "abc123def0",
    created_at: "2026-12-17T02:15:00Z",
    api_title: "Users & Profile API",
    baseline_version: "1.0.0",
    proposed_version: "1.1.0",
    release_score: 65,
    gate: "REVIEW_REQUIRED",
    total_changes: 2,
    baseline_spec: "{}",
    proposed_spec: "{}",
    snapshot: {
      gate: "REVIEW_REQUIRED",
      consumers: [],
      metadata: {
        api_title: "Users & Profile API",
        baseline_version: "1.0.0",
        proposed_version: "1.1.0",
        endpoints_scanned: 1,
        total_changes: 2,
        reverted_count: 0,
        counts: { breaking: 0, potentially_breaking: 1, non_breaking: 1 },
      },
      report: {
        input: { changes: [] },
        risk: { release_score: 65, changes: [] },
        explanations: [],
      },
    },
  };
}

test("HistoryAuditPanel renders loading, empty, error, and populated snapshot states", () => {
  const HistoryAuditPanel = loadHistoryAuditPanel();

  const loadingHtml = renderToStaticMarkup(
    React.createElement(HistoryAuditPanel, {
      history: [],
      loading: true,
      onHistoryChange: () => {},
      onLoadHistoryEntry: () => {},
    })
  );
  assert.ok(loadingHtml.includes("Loading persisted analysis history..."));

  const emptyHtml = renderToStaticMarkup(
    React.createElement(HistoryAuditPanel, {
      history: [],
      loading: false,
      onHistoryChange: () => {},
      onLoadHistoryEntry: () => {},
    })
  );
  assert.ok(emptyHtml.includes("No saved runs yet"));

  const errorHtml = renderToStaticMarkup(
    React.createElement(HistoryAuditPanel, {
      history: [],
      loading: false,
      error: "Stored history file 'history.json' is malformed JSON.",
      onRefreshHistory: () => {},
      onHistoryChange: () => {},
      onLoadHistoryEntry: () => {},
    })
  );
  assert.ok(errorHtml.includes("malformed JSON"));
  assert.ok(errorHtml.includes("Retry"));

  const populatedHtml = renderToStaticMarkup(
    React.createElement(HistoryAuditPanel, {
      history: [sampleHistoryEntry()],
      loading: false,
      onHistoryChange: () => {},
      onLoadHistoryEntry: () => {},
    })
  );
  for (const snippet of [
    "Release Analysis History (1)",
    "Users &amp; Profile API",
    "65/100 · Review Required",
    "Immutable Snapshot",
    "Inspect Snapshot",
    "Open in Analyzer",
    "Clear History",
  ]) {
    assert.ok(populatedHtml.includes(snippet), `HistoryAuditPanel missing: ${snippet}`);
  }
});
