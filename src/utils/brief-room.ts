/**
 * The room, at the brief and at the Desk: asking System One for the floor,
 * then having the chosen editor speak. At the brief the floor is read after
 * each answer; at the Desk it is read when the writer says something to the
 * room, and a colleague may follow the first speaker.
 *
 * Kept apart from `room-floor.ts`, which is pure and decides; this module
 * talks to the network and to the writer's stored settings. Everything here
 * fails towards the form: no judgement, no provider or a slow answer all end
 * with the writer's line filed as written.
 */

import type { ConvexClient } from "convex/browser";
import { api } from "../../convex/_generated/api";
import type { BriefRoomTurn } from "../../convex/agentPrompts";
import { toAgentPersona } from "../../convex/lib/agentPersona";
import { currentModelLocale } from "../i18n/model-language";
import type { AiSettings, Persona, ProjectInterviewAnswers } from "../types";
import type { ApplicationResult } from "../types/application-errors";
import { normalizeApplicationError } from "./application-errors";
import type { BriefField } from "./brief-facets";
import { loadRoomSettingsLocally } from "./convex-sync";
import { DOSSIER_FIELD_LABELS } from "./house-model";
import { loadAiSettingsFromIdb, loadPersonasFromIdb } from "./idb";
import { askJudgement } from "./judgement-client";
import { PERSONAS } from "./personas";
import type { RoomLogLine } from "./room-log";
import {
  buildDeskFloorQuestions,
  buildDeskFloorState,
  buildFloorQuestions,
  buildFloorState,
  decideDeskFloor,
  decideFloor,
  mentionedEditor,
  type DeskFloorDecision,
  type DeskFloorInput,
  type FloorDecision,
  type FloorInput,
} from "./room-floor";
import {
  backOffSystemOne,
  spendSystemOne,
  systemOneWait,
} from "./system-one-budget";
import type { SystemOneAnswer, SystemOneQuestion } from "./system-one";

/** One line in the thread under a question; the room's log keeps the same. */
export type BriefRoomLine = RoomLogLine;

/** The writer never waits longer than this to learn the floor is theirs. */
export const FLOOR_TIMEOUT_MS = 2_000;
/** After a judgement fails to arrive, how long lines are filed unread. */
const FLOOR_COLD_MS = 60_000;
/** Failures that will not fix themselves on the next line. */
const UNAVAILABLE = new Set(["signed out", "unconfigured", "unauthorized"]);
let coldUntil = 0;
if (
  typeof window !== "undefined" &&
  typeof window.addEventListener === "function"
) {
  // New settings or a new session may have made a judgement reachable.
  window.addEventListener("twyne:ai-settings-saved", () => {
    coldUntil = 0;
  });
}

/**
 * The editors who may take the floor: the writer's cast, narrowed to the
 * room's scope when they have set one.
 */
export async function loadBriefCast(): Promise<Persona[]> {
  const [stored, settings] = await Promise.all([
    loadPersonasFromIdb(),
    loadRoomSettingsLocally().catch(() => null),
  ]);
  const cast = stored.length > 0 ? stored : PERSONAS;
  const scope = settings?.personaScope ?? [];
  const scoped = cast.filter((editor) => scope.includes(editor.id));
  return scoped.length > 0 ? scoped : cast;
}

/** The provider SDKs are heavy: load them only for writers who use their own. */
const ownProvider = async (settings: AiSettings | null) =>
  settings?.advancedMode ? await import("./ai-client") : null;

/** Whether any editor could speak: the writer's provider, or a signed-in one. */
export async function briefRoomCanSpeak(
  client: ConvexClient | null | undefined,
  signedIn: boolean,
): Promise<boolean> {
  const settings = await loadAiSettingsFromIdb();
  if ((await ownProvider(settings))?.hasConfiguredAiProvider(settings))
    return true;
  return signedIn && !!client;
}

/**
 * Put the floor's questions to System One. Null when it cannot be asked or
 * does not answer in time, so the caller falls back to what needs no reading.
 */
