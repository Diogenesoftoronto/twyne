/**
 * AI orchestrator. Routes calls through the priority chain:
 *
 *   1. Client-side AI (BYOK), if enabled and user has configured providers
 *   2. Convex server action, the existing server-side path
 *   3. Local deterministic fallback, which always works with no network
 *
 * All panels import this instead of calling Convex actions directly,
 * so BYOK is transparently enabled everywhere.
 */

import type { AiSettings, AiFeature } from "../types";
import { loadAiSettingsFromIdb } from "./idb";
import {
  hasConfiguredAiProvider,
  runClientAgent,
  normalizeAiSettings,
} from "./ai-client";
import type { AgentRequest, AgentResponse } from "../../convex/agentPrompts";
import type { ConvexClient } from "convex/browser";
import { reportApplicationDiagnostic } from "./application-diagnostics";

/* ── Cached settings ────────────────────────────────────────────── */

let _cachedSettings: AiSettings | null = null;
let settingsRevision = 0;

export async function getCachedAiSettings(): Promise<AiSettings> {
  if (_cachedSettings) return _cachedSettings;
  const revision = settingsRevision;
  const raw = await loadAiSettingsFromIdb();
  // An older read must not repopulate the cache after a save invalidates it.
  if (revision !== settingsRevision) return getCachedAiSettings();
  _cachedSettings = normalizeAiSettings(raw);
  return _cachedSettings;
}

export function invalidateAiSettingsCache(): void {
  settingsRevision += 1;
  _cachedSettings = null;
}

// Settings saved on the Settings route must reach the features immediately.
// Without this the memo above outlives the save and the writer's new key is
// ignored until a full reload. The voice features fail loudest, since their
// only fallback is a hosted, account-gated path.
if (
  typeof window !== "undefined" &&
  typeof window.addEventListener === "function"
) {
  window.addEventListener("twyne:ai-settings-saved", invalidateAiSettingsCache);
  // localStorage events are delivered to other tabs, not the saving tab.
  window.addEventListener("storage", invalidateAiSettingsCache);
}

/* ── Convenience: run with full fallback chain ──────────────────── */

export interface OrchestratorOptions {
  feature: AiFeature;
  req: AgentRequest;
  client: ConvexClient | null;
  serverAction?: () => Promise<AgentResponse>;
  localFallback?: () => AgentResponse;
}

export async function runAiWithFallback(
  opts: OrchestratorOptions,
): Promise<AgentResponse> {
  // 1. Try client-side AI
  const settings = await getCachedAiSettings();
  if (hasConfiguredAiProvider(settings)) {
    const clientResult = await runClientAgent(opts.feature, opts.req, settings);
    if (clientResult) {
      // Tag with "client" prefix so UI can distinguish
      return {
        ...clientResult,
        provider:
          `client-${clientResult.provider}` as AgentResponse["provider"],
      };
    }
  }

  // 2. Try server action
  if (opts.serverAction) {
    try {
      return await opts.serverAction();
    } catch (err) {
      reportApplicationDiagnostic(
        `twyne:ai-orchestrator:${opts.feature}`,
        err,
        { feature: opts.feature },
      );
    }
  }

  // 3. Local fallback
  if (opts.localFallback) {
    return opts.localFallback();
  }

  // Ultimate fallback. Should never reach here if localFallback is provided
  return {
    text: "The room is quiet. Try again when connected.",
    type: "perspective",
    provider: "local",
  };
}

/* ── Provider tag display helper ────────────────────────────────── */

export function formatProviderTag(
  provider: AgentResponse["provider"] | string,
): string {
  if (provider.startsWith("client-")) {
    const name = provider.slice(7);
    return `client:${name}`;
  }
  return provider;
}
