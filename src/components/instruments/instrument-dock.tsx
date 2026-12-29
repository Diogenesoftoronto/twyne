import {
  component$,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import {
  INSTRUMENT_DOCK_EVENT,
  type InstrumentDockRequest,
} from "../../utils/instrument-dock";
import { TaskDesk } from "./task-desk";
import { InstrumentArt } from "./instrument-art";
import { InstrumentMotion } from "./instrument-motion";
import { LocalWritingTools } from "./local-writing-tools";
import { EntityInstrument } from "./entity-instrument";
import type {
  EntityInstrumentIndex,
  EntityEvidence,
} from "../../utils/entity-instrument";
import { openWorkingRoom } from "../../utils/working-rooms";

interface InstrumentDockProps {
  folioId: string;
  selectedText?: string;
  disabled?: boolean;
  onEntities$?: QRL<() => EntityInstrumentIndex | null>;
  onEntityJump$?: QRL<(span: EntityEvidence, indexKey: string) => boolean>;
}

/** Native dialog contains focus; closing restores the writer's active surface. */
export const InstrumentDock = component$<InstrumentDockProps>((props) => {
  const dialog = useSignal<HTMLDialogElement>();
  const entities = useSignal<EntityInstrumentIndex | null>(null);
  const state = useStore<InstrumentDockRequest & { open: boolean }>({
    kind: "tasks",
    text: "",
    open: false,
  });
  const trouble = useSignal("");
  useStyles$(`
    .instrument-dock { margin:auto; width:min(58rem,calc(100vw - 2rem)); max-height:88dvh; padding:0; border:1px solid var(--color-ink); border-radius:3px; color:var(--color-ink); background:var(--color-paper); box-shadow:0 1rem 4rem #0004; }
    .instrument-dock::backdrop { background:#15120e66; }
    .instrument-dock__body { padding:clamp(1rem,3vw,2rem); }
    .instrument-dock nav { display:flex; flex-wrap:wrap; gap:.4rem; margin-bottom:1rem; }
    .instrument-dock__bar { display:flex; justify-content:space-between; align-items:center; gap:1rem; border-bottom:1px solid var(--color-paper-3); padding-bottom:.6rem; margin-bottom:1rem; }
    .instrument-dock__bar p { font:.75rem var(--font-typewriter); text-transform:uppercase; letter-spacing:.12em; }
    .instrument-dock__bar button { color:inherit; background:transparent; border:1px solid var(--color-ink); padding:.4rem .8rem; }
    .instrument-dock :focus-visible { outline:2px solid var(--color-ink); outline-offset:3px; }
    .writing-threads-host { position:fixed; z-index:75; right:1rem; top:7rem; width:min(30rem,calc(100vw - 2rem)); pointer-events:none; }
    .writing-threads-host > * { pointer-events:auto; box-shadow:0 .6rem 2rem #0002; }
    @media(max-width:74rem) { .writing-threads-host { top:auto; bottom:1rem; } }
    @media(prefers-reduced-motion:reduce) { .instrument-dock { scroll-behavior:auto; } }
  `);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track, cleanup }) => {
      const folioId = track(() => props.folioId);
      const disabled = track(() => props.disabled);
      const element = dialog.value;
      let opener: HTMLElement | null = null;
      const restoreFocus = () => {
        state.open = false;
        const target =
          element?.returnValue !== "manuscript" &&
          opener?.isConnected &&
          opener !== document.body &&
          !element?.contains(opener) &&
          opener.getClientRects().length
            ? opener
            : document.querySelector<HTMLElement>(
                '.ProseMirror[contenteditable="true"]',
              );
        target?.focus({ preventScroll: true });
        opener = null;
      };
      const open = async (event: Event) => {
        const request = (event as CustomEvent<InstrumentDockRequest>).detail;
        if (
          disabled ||
          !folioId ||
          !request ||
          !["tasks", "local", "entities"].includes(request.kind)
        )
          return;
        const named =
          request.kind === "entities"
            ? ((await props.onEntities$?.()) ?? null)
            : null;
        state.kind = request.kind;
        state.text = request.text ?? props.selectedText ?? "";
        state.instruction = request.instruction;
        entities.value = named;
        trouble.value = "";
        if (!element?.open) {
          opener =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
          if (element) element.returnValue = "";
        }
        state.open = true;
        element?.showModal();
      };
      window.addEventListener(INSTRUMENT_DOCK_EVENT, open);
      element?.addEventListener("close", restoreFocus);
      cleanup(() => {
        window.removeEventListener(INSTRUMENT_DOCK_EVENT, open);
        element?.removeEventListener("close", restoreFocus);
        element?.close();
        state.open = false;
      });
    },
    { strategy: "document-ready" },
  );
  return (
    <dialog
      ref={dialog}
      class="instrument-dock"
      aria-label="Writing instruments"
    >
      <div class="instrument-dock__body">
        <div class="instrument-dock__bar">
          <p>At the writing desk</p>
          <button
            type="button"
            autoFocus
            onClick$={() => dialog.value?.close()}
          >
            Close
          </button>
        </div>
        {state.open && (
          <>
            <nav aria-label="Writing instruments">
              <button
                type="button"
                class="btn-paper"
                aria-pressed={state.kind === "tasks"}
                onClick$={() => (state.kind = "tasks")}
              >
                Task desk
              </button>{" "}
              <button
                type="button"
                class="btn-paper"
                title="The place of this scene, who is where in it, and what the words claim"
                onClick$={() => {
                  // The room it opens has somewhere of its own for the focus.
                  dialog.value?.close("manuscript");
                  openWorkingRoom("scene");
                }}
              >
                The set
              </button>{" "}
              <button
                type="button"
                class="btn-paper"
                aria-pressed={state.kind === "entities"}
                onClick$={async () => {
                  entities.value = (await props.onEntities$?.()) ?? null;
                  state.kind = "entities";
                }}
              >
                Entities
              </button>{" "}
              <button
                type="button"
                class="btn-paper"
                aria-pressed={state.kind === "local"}
                onClick$={() => (state.kind = "local")}
              >
                On-device tools
              </button>
            </nav>
            <InstrumentMotion state="open">
              {state.kind === "entities" ? (
                entities.value ? (
                  <>
                    <p role="status">{trouble.value}</p>
                    <EntityInstrument
                      index={entities.value}
                      contextKey={`${props.folioId}:${entities.value.key}`}
                      onJump$={async (span, indexKey) => {
                        if (await props.onEntityJump$?.(span, indexKey))
                          dialog.value?.close("manuscript");
                        else
                          trouble.value =
                            "The source has changed. Reopen Entities to inspect the current draft.";
                      }}
                    />
                  </>
                ) : (
                  <p>Open a manuscript to inspect its entities.</p>
                )
              ) : state.kind === "local" ? (
                <LocalWritingTools
                  selectedText={state.text}
                  onCandidate$={() => dialog.value?.close("manuscript")}
                />
              ) : (
                <>
                  <InstrumentArt kind="research" size="compact" />
                  <TaskDesk
                    key={props.folioId}
                    folioId={props.folioId}
                    selectedText={state.text}
                    initialInstruction={state.instruction}
                  />
                </>
              )}
            </InstrumentMotion>
          </>
        )}
      </div>
    </dialog>
  );
});
