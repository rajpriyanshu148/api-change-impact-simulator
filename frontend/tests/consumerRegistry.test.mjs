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

function loadRegistryUtils() {
  const mod = { exports: {} };
  const ctx = vm.createContext({ module: mod, exports: mod.exports });
  new vm.Script(transpileTs("src/registryUtils.ts")).runInContext(ctx);
  return mod.exports;
}

function loadRegistryPanel() {
  const utils = loadRegistryUtils();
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
      return { api: {} };
    }
    if (id === "../registryUtils") return utils;
    throw new Error(`Unexpected require in test: ${id}`);
  };

  const panelMod = { exports: {} };
  const ctx = vm.createContext({
    module: panelMod,
    exports: panelMod.exports,
    require: localRequire,
  });
  new vm.Script(transpileTs("src/components/RegistryPanel.tsx")).runInContext(ctx);
  return { RegistryPanel: panelMod.exports.RegistryPanel, utils };
}

function sampleConsumers() {
  return [
    {
      consumer_id: "mobile",
      consumer_name: "Mobile App (iOS / Android)",
      tier: "critical",
      owner: "Mobile Core",
      subscriptions: [
        { endpoint: "GET /users/{id}", required_fields: ["id", "name", "email"] },
        { endpoint: "POST /checkout", required_fields: ["payment_intent_id", "amount", "status"] },
        { endpoint: "DELETE /orders/{id}", required_fields: ["cancelled"] },
      ],
      depends_on: [],
    },
    {
      consumer_id: "reporting",
      consumer_name: "Analytics & Reporting Warehouse",
      tier: "standard",
      owner: "Data Engineering",
      subscriptions: [],
      depends_on: ["mobile"],
    },
  ];
}

test("registry validation enforces required fields, prevents duplicates, and blocks bad deps", () => {
  const utils = loadRegistryUtils();
  const existing = sampleConsumers();

  // Missing required name
  const missing = utils.validateConsumerDraft(
    {
      consumerId: "billing",
      consumerName: "   ",
      tier: "standard",
      owner: "FinOps",
      subscriptions: [],
      dependsOn: [],
    },
    existing,
    null
  );
  assert.ok(missing.error?.includes("required"));

  // Duplicate ID on Add mode rejected
  const dup = utils.validateConsumerDraft(
    {
      consumerId: "mobile",
      consumerName: "Another Mobile",
      tier: "standard",
      owner: "Team",
      subscriptions: [],
      dependsOn: [],
    },
    existing,
    null
  );
  assert.ok(dup.error?.includes("already registered"));

  // Self-dependency rejected
  const selfDep = utils.validateConsumerDraft(
    {
      consumerId: "audit-worker",
      consumerName: "Audit Worker",
      tier: "internal",
      owner: "SecOps",
      subscriptions: [],
      dependsOn: ["audit-worker"],
    },
    existing,
    null
  );
  assert.ok(selfDep.error?.includes("cannot depend on itself"));

  // Unknown upstream dependency rejected
  const badDep = utils.validateConsumerDraft(
    {
      consumerId: "audit-worker",
      consumerName: "Audit Worker",
      tier: "internal",
      owner: "SecOps",
      subscriptions: [],
      dependsOn: ["ghost-service"],
    },
    existing,
    null
  );
  assert.ok(badDep.error?.includes("Unknown upstream dependency"));
});

test("editing a multi-subscription consumer preserves all existing endpoint subscriptions", () => {
  const utils = loadRegistryUtils();
  const existing = sampleConsumers();
  const mobile = existing[0];

  const loadedDrafts = utils.subscriptionsToDrafts(mobile.subscriptions);
  assert.equal(loadedDrafts.length, 3);

  const validated = utils.validateConsumerDraft(
    {
      consumerId: mobile.consumer_id,
      consumerName: "Mobile App v2",
      tier: "critical",
      owner: "Mobile Platform",
      subscriptions: loadedDrafts,
      dependsOn: [],
    },
    existing,
    mobile.consumer_id
  );
  assert.equal(validated.error, null);
  assert.equal(validated.payload.subscriptions.length, 3);
  assert.deepEqual(
    Array.from(validated.payload.subscriptions.map((s) => s.endpoint)),
    ["GET /users/{id}", "POST /checkout", "DELETE /orders/{id}"]
  );
  assert.deepEqual(
    Array.from(utils.getDownstreamDependents("mobile", existing).map((c) => c.consumer_id)),
    ["reporting"]
  );
});

test("RegistryPanel renders empty state, direct vs downstream relationships, and reset controls", () => {
  const { RegistryPanel } = loadRegistryPanel();
  const emptyHtml = renderToStaticMarkup(
    React.createElement(RegistryPanel, {
      consumers: [],
      onConsumersChange: () => {},
    })
  );
  assert.ok(emptyHtml.includes("No consumers registered"));

  const populatedHtml = renderToStaticMarkup(
    React.createElement(RegistryPanel, {
      consumers: sampleConsumers(),
      onConsumersChange: () => {},
    })
  );
  for (const snippet of [
    "Registered API Consumers (2)",
    "Mobile App (iOS / Android)",
    "Direct Subscriber",
    "Downstream Service",
    "Depends on upstream:",
    "Downstream dependents:",
    "Restore Default Registry",
    "Register New Consumer",
  ]) {
    assert.ok(populatedHtml.includes(snippet), `Rendered RegistryPanel missing: ${snippet}`);
  }
});
