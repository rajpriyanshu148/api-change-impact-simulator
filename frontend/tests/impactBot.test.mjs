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

function loadProjectChatbot() {
  const iconStub = () => React.createElement("span", null);
  const motionProps = new Set([
    "layout",
    "initial",
    "animate",
    "exit",
    "transition",
    "whileHover",
    "whileTap",
    "style",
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
    if (id === "motion/react") return { motion: motionProxy, AnimatePresence: ({ children }) => React.createElement(React.Fragment, null, children) };
    if (id === "lucide-react") {
      return new Proxy({}, { get: () => iconStub });
    }
    if (id === "../api") {
      return { api: { askAssistant: async () => null } };
    }
    throw new Error(`Unexpected require in test: ${id}`);
  };

  const botMod = { exports: {} };
  const ctx = vm.createContext({
    module: botMod,
    exports: botMod.exports,
    require: localRequire,
  });
  new vm.Script(transpileTs("src/components/ProjectChatbot.tsx")).runInContext(ctx);
  return botMod.exports.ProjectChatbot;
}

test("ProjectChatbot renders floating launcher and does not expose credentials", () => {
  const source = readFileSync(path.join(frontendDir, "src", "components", "ProjectChatbot.tsx"), "utf8");
  assert.ok(!source.includes("OPENAI_API_KEY"));
  assert.ok(!/sk-[a-zA-Z0-9]{16,}/.test(source));

  const ProjectChatbot = loadProjectChatbot();
  const closedHtml = renderToStaticMarkup(
    React.createElement(ProjectChatbot, {
      activeTab: "analyzer",
      analysis: null,
      consumersCount: 5,
      aiConfigured: false,
      onNavigateTab: () => {},
    })
  );
  assert.ok(closedHtml.includes("Need help? Ask ImpactBot"));
  assert.ok(closedHtml.includes("Open ImpactBot assistant"));

  // Check all fallback attribution labels exist cleanly in source
  for (const label of [
    "Deterministic Fallback Active (AI not configured)",
    "Deterministic Fallback Active (AI credentials rejected)",
    "Deterministic Fallback Active (AI request timed out)",
    "Deterministic Fallback Active (OpenAI credits exhausted)",
    "Deterministic Fallback Active (AI rate limit reached)",
    "Deterministic Fallback Active (AI service unavailable)",
    "Deterministic Fallback Active (malformed AI response)",
    "Answered via OpenAI (grounded in backend context)",
  ]) {
    assert.ok(source.includes(label), `ProjectChatbot missing attribution label: ${label}`);
  }
});
