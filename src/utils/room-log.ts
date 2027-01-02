/**
 * The room's thread for one folio — every line said between the writer and
 * the editors that is not a note pinned to a passage.
 *
 * The brief and the desk used to keep separate conversations: what an editor
 * pressed on while the brief was written was gone by the time the draft was
 * open. They now write to one log, so the panel beside the manuscript shows
 * the same room the brief was written in.
 *
 * Kept on this device with the folio's other working state. A line is small
 * and the log is capped, so it travels as one value rather than a store.
 */

import type { BriefField } from "./brief-facets";
import { loadMetaFromIdb, saveMetaToIdb } from "./idb";

export interface RoomLogLine {
  id: string;
  /** A persona id, or `writer` for what the writer put to the room. */
  speakerId: string;
  text: string;
  /** Why this editor had the floor; shown on hover. */
  why?: string;
  at: number;
  /** The brief entry the line belongs to; absent for talk at the desk. */
  field?: BriefField;
}

/** Fired on `window` with `{ folioId, lines }` whenever a log changes. */
export const ROOM_LOG_EVENT = "twyne:room-log";
/** Older lines fall off the front; the brief keeps what it filed. */
export const ROOM_LOG_MAX = 200;
export const WRITER_ID = "writer";

const LINE_MAX = 4_000;
const FIELDS: readonly string[] = [
  "workingTitle",
  "format",
  "audience",
  "goal",
  "tone",
  "constraints",
  "successSignal",
];

export const roomLogKey = (folioId: string) => `room-log:${folioId}`;

/** Whatever was stored, reduced to lines that can be shown. */
export function readRoomLog(value: unknown): RoomLogLine[] {
  if (!Array.isArray(value)) return [];
  const lines: RoomLogLine[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const { id, speakerId, text, why, at, field } = entry as Record<
      string,
      unknown
    >;
    if (
      typeof id !== "string" ||
      !id ||
      typeof speakerId !== "string" ||
      !speakerId ||
      typeof text !== "string" ||
      !text.trim()
    )
      continue;
    lines.push({
      id,
      speakerId,
      text: text.slice(0, LINE_MAX),
      ...(typeof why === "string" && why ? { why: why.slice(0, 400) } : {}),
      at: typeof at === "number" && Number.isFinite(at) ? at : 0,
      ...(typeof field === "string" && FIELDS.includes(field)
        ? { field: field as BriefField }
        : {}),
    });
  }
  return lines;
}

/**
 * Add lines to a log. A line already present keeps its place and takes the
 * newer text, so a brief flushed twice does not repeat itself.
 */
export function mergeRoomLog(
  existing: readonly RoomLogLine[],
  incoming: readonly RoomLogLine[],
): RoomLogLine[] {
  const byId = new Map(existing.map((line) => [line.id, line]));
  for (const line of incoming)
    byId.set(line.id, { ...byId.get(line.id), ...line });
  return [...byId.values()]
    .map((line, index) => ({ line, index }))
    .sort((a, b) => a.line.at - b.line.at || a.index - b.index)
    .map(({ line }) => line)
    .slice(-ROOM_LOG_MAX);
}

export async function loadRoomLog(folioId: string): Promise<RoomLogLine[]> {
  return readRoomLog(await loadMetaFromIdb(roomLogKey(folioId)));
}

function announce(folioId: string, lines: RoomLogLine[]) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(ROOM_LOG_EVENT, { detail: { folioId, lines } }),
  );
}

/** Add lines to a folio's log and tell any open room. Returns the log. */
export async function appendRoomLog(
  folioId: string,
  incoming: readonly RoomLogLine[],
): Promise<RoomLogLine[]> {
  const usable = readRoomLog(incoming);
  const existing = await loadRoomLog(folioId);
  if (usable.length === 0) return existing;
  const lines = mergeRoomLog(existing, usable);
  await saveMetaToIdb(roomLogKey(folioId), lines);
  announce(folioId, lines);
  return lines;
}

export async function clearRoomLog(folioId: string): Promise<void> {
  await saveMetaToIdb(roomLogKey(folioId), []);
  announce(folioId, []);
}

/** The lines the brief's threads hold, as the log keeps them. */
export function logFromThreads(
  threads: Partial<
    Record<
      BriefField,
      ReadonlyArray<{
        id: string;
        speakerId: string;
        text: string;
        why?: string;
        at?: number;
      }>
    >
  >,
): RoomLogLine[] {
  const lines: RoomLogLine[] = [];
  for (const [field, thread] of Object.entries(threads)) {
    for (const line of thread ?? [])
      lines.push({ ...line, at: line.at ?? 0, field: field as BriefField });
  }
  return readRoomLog(lines);
}

/** The room's state under the brief form, as the recovery copy keeps it. */
export interface BriefRoomDraft {
  threads: Partial<Record<BriefField, RoomLogLine[]>>;
  /** The text each question was last pressed on. */
  pressed: Partial<Record<BriefField, string>>;
  presses: Partial<Record<BriefField, number>>;
}

/** A recovery copy's room, reduced to what can be trusted. */
export function readBriefRoomDraft(value: unknown): BriefRoomDraft {
  const draft: BriefRoomDraft = { threads: {}, pressed: {}, presses: {} };
  if (!value || typeof value !== "object") return draft;
  const { threads, pressed, presses } = value as Record<string, unknown>;
  for (const field of FIELDS as readonly BriefField[]) {
    const lines = readRoomLog(
      (threads as Record<string, unknown> | undefined)?.[field],
    ).map((line) => ({ ...line, field }));
    if (lines.length) draft.threads[field] = lines;
    const text = (pressed as Record<string, unknown> | undefined)?.[field];
    if (typeof text === "string" && text) draft.pressed[field] = text;
    const count = (presses as Record<string, unknown> | undefined)?.[field];
    if (typeof count === "number" && Number.isInteger(count) && count > 0)
      draft.presses[field] = Math.min(count, 9);
  }
  return draft;
}