async function askFloor(
  client: ConvexClient | null | undefined,
  state: Record<string, string>,
  questions: Record<string, SystemOneQuestion>,
): Promise<Record<string, SystemOneAnswer> | null> {
  // The shared budget keeps the floor from crowding out the strength meter;
  // when it says wait, the explicit asks still get through.
  if (Date.now() < coldUntil || systemOneWait() > 0) return null;
  spendSystemOne();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"slow">((resolve) => {
    timer = setTimeout(() => resolve("slow"), FLOOR_TIMEOUT_MS);
  });
  const asked = askJudgement(client, { state, questions }).catch(() => ({
    ok: false as const,
    error: "network",
  }));
  const result = await Promise.race([asked, timeout]);
  if (timer) clearTimeout(timer);
  if (result === "slow") {
    // A judgement that did not come once is not waited for again soon.
    coldUntil = Date.now() + FLOOR_COLD_MS;
    return null;
  }
  if (!result.ok || !result.answers) {
    if (result.error && UNAVAILABLE.has(result.error))
      coldUntil = Date.now() + FLOOR_COLD_MS;
    else backOffSystemOne();
    return null;
  }
  return result.answers as Record<string, SystemOneAnswer>;
}

/**
 * Ask System One who has the floor. Resolves to "file" when it cannot be
 * asked or does not answer in time, so the form's behaviour is the floor
 * under everything.
 */
export async function readFloor(
  client: ConvexClient | null | undefined,
  input: FloorInput,
): Promise<FloorDecision> {
  return decideFloor(
    input,
    await askFloor(client, buildFloorState(input), buildFloorQuestions(input)),
  );
}

/**
 * Who answers at the desk. Somebody always does: without a judgement the
 * room takes turns, and an @mention needs no judgement at all.
 */
export async function readDeskFloor(
  client: ConvexClient | null | undefined,
  input: DeskFloorInput,
): Promise<DeskFloorDecision | null> {
  const questions = buildDeskFloorQuestions(input);
  if (
    mentionedEditor(input.text, input.cast) ||
    Object.keys(questions).length === 0
  )
    return decideDeskFloor(input, null);
  return decideDeskFloor(
    input,
    await askFloor(client, buildDeskFloorState(input), questions),
  );
}

/** How a colleague is named to an editor who may hand the floor on. */
const asColleague = (editor: Persona) => `${editor.name}, ${editor.role}`;

export interface BriefRoomRequest {
  speaker: Persona;
  intent: BriefRoomTurn["intent"];
  field: BriefField;
  question: string;
  /** The writer's line, with any @mention removed. */
  answer: string;
  gap?: string;
  answers: ProjectInterviewAnswers;
  /** Earlier lines on this question, with speakers already named. */
  thread: Array<{ speaker: string; text: string }>;
  reference?: string | null;
  /** Editors the speaker may hand the rest to. */
  colleagues?: readonly Persona[];
}

function filedEntries(
  answers: Partial<ProjectInterviewAnswers> | null | undefined,
  except?: BriefField,
): Record<string, string> {
  const brief: Record<string, string> = {};
  for (const [field, label] of Object.entries(DOSSIER_FIELD_LABELS)) {
    if (field === except) continue;
    const value = answers?.[field as BriefField]?.trim();
    if (value) brief[label] = value;
  }
  return brief;
}

/** The request as both model paths take it. */
export function briefRoomTurn(request: BriefRoomRequest): BriefRoomTurn {
  return {
    persona: toAgentPersona(request.speaker),
    intent: request.intent,
    fieldLabel: DOSSIER_FIELD_LABELS[request.field],
    question: request.question,
    answer: request.answer,
    ...(request.gap ? { gap: request.gap } : {}),
    // The entry at hand travels as the writer's line, not as a filed fact.
    brief: filedEntries(request.answers, request.field),
    ...(request.thread.length ? { thread: request.thread } : {}),
    ...(request.reference ? { reference: request.reference } : {}),
    ...(request.colleagues?.length
      ? { colleagues: request.colleagues.map(asColleague) }
      : {}),
  };
}

