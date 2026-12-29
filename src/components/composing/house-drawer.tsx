import {
  $,
  component$,
  noSerialize,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  type Signal,
} from "@qwik.dev/core";
import { PARTS } from "../../utils/design/fields";
import { screenFamily } from "../../utils/design/faces";
import { sortUploads } from "../../utils/design/own-faces";
import {
  dropFace,
  keepFace,
  readPicture,
  saveLogo,
} from "../../utils/design/store";
import { dropShown, showFace } from "../../utils/design/web-faces";
import { DestinationTag } from "../ui/destination-tag";
import { Icon } from "../ui/icon";
import type { Composer, ComposerView } from "./composer";
import { Tool } from "./tool";

const LARGEST_MARK = 2 * 1024 * 1024;
const LARGEST_FONT = 6 * 1024 * 1024;

interface HouseProps {
  composer: Signal<NoSerialize<Composer> | undefined>;
  view: ComposerView;
  readOnly: boolean;
}

/** What every piece of the House carries, whatever its design. */
export const HouseDrawer = component$<HouseProps>(
  ({ composer, view, readOnly }) => (
    <>
      <header class="set-drawer__head">
        <h2>The House</h2>
        <p class="set-drawer__fact">
          What every piece carries, whatever its design.{" "}
          <DestinationTag
            to="local"
            quiet
            description="The House's look, mark and typefaces are kept on this device. They do not travel to your other devices yet."
          />
        </p>
      </header>
      <Identity composer={composer} view={view} readOnly={readOnly} />
      <Mark composer={composer} view={view} readOnly={readOnly} />
      <OwnFaces composer={composer} view={view} readOnly={readOnly} />
      <Fixed composer={composer} view={view} readOnly={readOnly} />
    </>
  ),
);

const Identity = component$<HouseProps>(({ composer, view, readOnly }) => {
  const ladder = view.edition > 0 ? composer.value?.ladder : null;
  if (!ladder) return null;
  const { name, author, lines } = ladder.livery.identity;
  return (
    <section class="set-slips" aria-label="Name and address">
      <header class="set-slips__head">
        <h3>Name and address</h3>
      </header>
      <div class="set-exact__row set-exact__row--wide">
        <label for="house-name">Name</label>
        <input
          id="house-name"
          type="text"
          maxLength={120}
          value={name}
          placeholder={ladder.houseName || "As it is printed"}
          disabled={readOnly}
          onChange$={(_, input) =>
            composer.value?.setIdentity(
              { name: input.value.trim() },
              "The House's name",
            )
          }
        />
      </div>
      <div class="set-exact__row set-exact__row--wide">
        <label for="house-author">Usual author</label>
        <input
          id="house-author"
          type="text"
          maxLength={120}
          value={author}
          placeholder="When a piece names nobody"
          disabled={readOnly}
          onChange$={(_, input) =>
            composer.value?.setIdentity(
              { author: input.value.trim() },
              "The usual author",
            )
          }
        />
      </div>
      <div class="set-exact__row set-exact__row--wide">
        <label for="house-lines">Address</label>
        <textarea
          id="house-lines"
          rows={3}
          maxLength={400}
          placeholder="For letterheads and submissions"
          disabled={readOnly}
          value={lines.join("\n")}
          onChange$={(_, input) =>
            composer.value?.setIdentity(
              {
                lines: input.value
                  .split("\n")
                  .map((line) => line.trim())
                  .filter(Boolean)
                  .slice(0, 8),
              },
              "The address",
            )
          }
        />
      </div>
    </section>
  );
});

const Mark = component$<HouseProps>(({ composer, view, readOnly }) => {
  const file = useSignal<HTMLInputElement>();
  const removed = useSignal<string>();
  const notice = useSignal("");
  const logo = view.edition > 0 ? composer.value?.ladder?.logo : null;
  const choose = $(async (picture: File | undefined) => {
    notice.value = "";
    if (!picture) return;
    if (!/^image\/(png|jpeg|svg\+xml|webp|avif)$/.test(picture.type)) {
      notice.value = "Use an SVG, PNG, JPEG or WebP picture.";
      return;
    }
    if (picture.size > LARGEST_MARK) {
      notice.value =
        "This picture is over 2 MB. A mark is printed small; use a smaller file.";
      return;
    }
    if (
      picture.type === "image/svg+xml" &&
      /<text[\s>]/.test(await picture.text())
    )
      notice.value =
        "This mark holds live text, which prints in another typeface. Save it again with its text turned into outlines.";
    removed.value = undefined;
    await saveLogo(await readPicture(picture));
  });
  return (
    <section class="set-slips" aria-label="The House's mark">
      <header class="set-slips__head">
        <h3>Mark</h3>
        <span class="set-slips__tools">
          <Tool
            small
            icon="image"
            size={15}
            label={
              logo
                ? "Choose another picture for the mark"
                : "Choose a picture for the mark"
            }
            off={readOnly}
            onPress$={() => file.value?.click()}
          />
          {logo && (
            <Tool
              small
              icon="trash"
              size={14}
              label="Take the mark away"
              off={readOnly}
              onPress$={async () => {
                removed.value = logo;
                await saveLogo(null);
              }}
            />
          )}
        </span>
      </header>
      <input
        ref={file}
        type="file"
        accept="image/svg+xml,image/png,image/jpeg,image/webp,image/avif"
        hidden
        onChange$={async (_, input) => {
          await choose(input.files?.[0]);
          input.value = "";
        }}
      />
      {logo ? (
        <p class="set-mark">
          <img src={logo} alt="The House's mark" width={160} height={72} />
        </p>
      ) : (
        <p class="set-drawer__fact">
          {removed.value ? (
            <>
              Taken away.{" "}
              <button
                type="button"
                class="set-phrase focus-ring"
                onClick$={async () => {
                  await saveLogo(removed.value ?? null);
                  removed.value = undefined;
                }}
              >
                Put it back
              </button>
            </>
          ) : (
            "Printed on letterheads, title pages and covers."
          )}
        </p>
      )}
      {notice.value && (
        <p class="set-drawer__fact" role="status">
          {notice.value}
        </p>
      )}
    </section>
  );
});

