/**
 * The editor's lightweight handle on background research and the background
 * editorial room.
 *
 * Both workers bring the AI SDK, the MCP client and the prompt catalogue with
 * them (close to a megabyte of JavaScript). None of it is needed to open a
 * manuscript, so the editor route talks to this facade and the workers load
 * only when a folio's room actually starts. Until then every call here is the
 * same no-op the workers themselves perform when no folio is active.
 */
type Research = typeof import("./background-research");
type Room = typeof import("./background-room");

let research: Research | null = null;
let room: Room | null = null;
let signedIn: boolean | null = null;
let loading: Promise<{ research: Research; room: Room }> | null = null;

export { roomReadKey } from "./background-room-key";

export function loadBackgroundWork(): Promise<{
  research: Research;
  room: Room;
}> {
  loading ??= Promise.all([
    import("./background-research"),
    import("./background-room"),
  ]).then(([loadedResearch, loadedRoom]) => {
    research = loadedResearch;
    room = loadedRoom;
    if (signedIn !== null) loadedResearch.setResearchSignedIn(signedIn);
    return { research: loadedResearch, room: loadedRoom };
  });
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

export function stopBackgroundWork(): void {
  research?.stopBackgroundResearch();
  room?.stopBackgroundRoom();
}

/** `text` arrives with blocks separated by a blank line, as the room wants. */
export function backgroundDraftChanged(text: string): void {
  research?.onDraftChanged(text.replace(/\s+/g, " ").trim());
  room?.onDraftChanged(text);
}

export function setBackgroundResearchSignedIn(value: boolean): void {
  signedIn = value;
  research?.setResearchSignedIn(value);
}

/** Directed research on a selection; loads the research worker on demand. */
export async function researchSelection(
  ...args: Parameters<Research["researchSelection"]>
): ReturnType<Research["researchSelection"]> {
  const { research: loaded } = await loadBackgroundWork();
  return loaded.researchSelection(...args);
}
