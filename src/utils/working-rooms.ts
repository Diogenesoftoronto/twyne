import type { TwyneIconName } from "./icon-system";

/**
 * The working rooms: full-surface places for the parts of a piece that do not
 * fit beside the manuscript.
 *
 * Every deep tool in Twyne lives at three depths, and a writer should only ever
 * go as deep as the question in hand needs:
 *
 *   1. In the line. Marks in the manuscript itself, and one small slip when a
 *      mark is asked about. Nothing on the page moves.
 *   2. Beside the line. The board follows the caret and shows what concerns the
 *      sentence, scene or page the writer is on.
 *   3. The room. The whole surface, for work that needs a table to spread out
 *      on. The manuscript stays mounted underneath, and leaving puts the caret
 *      back exactly where it was.
 *
 * This file is the shared vocabulary for the third depth. The frame that draws
 * it is `src/components/rooms/working-rooms.tsx`.
 */
export type WorkingRoomId = "composing" | "story" | "scene";

export interface WorkingRoomPlace {
  id: WorkingRoomId;
  title: string;
  /** What the room is for, in the words of its tooltip and its masthead. */
  purpose: string;
  icon: TwyneIconName;
  accent: string;
}

export const WORKING_ROOMS: readonly WorkingRoomPlace[] = [
  {
    id: "composing",
    title: "Composing room",
    purpose: "Type, page, figures and cover",
    icon: "text-wrap",
    accent: "var(--color-cobalt)",
  },
  {
    id: "story",
    title: "Story wall",
    purpose: "What happened, who knows, and when the reader learns it",
    icon: "diagram",
    accent: "var(--color-vermilion)",
  },
  {
    id: "scene",
    title: "The set",
    purpose: "Where the scene happens, and what can be seen from there",
    icon: "clapperboard",
    accent: "var(--color-sage)",
  },
];

export interface WorkingRoomRequest {
  room: WorkingRoomId;
  /** What to open on. Each room defines its own values, e.g. "cover". */
  focus?: string;
}

export const WORKING_ROOM_EVENT = "twyne:working-room";
export const LEAVE_WORKING_ROOM_EVENT = "twyne:leave-working-room";

export function isWorkingRoomId(value: unknown): value is WorkingRoomId {
  return WORKING_ROOMS.some((place) => place.id === value);
}

export function workingRoom(id: WorkingRoomId): WorkingRoomPlace {
  return WORKING_ROOMS.find((place) => place.id === id) ?? WORKING_ROOMS[0];
}

let waiting: WorkingRoomRequest | null = null;

/**
 * Open a room from anywhere: a mark, a slip, the board, a slash command.
 * Asked for before the frame is ready, it opens as soon as the frame is.
 */
export function openWorkingRoom(room: WorkingRoomId, focus?: string): void {
  if (typeof window === "undefined") return;
  waiting = { room, focus };
  window.dispatchEvent(
    new CustomEvent<WorkingRoomRequest>(WORKING_ROOM_EVENT, {
      detail: waiting,
    }),
  );
}

/** The frame takes a request once, whether it heard the event or not. */
export function takeWorkingRoomRequest(): WorkingRoomRequest | null {
  const request = waiting;
  waiting = null;
  return request;
}

/** Go back to the manuscript, to the same caret. */
export function leaveWorkingRoom(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(LEAVE_WORKING_ROOM_EVENT));
}

/** `?room=story` or `?room=composing:cover`, for links from other pages. */
export function parseRoomParam(value: string | null): WorkingRoomRequest | null {
  if (!value) return null;
  const split = value.indexOf(":");
  const room = split < 0 ? value : value.slice(0, split);
  if (!isWorkingRoomId(room)) return null;
  const focus = split < 0 ? "" : value.slice(split + 1);
  return focus ? { room, focus } : { room };
}

/**
 * The words around the caret, so the way back can say where it leads.
 * `before` ends at the caret and `after` starts there, both cut at word
 * boundaries.
 */
export function placeInLine(
  text: string,
  caret: number,
  width = 22,
): { before: string; after: string } | null {
  const at = Math.max(0, Math.min(caret, text.length));
  let before = text.slice(0, at);
  let after = text.slice(at);
  if (!(before + after).trim()) return null;
  if (before.length > width) {
    const cut = before.slice(-width);
    const whole = /\s/u.test(before.charAt(before.length - width - 1));
    const space = whole ? 0 : cut.search(/\s/u);
    before = `…${(space < 0 ? cut : cut.slice(space)).trimStart()}`;
  }
  if (after.length > width) {
    const cut = after.slice(0, width);
    const whole = /\s/u.test(after.charAt(width));
    const space = whole ? -1 : cut.search(/\s\S*$/u);
    after = `${(space < 0 ? cut : cut.slice(0, space)).trimEnd()}…`;
  }
  return {
    before: before.replace(/\s+/gu, " "),
    after: after.replace(/\s+/gu, " "),
  };
}