const OwnFaces = component$<HouseProps>(({ composer, view, readOnly }) => {
  const file = useSignal<HTMLInputElement>();
  const notice = useSignal<string[]>([]);
  const removed = useSignal<NoSerialize<() => Promise<void>>>();
  const faces = (view.edition > 0 && composer.value?.ladder?.own) || [];

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => view.edition);
    for (const face of composer.value?.ladder?.own ?? []) showFace(face);
  });

  const add = $(async (files: File[]) => {
    const large = files.filter((item) => item.size > LARGEST_FONT);
    const { faces: kept, refused } = sortUploads(
      await Promise.all(
        files
          .filter((item) => item.size <= LARGEST_FONT)
          .map(async (item) => ({
            name: item.name,
            bytes: new Uint8Array(await item.arrayBuffer()),
          })),
      ),
    );
    notice.value = [
      ...refused,
      ...large.map((item) => `${item.name}: over 6 MB.`),
    ];
    for (const face of kept) {
      dropShown(face.id);
      await keepFace(face);
    }
  });

  return (
    <section class="set-slips" aria-label="Your own typefaces">
      <header class="set-slips__head">
        <h3>Your own typefaces</h3>
        <span class="set-slips__tools">
          <Tool
            small
            icon="add"
            size={15}
            label="Add font files"
            title="Add font files (.otf or .ttf)"
            off={readOnly}
            onPress$={() => file.value?.click()}
          />
        </span>
      </header>
      <input
        ref={file}
        type="file"
        accept=".otf,.ttf"
        multiple
        hidden
        onChange$={async (_, input) => {
          await add([...(input.files ?? [])]);
          input.value = "";
        }}
      />
      {faces.length > 0 ? (
        <ul class="set-faces">
          {faces.map((face) => (
            <li key={face.id}>
              <span
                class="set-faces__name"
                style={{
                  fontFamily: `"${screenFamily(face)}", ${face.fallback}`,
                }}
              >
                {face.label}
              </span>
              <span class="set-faces__styles">
                {face.files.length === 1
                  ? "1 style"
                  : `${face.files.length} styles`}
              </span>
              <Tool
                small
                icon="trash"
                size={14}
                label={`Take ${face.label} away`}
                off={readOnly}
                onPress$={async () => {
                  const files = face.files.map(({ file: path }) => ({
                    name: path.replace(/^[^/]+\/\d+-/, ""),
                    bytes: face.data[path],
                  }));
                  const { id } = face;
                  removed.value = noSerialize(() =>
                    keepFace({ id, files, addedAt: Date.now() }),
                  );
                  dropShown(id);
                  await dropFace(id);
                }}
              />
            </li>
          ))}
        </ul>
      ) : (
        !removed.value && (
          <p class="set-drawer__fact">
            Add the files of a face you have a licence for, and it joins the
            others under Type. The files stay on this device.
          </p>
        )
      )}
      {removed.value && (
        <p class="set-drawer__fact">
          Taken away. Designs that name it use the nearest face until it is
          back.{" "}
          <button
            type="button"
            class="set-phrase focus-ring"
            onClick$={async () => {
              await removed.value?.();
              removed.value = undefined;
            }}
          >
            Put it back
          </button>
        </p>
      )}
      {notice.value.length > 0 && (
        <ul class="set-faces__refused" role="status">
          {notice.value.map((reason) => (
            <li key={reason}>
              <Icon name="alert-triangle" size={14} /> {reason}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});

const Fixed = component$<HouseProps>(({ composer, view, readOnly }) => {
  const fixed = (view.edition > 0 && composer.value?.livery?.house.fixed) || [];
  return (
    <section class="set-slips" aria-label="The same in every piece">
      <header class="set-slips__head">
        <h3>The same in every piece</h3>
      </header>
      <p class="set-drawer__fact">
        Lock a part, and only The House can change it.
      </p>
      <ul class="set-locks">
        {PARTS.map(({ id, label }) => {
          const on = fixed.includes(id);
          return (
            <li key={id}>
              <button
                type="button"
                class="set-locks__part focus-ring"
                aria-pressed={on}
                disabled={readOnly}
                title={
                  on
                    ? `${label}: the same everywhere. Press to let pieces change it.`
                    : `${label}: every piece may change it. Press to lock it.`
                }
                onClick$={() =>
                  composer.value?.fix(
                    id,
                    !on,
                    on
                      ? `Unlocking ${label.toLowerCase()}`
                      : `Locking ${label.toLowerCase()}`,
                  )
                }
              >
                <Icon name={on ? "lock" : "lock-open"} size={15} />
                {label}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
});
