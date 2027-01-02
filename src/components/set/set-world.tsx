import {
  component$,
  noSerialize,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";
import type { Press } from "../../utils/set/atlas/press";
import type { WorldView } from "../../utils/set/atlas/world-view";
import type { Camera } from "../../utils/set/view";

interface SetWorldProps {
  active: boolean;
  press?: NoSerialize<Press>;
  file: string;
  from: Camera | null;
}

const WHY = {
  opening: "Opening the room…",
  gone: "This room is not on this device any more.",
  blind:
    "This browser cannot open the room in three dimensions. The drawing can still be walked through.",
  there: "",
} as const;

/** A finished world, under the drawing. It is let go when it is out of sight. */
export const SetWorld = component$<SetWorldProps>((props) => {
  const holder = useSignal<HTMLElement>();
  const world = useSignal<NoSerialize<WorldView>>();
  const how = useSignal<keyof typeof WHY>("opening");

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const box = track(() => holder.value);
    const press = track(() => props.press);
    const file = track(() => props.file);
    if (!track(() => props.active) || !box || !press) return;
    let left = false;
    cleanup(() => {
      left = true;
      world.value?.leave();
      world.value = undefined;
      how.value = "opening";
    });
    void (async () => {
      const blob = await press.picture(file);
      if (left) return;
      if (!blob) return void (how.value = "gone");
      try {
        const [{ openWorld }, bytes] = await Promise.all([
          import("../../utils/set/atlas/world-view"),
          blob.arrayBuffer(),
        ]);
        if (left) return;
        const opened = await openWorld(box, bytes);
        if (left) return opened.leave();
        world.value = noSerialize(opened);
        how.value = "there";
      } catch {
        if (!left) how.value = "blind";
      }
    })();
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const open = track(() => world.value);
    const from = track(() => props.from);
    if (open && from) open.look(from);
  });

  return (
    <>
      <div ref={holder} class="set-view__under" aria-hidden="true" />
      {how.value !== "there" && (
        <p class="set-view__word" role="status">
          {WHY[how.value]}
        </p>
      )}
    </>
  );
});
