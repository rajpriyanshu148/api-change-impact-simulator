import type {
  AssistantResponse,
  EvaluationResult,
  HealthStatus,
  HistoryEntry,
  RegisteredConsumer,
  SpecAnalysisReport,
  SpecPreset,
  WhatIfSpecsReport,
} from "./types";

const BASE = "/api";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) message = String(body.detail);
    } catch {
      const text = await res.text();
      if (text) message = text;
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<HealthStatus>("/health"),
  presets: () => request<SpecPreset[]>("/presets"),
  analyzeSpecs: (
    baselineSpec: string,
    proposedSpec: string,
    explainWithAi = false,
    saveToHistory = true
  ) =>
    request<SpecAnalysisReport>("/analyze-specs", {
      method: "POST",
      body: JSON.stringify({
        baseline_spec: baselineSpec,
        proposed_spec: proposedSpec,
        explain_with_ai: explainWithAi,
        save_to_history: saveToHistory,
      }),
    }),
  whatIfSpecs: (
    baselineSpec: string,
    proposedSpec: string,
    revertedChangeIds: string[],
    explainWithAi = false,
    signal?: AbortSignal
  ) =>
    request<WhatIfSpecsReport>("/what-if-specs", {
      method: "POST",
      signal,
      body: JSON.stringify({
        baseline_spec: baselineSpec,
        proposed_spec: proposedSpec,
        reverted_change_ids: revertedChangeIds,
        explain_with_ai: explainWithAi,
      }),
    }),
  listConsumers: () => request<RegisteredConsumer[]>("/consumers"),
  upsertConsumer: (consumer: RegisteredConsumer) =>
    request<RegisteredConsumer[]>("/consumers", {
      method: "POST",
      body: JSON.stringify(consumer),
    }),
  updateConsumer: (consumerId: string, consumer: RegisteredConsumer) =>
    request<RegisteredConsumer[]>(
      `/consumers/${encodeURIComponent(consumerId)}`,
      {
        method: "PUT",
        body: JSON.stringify(consumer),
      }
    ),
  deleteConsumer: (consumerId: string) =>
    request<RegisteredConsumer[]>(`/consumers/${encodeURIComponent(consumerId)}`, {
      method: "DELETE",
    }),
  resetConsumers: () =>
    request<RegisteredConsumer[]>("/consumers/reset", {
      method: "POST",
    }),
  listHistory: () => request<HistoryEntry[]>("/history"),
  getHistoryEntry: (id: string) =>
    request<HistoryEntry>(`/history/${encodeURIComponent(id)}`),
  deleteHistoryEntry: (id: string) =>
    request<HistoryEntry[]>(`/history/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  clearHistory: () =>
    request<HistoryEntry[]>("/history", {
      method: "DELETE",
    }),
  evaluation: (refresh = false) =>
    request<EvaluationResult>(`/evaluation${refresh ? "?refresh=true" : ""}`),
  askAssistant: (
    message: string,
    activeTab: string,
    context: Record<string, unknown>,
    history: { role: string; text: string }[] = []
  ) =>
    request<AssistantResponse>("/assistant", {
      method: "POST",
      body: JSON.stringify({
        message,
        active_tab: activeTab,
        context,
        history,
      }),
    }),
};
