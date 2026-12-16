import type { ConsumerSubscription, RegisteredConsumer } from "./types";

export interface SubscriptionDraft {
  endpoint: string;
  required_fields_text: string;
}

export interface ConsumerFormDraft {
  consumerId: string;
  consumerName: string;
  tier: "critical" | "standard" | "internal";
  owner: string;
  subscriptions: SubscriptionDraft[];
  dependsOn: string[];
}

export function subscriptionsToDrafts(
  subscriptions: readonly ConsumerSubscription[]
): SubscriptionDraft[] {
  if (!subscriptions.length) {
    return [{ endpoint: "", required_fields_text: "" }];
  }
  return subscriptions.map((sub) => ({
    endpoint: sub.endpoint,
    required_fields_text: sub.required_fields.join(", "),
  }));
}

export function draftsToSubscriptions(
  drafts: readonly SubscriptionDraft[]
): ConsumerSubscription[] {
  const result: ConsumerSubscription[] = [];
  for (const row of drafts) {
    const endpoint = row.endpoint.trim();
    if (!endpoint) continue;
    const fields = row.required_fields_text
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    result.push({
      endpoint,
      required_fields: Array.from(new Set(fields)),
    });
  }
  return result;
}

export function validateConsumerDraft(
  draft: ConsumerFormDraft,
  existingConsumers: readonly RegisteredConsumer[],
  editingId: string | null
): { payload: RegisteredConsumer | null; error: string | null } {
  const cleanId = (editingId ?? draft.consumerId).trim();
  const cleanName = draft.consumerName.trim();

  if (!cleanId || !cleanName) {
    return {
      payload: null,
      error: "Both Consumer ID and Display Name are required.",
    };
  }

  if (!/^[a-zA-Z0-9._-]+$/.test(cleanId)) {
    return {
      payload: null,
      error:
        "Consumer ID may contain letters, numbers, hyphens, underscores, or dots without spaces.",
    };
  }

  const existingIds = new Set(existingConsumers.map((c) => c.consumer_id));
  if (editingId === null && existingIds.has(cleanId)) {
    return {
      payload: null,
      error: `Consumer ID "${cleanId}" is already registered. Click Edit on that consumer card to update it.`,
    };
  }

  if (draft.dependsOn.includes(cleanId)) {
    return {
      payload: null,
      error: `Consumer "${cleanId}" cannot depend on itself.`,
    };
  }

  const dedupedDeps = Array.from(new Set(draft.dependsOn));
  const unknownDeps = dedupedDeps.filter((dep) => !existingIds.has(dep));
  if (unknownDeps.length > 0) {
    return {
      payload: null,
      error: `Unknown upstream dependency ID(s): ${unknownDeps.join(", ")}`,
    };
  }

  return {
    payload: {
      consumer_id: cleanId,
      consumer_name: cleanName,
      tier: draft.tier,
      owner: draft.owner.trim() || "Platform Team",
      subscriptions: draftsToSubscriptions(draft.subscriptions),
      depends_on: dedupedDeps,
    },
    error: null,
  };
}

export function getDownstreamDependents(
  consumerId: string,
  consumers: readonly RegisteredConsumer[]
): RegisteredConsumer[] {
  return consumers.filter((c) => c.depends_on.includes(consumerId));
}
