import { motion } from "motion/react";
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  GitBranch,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { api } from "../api";
import {
  draftsToSubscriptions,
  getDownstreamDependents,
  subscriptionsToDrafts,
  validateConsumerDraft,
  type SubscriptionDraft,
} from "../registryUtils";
import type { RegisteredConsumer } from "../types";

interface RegistryPanelProps {
  consumers: RegisteredConsumer[];
  onConsumersChange: (updated: RegisteredConsumer[]) => void;
}

const DEFAULT_SUBSCRIPTION_DRAFT: SubscriptionDraft[] = [
  { endpoint: "GET /users/{id}", required_fields_text: "id, name, email" },
];

export function RegistryPanel({
  consumers,
  onConsumersChange,
}: RegistryPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [consumerId, setConsumerId] = useState("");
  const [consumerName, setConsumerName] = useState("");
  const [tier, setTier] = useState<"critical" | "standard" | "internal">("standard");
  const [owner, setOwner] = useState("Platform Team");
  const [subscriptionDrafts, setSubscriptionDrafts] = useState<SubscriptionDraft[]>(
    DEFAULT_SUBSCRIPTION_DRAFT
  );
  const [dependsOn, setDependsOn] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const resetForm = () => {
    setEditingId(null);
    setConsumerId("");
    setConsumerName("");
    setTier("standard");
    setOwner("Platform Team");
    setSubscriptionDrafts(DEFAULT_SUBSCRIPTION_DRAFT);
    setDependsOn([]);
  };

  const loadIntoForm = (c: RegisteredConsumer) => {
    setEditingId(c.consumer_id);
    setConsumerId(c.consumer_id);
    setConsumerName(c.consumer_name);
    setTier(c.tier);
    setOwner(c.owner);
    setSubscriptionDrafts(subscriptionsToDrafts(c.subscriptions));
    setDependsOn([...c.depends_on]);
    setError(null);
    setNotice(
      `Editing "${c.consumer_name}" (${c.consumer_id}). All ${c.subscriptions.length} existing endpoint subscription(s) loaded.`
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const { payload, error: validationError } = validateConsumerDraft(
      {
        consumerId,
        consumerName,
        tier,
        owner,
        subscriptions: subscriptionDrafts,
        dependsOn,
      },
      consumers,
      editingId
    );

    if (validationError || !payload) {
      setError(validationError ?? "Invalid consumer details.");
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated =
        editingId !== null
          ? await api.updateConsumer(editingId, payload)
          : await api.upsertConsumer(payload);
      onConsumersChange(updated);
      setNotice(
        editingId !== null
          ? `Updated consumer "${payload.consumer_name}" (${payload.consumer_id}) in registry.`
          : `Registered new consumer "${payload.consumer_name}" (${payload.consumer_id}).`
      );
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save consumer.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    setError(null);
    setMutatingId(id);
    try {
      const updated = await api.deleteConsumer(id);
      onConsumersChange(updated);
      setConfirmDeleteId(null);
      setDependsOn((prev) => prev.filter((d) => d !== id));
      if (editingId === id) {
        resetForm();
      }
      setNotice(
        `Removed consumer "${name}" (${id}) and cleaned any dependent references.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete consumer.");
    } finally {
      setMutatingId(null);
    }
  };

  const handleReset = async () => {
    setError(null);
    setResetting(true);
    try {
      const updated = await api.resetConsumers();
      onConsumersChange(updated);
      setConfirmReset(false);
      setConfirmDeleteId(null);
      resetForm();
      setNotice(`Restored the default ${updated.length}-service consumer registry.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset registry.");
    } finally {
      setResetting(false);
    }
  };

  const toggleDep = (id: string) => {
    setDependsOn((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const updateSubscriptionRow = (
    idx: number,
    patch: Partial<SubscriptionDraft>
  ) => {
    setSubscriptionDrafts((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row))
    );
  };

  const addSubscriptionRow = () => {
    setSubscriptionDrafts((prev) => [
      ...prev,
      { endpoint: "", required_fields_text: "" },
    ]);
  };

  const removeSubscriptionRow = (idx: number) => {
    setSubscriptionDrafts((prev) =>
      prev.length <= 1
        ? [{ endpoint: "", required_fields_text: "" }]
        : prev.filter((_, i) => i !== idx)
    );
  };

  const parsedSubCount = draftsToSubscriptions(subscriptionDrafts).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="glass-panel rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.18em] text-cyan-600 dark:text-cyan-400">
            <Users className="w-3.5 h-3.5" />
            Service &amp; Client Dependency Registry
          </div>
          <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white mt-1">
            Registered API Consumers ({consumers.length})
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 max-w-2xl">
            Manage registered consumers persisted in local JSON (<code className="text-xs font-mono">data/consumers.json</code>). Assign direct endpoint subscriptions and upstream dependencies for deterministic BFS downstream tracing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {confirmReset ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-2">
              <span className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                Restore default registry? Unsaved custom consumers will be removed.
              </span>
              <button
                type="button"
                onClick={handleReset}
                disabled={resetting}
                className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {resetting ? "Restoring..." : "Confirm Reset"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                disabled={resetting}
                className="px-2.5 py-1 rounded-lg surface-elevated text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="px-4 py-2.5 rounded-xl surface-elevated text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-2 cursor-pointer hover:border-cyan-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Default Registry
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-4 py-2.5 text-xs font-mono text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Consumer List */}
        <div className="lg:col-span-7 space-y-3">
          {consumers.length === 0 ? (
            <div className="glass-panel rounded-2xl p-8 text-center space-y-3 text-sm text-slate-600 dark:text-slate-400">
              <p>
                No consumers registered. Add a consumer using the form or restore defaults.
              </p>
            </div>
          ) : (
            consumers.map((c) => {
              const isDirect = c.subscriptions.length > 0;
              const downstreamChildren = getDownstreamDependents(c.consumer_id, consumers);
              const isEditingThis = editingId === c.consumer_id;

              return (
                <motion.div
                  key={c.consumer_id}
                  layout
                  className={`glass-panel rounded-2xl p-4 space-y-3 transition-colors ${
                    isEditingThis ? "ring-2 ring-cyan-500/50" : ""
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white break-words">
                          {c.consumer_name}
                        </span>
                        <span
                          className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
                            c.tier === "critical"
                              ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30"
                              : c.tier === "standard"
                              ? "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30"
                              : "surface-elevated text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {c.tier}
                        </span>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                            isDirect
                              ? "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30"
                              : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
                          }`}
                        >
                          {isDirect ? "Direct Subscriber" : "Downstream Service"}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 break-all">
                        ID: {c.consumer_id} · Owner: {c.owner}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => loadIntoForm(c)}
                        className="px-2.5 py-1.5 rounded-lg surface-elevated text-xs font-mono text-cyan-700 dark:text-cyan-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                      >
                        Edit
                      </button>
                      {confirmDeleteId === c.consumer_id ? (
                        <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-rose-500/10 border border-rose-500/35 px-2 py-1">
                          <span className="text-[11px] font-mono text-rose-700 dark:text-rose-300">
                            Delete {c.consumer_name} ({c.consumer_id})?
                          </span>
                          <button
                            type="button"
                            disabled={mutatingId === c.consumer_id}
                            onClick={() => handleDelete(c.consumer_id, c.consumer_name)}
                            className="px-2 py-1 rounded bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                          >
                            {mutatingId === c.consumer_id ? "Deleting..." : "Confirm"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded surface-elevated text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(c.consumer_id)}
                          className="p-1.5 rounded-lg surface-elevated text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                          aria-label={`Delete ${c.consumer_name} (${c.consumer_id})`}
                          title={`Delete ${c.consumer_name} (${c.consumer_id})`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {c.subscriptions.length > 0 ? (
                    <div className="space-y-1.5">
                      {c.subscriptions.map((sub, i) => (
                        <div
                          key={`${sub.endpoint}-${i}`}
                          className="rounded-lg surface-code px-3 py-2 text-xs font-mono flex flex-wrap items-center justify-between gap-2"
                        >
                          <span className="font-semibold text-slate-800 dark:text-slate-200 break-all">
                            {sub.endpoint}
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {sub.required_fields.length > 0 ? (
                              sub.required_fields.map((f) => (
                                <span
                                  key={f}
                                  className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                                >
                                  {f}
                                </span>
                              ))
                            ) : (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                endpoint-level subscription
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-lg surface-code px-3 py-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      No direct API subscriptions (evaluated via upstream dependencies).
                    </div>
                  )}

                  {(c.depends_on.length > 0 || downstreamChildren.length > 0) && (
                    <div className="flex flex-col gap-1 text-xs font-mono">
                      {c.depends_on.length > 0 && (
                        <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Depends on upstream: <strong>{c.depends_on.join(", ")}</strong>
                          </span>
                        </div>
                      )}
                      {downstreamChildren.length > 0 && (
                        <div className="flex items-center gap-2 text-cyan-700 dark:text-cyan-300">
                          <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Downstream dependents:{" "}
                            <strong>
                              {downstreamChildren.map((d) => d.consumer_id).join(", ")}
                            </strong>
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              );
            })
          )}
        </div>

        {/* Add / Edit Consumer Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-5 glass-panel rounded-2xl p-5 sm:p-6 space-y-4 h-fit"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {editingId ? (
                <GitBranch className="w-4 h-4 text-amber-500" />
              ) : (
                <Plus className="w-4 h-4 text-cyan-500" />
              )}
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                {editingId
                  ? `Edit Consumer (${editingId})`
                  : "Register New Consumer"}
              </h3>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setError(null);
                  setNotice("Cancelled editing and cleared form.");
                }}
                className="px-2.5 py-1 rounded-lg surface-elevated text-xs font-mono text-slate-600 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="reg-consumer-id"
                className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
              >
                CONSUMER ID * {editingId ? "(LOCKED)" : ""}
              </label>
              <input
                id="reg-consumer-id"
                value={consumerId}
                onChange={(e) => setConsumerId(e.target.value)}
                disabled={editingId !== null}
                placeholder="e.g. billing-api"
                required
                className="w-full px-3 py-2 rounded-xl surface-code text-xs font-mono text-slate-900 dark:text-white disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
              />
            </div>
            <div>
              <label
                htmlFor="reg-tier"
                className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
              >
                TIER
              </label>
              <select
                id="reg-tier"
                value={tier}
                onChange={(e) =>
                  setTier(e.target.value as "critical" | "standard" | "internal")
                }
                className="w-full px-3 py-2 rounded-xl surface-code text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
              >
                <option value="critical">critical</option>
                <option value="standard">standard</option>
                <option value="internal">internal</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-display-name"
              className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
            >
              DISPLAY NAME *
            </label>
            <input
              id="reg-display-name"
              value={consumerName}
              onChange={(e) => setConsumerName(e.target.value)}
              placeholder="e.g. Billing Invoice Worker"
              required
              className="w-full px-3 py-2 rounded-xl surface-code text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
            />
          </div>

          <div>
            <label
              htmlFor="reg-owner"
              className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
            >
              OWNING TEAM / DESCRIPTION
            </label>
            <input
              id="reg-owner"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="e.g. FinOps Platform Team"
              className="w-full px-3 py-2 rounded-xl surface-code text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
            />
          </div>

          {/* Direct Subscriptions (preserves all endpoints cleanly) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                DIRECT ENDPOINT SUBSCRIPTIONS ({parsedSubCount})
              </span>
              <button
                type="button"
                onClick={addSubscriptionRow}
                className="px-2 py-1 rounded-lg surface-elevated text-[11px] font-mono text-cyan-700 dark:text-cyan-300 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Add Endpoint
              </button>
            </div>
            <div className="space-y-2">
              {subscriptionDrafts.map((row, idx) => (
                <div
                  key={idx}
                  className="rounded-xl surface-elevated p-2.5 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      aria-label={`Subscribed endpoint ${idx + 1}`}
                      value={row.endpoint}
                      onChange={(e) =>
                        updateSubscriptionRow(idx, { endpoint: e.target.value })
                      }
                      placeholder="GET /users/{id} (blank = downstream-only)"
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg surface-code text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                    />
                    <button
                      type="button"
                      onClick={() => removeSubscriptionRow(idx)}
                      aria-label={`Remove endpoint ${idx + 1}`}
                      className="p-1.5 rounded-lg surface-code text-slate-500 hover:text-rose-500 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <input
                    aria-label={`Required fields ${idx + 1}`}
                    value={row.required_fields_text}
                    onChange={(e) =>
                      updateSubscriptionRow(idx, {
                        required_fields_text: e.target.value,
                      })
                    }
                    placeholder="Required fields (comma-separated, e.g. id, email)"
                    className="w-full px-2.5 py-1.5 rounded-lg surface-code text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1.5">
              UPSTREAM DEPENDENCIES (THIS SERVICE DEPENDS ON)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {consumers
                .filter((c) => c.consumer_id !== (editingId ?? consumerId.trim()))
                .map((c) => {
                  const active = dependsOn.includes(c.consumer_id);
                  return (
                    <button
                      type="button"
                      key={c.consumer_id}
                      onClick={() => toggleDep(c.consumer_id)}
                      aria-pressed={active}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        active
                          ? "bg-amber-500/20 border-amber-500/50 text-amber-700 dark:text-amber-300"
                          : "surface-elevated text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {c.consumer_id}
                    </button>
                  );
                })}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs font-mono text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            <Save className="w-4 h-4" />
            {saving
              ? "Saving Consumer..."
              : editingId
              ? "Update Consumer in Registry"
              : "Register Consumer"}
          </button>
        </form>
      </div>
    </div>
  );
}
