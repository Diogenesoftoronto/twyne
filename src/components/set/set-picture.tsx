import {
  component$,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";

/** Whoever keeps the picture: the press, or the reader of the page. */
interface Keeper {
  picture: (file: string) => Promise<Blob | null>;
}

interface SetPictureProps {
  active: boolean;
  press?: NoSerialize<Keeper>;
  file: string;
  class?: string;
}

/** A picture kept on this device, brought out when it comes into sight. */
export const SetPicture = component$<SetPictureProps>((props) => {
  const url = useSignal<string | null>(null);
  const gone = useSignal(false);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const press = track(() => props.press);
    const file = track(() => props.file);
    if (!track(() => props.active) || !press) return;
    let [made, left] = ["", false];
    cleanup(() => {
      left = true;
      url.value = null;
      if (made) URL.revokeObjectURL(made);
    });
    void press.picture(file).then((blob) => {
      if (left) return;
      gone.value = !blob;
      if (blob) url.value = made = URL.createObjectURL(blob);
    });
  });
  return (
    <span class={["set-picture", props.class]}>
      {url.value ? (
        // The frame around it says what it is.
        <img
          src={url.value}
          alt=""
          width={1280}
          height={720}
          decoding="async"
          draggable={false}
        />
      ) : (
        gone.value && <em>not on this device</em>
      )}
    </span>
  );
});
