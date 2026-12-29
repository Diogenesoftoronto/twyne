import {
  useSignal,
  useStore,
  useVisibleTask$,
  type NoSerialize,
  type Signal,
} from "@qwik.dev/core";
import type { Editor } from "@tiptap/core";
import { isTyping } from "../../utils/motion";
import { placeOnPage } from "../../utils/set/page";
import type { Trial } from "../../utils/set/stage";
import { askingOn } from "./set-says";
import { newUi, type SetUi } from "./ui";
import { useSetDesk, type OpenDesk } from "./use-desk";

interface CaretProps {
  active: boolean;
  folioId: string;
  editor: NoSerialize<Editor> | undefined;
}

/** A sentence brings up what it is asking, and somebody to look from. */
export function useQuestion(
  props: { active: boolean },
  { desk, version }: OpenDesk,
  ui: SetUi,
): void {
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const [order, line] = [track(() => ui.order), track(() => ui.line)];
    track(() => version.value);
    if (!track(() => props.active)) return;
    const stage = desk.value?.stage(order);
    if (!stage?.place) return;
    const here = Math.min(line, stage.lines.length - 1);
    if (
      ui.reading &&
      !stage.readings(here).some((reading) => reading.key === ui.reading)
    )
      ui.reading = null;
    ui.reading ??=
      askingOn(stage, here).find((reading) => reading.agrees === false)?.key ??
      null;
    const { bodies } = stage.at(here).set;
    if (!ui.eyes || !bodies.has(ui.eyes))
      ui.eyes = bodies.keys().next().value ?? ui.eyes;
  });
}

/** The set at the sentence the caret is in. It keeps still while the writer types. */
export function useCaretScene(props: CaretProps): OpenDesk & {
  ui: SetUi;
  trial: Signal<NoSerialize<Trial> | undefined>;
} {
  const open = useSetDesk(props);
  const { desk } = open;
  const ui = useStore<SetUi>(newUi());
  const trial = useSignal<NoSerialize<Trial>>();
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const editor = track(() => props.editor);
    const found = track(() => desk.value);
    if (!track(() => props.active) || !editor || !found) return;
    let timer = 0;
    let read: unknown;
    const follow = () => {
      timer = 0;
      if (editor.isDestroyed) return;
      if (isTyping()) {
        timer = window.setTimeout(follow, 300);
        return;
      }
      const { doc, selection } = editor.state;
      if (doc !== read) found.read(doc);
      read = doc;
      const at = placeOnPage(found.pages, selection.from);
      ui.order = at?.scene.order ?? 0;
      ui.line = at?.line.n ?? 0;
    };
    const soon = () => {
      timer ||= window.setTimeout(follow, 90);
    };
    follow();
    editor.on("selectionUpdate", soon);
    editor.on("update", soon);
    cleanup(() => {
      clearTimeout(timer);
      editor.off("selectionUpdate", soon);
      editor.off("update", soon);
    });
  });
  useQuestion(props, open, ui);
  return { ...open, ui, trial };
}
