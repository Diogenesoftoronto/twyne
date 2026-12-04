import { $, component$, useSignal, type PropFunction } from "@qwik.dev/core";
import type { PanelId } from "../../utils/panel-activity";
import { RoomBoard } from "./room-board";
import { RoomDesk } from "./room-desk";
import { RoomDrawer } from "./room-drawer";
import {
  ALL_MOMENTS,
  DEMO_FOLIOS,
  PREVIEW_PERSONAS,
  type RoomMoment,
  type RoomPane,
} from "./room-data";
import "./workspace-room.css";

export {
  PREVIEW_CRITERION_IDS,
  PREVIEW_FOLIO_IDS,
  PREVIEW_MARKED_PERSONA_IDS,
  PREVIEW_PERSONAS,
} from "./room-data";
export type { RoomMoment, RoomPane } from "./room-data";

export interface WorkspacePreviewProps {
  /** Which board tab the right rail opens on. Defaults to "personas". */
  initialTab?: PanelId;
  /** Which folio the manuscript opens on. Defaults to the first folio. */
  initialFolioId?: string;
  /** Whether the left drawer starts open. Defaults to true. */
  drawerOpen?: boolean;
  /** Whether the right board starts open. Defaults to true. */
  panelOpen?: boolean;
  /**
   * Controlled board tab. When given, the preview follows it and reports
   * tab clicks through `onTabChange$` instead of switching itself, which is
   * what lets the landing tour keep its narration in step.
   */
  tab?: PanelId;
  /** Controlled folio. See `tab`. */
  folioId?: string;
  /** Controlled drawer. See `tab`. */
  drawer?: boolean;
  /** Controlled board panel. See `tab`. */
  panel?: boolean;
  /**
   * The column a phone-width room shows (phones fit one at a time). When
   * omitted it follows the last rail the visitor opened.
   */
  pane?: RoomPane;
  /** Story moments on show. Defaults to all of them, settled. */
  moments?: RoomMoment[];
  /** The editor whose note is open. Defaults to the first of the cast. */
  personaId?: string;
  onTabChange$?: PropFunction<(tab: PanelId) => void>;
  onFolioChange$?: PropFunction<(folioId: string) => void>;
  onDrawerChange$?: PropFunction<(open: boolean) => void>;
  onPanelChange$?: PropFunction<(open: boolean) => void>;
  onPersonaChange$?: PropFunction<(personaId: string) => void>;
}

/**
 * A working copy of the writing room: the Drawer on the left, the desk (the
 * masthead, toolbar, ruler and manuscript sheet) in the middle, and the
 * Editorial Board on the right, laid out and styled as the editor is.
 * Every tab, folio, editor, and rail toggle works, against canned data with
 * no providers and no network.
 *
 * Phone-width rooms show one column at a time and slide between them, as
 * the editor's rails cover the manuscript on a phone. Nothing inside the
 * room scrolls; the tour slides long columns into view instead, so a pinned
 * stage never traps a touch scroll.
 *
 * Drift discipline: the board tabs (`BOARD_TABS`), the cast (`PERSONAS`),
 * the folio numerals, the dossier card (`ProjectBriefCard`), the rubric
 * labels (`SPINE_CRITERIA`), and the manuscript's own classes are the same
 * sources the live editor renders. See `workspace-drift.test.ts`.
 */
export const WorkspacePreview = component$<WorkspacePreviewProps>(
  ({
    initialTab,
    initialFolioId,
    drawerOpen,
    panelOpen,
    tab,
    folioId,
    drawer,
    panel,
    pane,
    moments,
    personaId,
    onTabChange$,
    onFolioChange$,
    onDrawerChange$,
    onPanelChange$,
    onPersonaChange$,
  }) => {
    const fallbackTab = useSignal<PanelId>(initialTab ?? "personas");
    const fallbackFolioId = useSignal(initialFolioId ?? DEMO_FOLIOS[0].id);
    const fallbackDrawer = useSignal(drawerOpen ?? true);
    const fallbackPanel = useSignal(panelOpen ?? true);
    const fallbackPersona = useSignal(PREVIEW_PERSONAS[0].id);
    const fallbackPane = useSignal<RoomPane>("page");

    const currentTab = tab ?? fallbackTab.value;
    const currentFolioId = folioId ?? fallbackFolioId.value;
    const drawerNow = drawer ?? fallbackDrawer.value;
    const panelNow = panel ?? fallbackPanel.value;
    const persona = personaId ?? fallbackPersona.value;
    const shown = moments ?? ALL_MOMENTS;
    const paneNow = pane ?? fallbackPane.value;

    const selectTab = $(async (next: PanelId) => {
      fallbackPane.value = "board";
      if (onTabChange$) await onTabChange$(next);
      else fallbackTab.value = next;
    });
    const selectFolio = $(async (next: string) => {
      if (onFolioChange$) await onFolioChange$(next);
      else fallbackFolioId.value = next;
    });
    const selectDrawer = $(async (next: boolean) => {
      fallbackPane.value = next ? "drawer" : "page";
      if (onDrawerChange$) await onDrawerChange$(next);
      else fallbackDrawer.value = next;
    });
    const selectPanel = $(async (next: boolean) => {
      fallbackPane.value = next ? "board" : "page";
      if (onPanelChange$) await onPanelChange$(next);
      else fallbackPanel.value = next;
    });
    const selectPersona = $(async (next: string) => {
      if (onPersonaChange$) await onPersonaChange$(next);
      else fallbackPersona.value = next;
    });

    return (
      <div
        class="room"
        data-drawer={drawerNow ? "open" : "closed"}
        data-panel={panelNow ? "open" : "closed"}
        data-pane={paneNow}
      >
        <div class="room__track">
          <div class="room__col room__col--drawer" inert={!drawerNow}>
            <RoomDrawer
              folioId={currentFolioId}
              onFolio$={selectFolio}
              onClose$={() => selectDrawer(false)}
            />
          </div>
          <div class="room__col room__col--desk">
            <RoomDesk
              folioId={currentFolioId}
              drawer={drawerNow}
              panel={panelNow}
              moments={shown}
              personaId={persona}
              onDrawer$={selectDrawer}
              onPanel$={selectPanel}
              onPersona$={selectPersona}
            />
          </div>
          <div class="room__col room__col--board" inert={!panelNow}>
            <RoomBoard
              tab={currentTab}
              moments={shown}
              personaId={persona}
              onTab$={selectTab}
              onPersona$={selectPersona}
              onClose$={() => selectPanel(false)}
            />
          </div>
        </div>
      </div>
    );
  },
);
