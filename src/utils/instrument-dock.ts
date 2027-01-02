export const INSTRUMENT_DOCK_EVENT = "twyne:instrument-dock";
export type InstrumentDockKind = "tasks" | "local" | "entities";
export interface InstrumentDockRequest {
  kind: InstrumentDockKind;
  text?: string;
  instruction?: string;
}
export function openInstrumentDock(
  kind: InstrumentDockKind,
  text?: string,
  instruction?: string,
): void {
  if (typeof window !== "undefined")
    window.dispatchEvent(
      new CustomEvent<InstrumentDockRequest>(INSTRUMENT_DOCK_EVENT, {
        detail: { kind, text, instruction },
      }),
    );
}