/** As much of a long draft as one turn carries. */
export const DESK_MANUSCRIPT_CHARS = 14_000;

/**
 * A long draft is sent as its opening and its latest pages, with the cut
 * marked, because a writer at the desk is most often asking about where
 * they are, and the opening is what frames it.
 */
export function manuscriptExcerpt(
  text: string,
  max = DESK_MANUSCRIPT_CHARS,
): string {
  const draft = text.trim();
  if (draft.length <= max) return draft;
  const mark = "\n\n[… the middle of the draft is not shown …]\n\n";
  const room = max - mark.length;
  const head = Math.floor(room * 0.4);
  return `${draft.slice(0, head).trimEnd()}${mark}${draft
    .slice(draft.length - (room - head))
    .trimStart()}`;
}

export interface DeskRoomRequest {
  speaker: Persona;
  intent: "answer" | "follow";
  /** The writer's line, with any @mention removed. */
  said: string;
  answers: Partial<ProjectInterviewAnswers> | null;
  manuscript: string;
  /** Earlier lines in the room, with speakers already named. */
  thread: Array<{ speaker: string; text: string }>;
  reference?: string | null;
  /** Editors the speaker may hand the rest to. */
  colleagues?: readonly Persona[];
}

export function deskRoomTurn(request: DeskRoomRequest): BriefRoomTurn {
  return {
    persona: toAgentPersona(request.speaker),
    intent: request.intent,
    stage: "desk",
    fieldLabel: "",
    question: "",
    answer: request.said,
    brief: filedEntries(request.answers),
    manuscript: manuscriptExcerpt(request.manuscript),
    ...(request.thread.length ? { thread: request.thread } : {}),
    ...(request.reference ? { reference: request.reference } : {}),
    ...(request.colleagues?.length
      ? { colleagues: request.colleagues.map(asColleague) }
      : {}),
  };
}

/**
 * Have one editor speak. The writer's own provider is used when they have
 * one; otherwise the hosted path, which needs a signed-in account.
 */
async function speakRoomTurn(
  client: ConvexClient | null | undefined,
  signedIn: boolean,
  room: BriefRoomTurn,
): Promise<ApplicationResult<string>> {
  const operation = room.stage === "desk" ? "desk-room" : "brief-room";
  try {
    const settings = await loadAiSettingsFromIdb();
    const ai = await ownProvider(settings);
    if (ai && settings && ai.hasConfiguredAiProvider(settings)) {
      const result = await ai.runClientInterviewTurn(
        { messages: [], mode: "first-run", currentBrief: null, room },
        settings,
      );
      if (!result.ok) return result;
      return {
        ok: true,
        value: result.value.kind === "question" ? result.value.text : "",
      };
    }
    if (!signedIn || !client) {
      return {
        ok: false,
        error: normalizeApplicationError(new Error("No provider"), {
          metadata: { feature: "interview-turn", operation },
        }),
      };
    }
    const result = await client.action(api.agents.runInterviewTurn, {
      responseLocale: currentModelLocale(),
      messages: [],
      mode: "first-run",
      currentBrief: null,
      room,
    });
    return {
      ok: true,
      value: result.kind === "question" ? result.text : "",
    };
  } catch (error) {
    return {
      ok: false,
      error: normalizeApplicationError(error, {
        source: "convex",
        metadata: { feature: "interview-turn", operation },
      }),
    };
  }
}

/** One editor's line under a question in the brief. */
export function speakInBriefRoom(
  client: ConvexClient | null | undefined,
  signedIn: boolean,
  request: BriefRoomRequest,
): Promise<ApplicationResult<string>> {
  return speakRoomTurn(client, signedIn, briefRoomTurn(request));
}

/** One editor's line beside the open draft. */
export function speakAtDesk(
  client: ConvexClient | null | undefined,
  signedIn: boolean,
  request: DeskRoomRequest,
): Promise<ApplicationResult<string>> {
  return speakRoomTurn(client, signedIn, deskRoomTurn(request));
}
