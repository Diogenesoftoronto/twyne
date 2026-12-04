import { $, component$, type PropFunction } from "@qwik.dev/core";
import { Icon } from "../ui/icon";
import { folioNumeral } from "../../utils/editorial-format";
import { ProjectBriefCard } from "../brief/project-brief-card";
import { DEMO_FOLIOS, PREVIEW_BRIEF } from "./room-data";

const noopInterview = $(() => {});

interface RoomDrawerProps {
  folioId: string;
  onFolio$: PropFunction<(folioId: string) => void>;
  /** Phones only: the drawer covers the desk, so it carries its own way back. */
  onClose$: PropFunction<() => void>;
}

/**
 * The Drawer, as the editor lays it out: the drawer's heading, the folio
 * list, then the filed dossier (the real `ProjectBriefCard`) and the room's
 * other doors. The body is a reveal region: the tour slides it rather than
 * scrolling it, so a pinned stage never traps a touch scroll.
 */
export const RoomDrawer = component$<RoomDrawerProps>(
  ({ folioId, onFolio$, onClose$ }) => {
    const current = DEMO_FOLIOS.find((f) => f.id === folioId) ?? DEMO_FOLIOS[0];
    return (
      <aside class="room-drawer" aria-label="The Drawer">
        <div class="room-drawer__head">
          <p class="dept-label flex items-center gap-2">
            <Icon name="folder" /> Drawer No. {folioNumeral(0)}
          </p>
          <button
            type="button"
            class="room-drawer__close focus-ring"
            onClick$={onClose$}
            aria-label="Close the drawer"
          >
            ×
          </button>
          <h2 class="room-drawer__title">{current.name}</h2>
          <p class="room-drawer__meta">
            <span>
              <Icon name="page" /> {DEMO_FOLIOS.length} folios
            </span>
            <span>
              <Icon name="edit" /> Can edit
            </span>
          </p>
        </div>

        <div class="room-reveal" data-room-scroll>
          <div class="room-reveal__inner room-drawer__body" data-room-inner>
            <div class="room-folios" data-room-target="folios">
              <div class="room-folios__list" role="listbox" aria-label="Folios">
                {DEMO_FOLIOS.map((f) => {
                  const selected = f.id === current.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      class={[
                        "room-folio focus-ring",
                        { "is-active": selected },
                      ]}
                      onClick$={() => onFolio$(f.id)}
                    >
                      <span class="room-folio__num">{f.numeral}</span>
                      <span class="room-folio__name">{f.name}</span>
                    </button>
                  );
                })}
              </div>
              <span class="room-folio room-folio--new" aria-hidden="true">
                <span class="room-folio__num">+</span>
                <span class="room-folio__name">New folio</span>
              </span>
            </div>

            <div class="room-ornament" aria-hidden="true">
              ❦
            </div>

            <div class="room-dossier" data-room-target="dossier">
              <ProjectBriefCard
                brief={PREVIEW_BRIEF}
                onStartInterview$={noopInterview}
              />
            </div>

            <div class="room-ornament" aria-hidden="true">
              ❦
            </div>

            <ul class="room-doors">
              <li>
                <span class="dept-label">Room of Editors</span>
                Manage editorial staff
              </li>
              <li>
                <span class="dept-label">The Library</span>
                All documents
              </li>
              <li>
                <span class="dept-label">Galley Proof</span>
                Full rubric report
              </li>
            </ul>
          </div>
        </div>
      </aside>
    );
  },
);
