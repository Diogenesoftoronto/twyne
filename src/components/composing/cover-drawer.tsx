import {
  $,
  component$,
  useSignal,
  type NoSerialize,
  type Signal,
} from "@qwik.dev/core";
import {
  boundPages,
  coverTitle,
  ownSpine,
  readIsbn,
  SPINE_WORDS_FROM,
  STOCKS,
} from "../../utils/design/cover";
import { COVER_PICTURE, groupsFor } from "../../utils/design/options";
import { DestinationTag } from "../ui/destination-tag";
import { Icon } from "../ui/icon";
import { NumberField } from "../ui/numeric-stepper";
import type { Composer, ComposerView } from "./composer";
import { Exact } from "./exact";
import { PieceNames } from "./names";
import { Slips } from "./slips";
import { Tool } from "./tool";

interface CoverProps {
  composer: Signal<NoSerialize<Composer> | undefined>;
  view: ComposerView;
  readOnly: boolean;
}

const inches = (points: number) => `${(points / 72).toFixed(2)} in`;
const millimetres = (points: number) => ((points / 72) * 25.4).toFixed(1);
/** What a printer asks of a picture, and what the eye forgives. */
const FINE = 300;
const COARSE = 200;

/** Front, spine and back, from the piece's own words. */
export const CoverDrawer = component$<CoverProps>(
  ({ composer, view, readOnly }) => {
    if (!view.look) return null;
    const { design, fixed } = view.look;
    const own = composer.value?.ladder?.own ?? [];
    const [systems, colours, ...title] = groupsFor("cover", design, own);
    const mine = view.place === "piece";
    const locked = view.place !== "house" && fixed.includes("cover");
    const sheet = view.cover?.sheet;
    return (
      <>
        <header class="set-drawer__head">
          <h2>Cover</h2>
          {sheet && (
            <p class="set-drawer__fact">
              {ownSpine(composer.value?.piece?.cover?.stock) === null
                ? `${boundPages(sheet.pages)} pages make a spine of`
                : "Your printer gives a spine of"}{" "}
              {inches(sheet.spine)} ({millimetres(sheet.spine)} mm)
              {sheet.words
                ? "."
                : `, too thin for words: printers ask for ${SPINE_WORDS_FROM} pages or more.`}
            </p>
          )}
          {locked && (
            <p class="set-drawer__fact">
              The House keeps the look of covers the same. The words and the
              picture are yours.
            </p>
          )}
        </header>
        <Slips
          composer={composer}
          view={view}
          group={systems}
          readOnly={readOnly}
        />
        {mine && (
          <CoverPicture composer={composer} view={view} readOnly={readOnly} />
        )}
        <Slips
          composer={composer}
          view={view}
          group={colours}
          readOnly={readOnly}
        />
        {title.map((group) => (
          <Slips
            key={group.id}
            composer={composer}
            view={view}
            group={group}
            readOnly={readOnly}
          />
        ))}
        {mine && (
          <>
            <Words composer={composer} view={view} readOnly={readOnly} />
            <PieceNames
              composer={composer}
              view={view}
              names={["subtitle", "author", "series"]}
              readOnly={readOnly}
            />
            <Paper composer={composer} view={view} readOnly={readOnly} />
          </>
        )}
        <Exact
          composer={composer}
          view={view}
          part="cover"
          readOnly={readOnly}
        />
      </>
    );
  },
);

const CoverPicture = component$<CoverProps>(({ composer, view, readOnly }) => {
  const file = useSignal<HTMLInputElement>();
  const notice = useSignal("");
  const busy = useSignal(false);
  const picture = view.cover?.picture ?? "none";
  const here = typeof picture === "object" ? picture : null;
  const choose = $(async (chosen: File | null) => {
    if (busy.value) return;
    busy.value = true;
    notice.value = "";
    try {
      await composer.value?.setPicture(chosen);
    } catch (error) {
      notice.value = error instanceof Error ? error.message : String(error);
    } finally {
      busy.value = false;
    }
  });
  return (
    <section class="set-slips" aria-label="Your picture">
      <header class="set-slips__head">
        <h3>Your picture</h3>
        <span class="set-slips__tools">
          <Tool
            small
            icon="image"
            size={15}
            label={here ? "Choose another picture" : "Choose a picture"}
            off={readOnly || busy.value}
            onPress$={() => file.value?.click()}
          />
          {picture !== "none" && (
            <Tool
              small
              icon="trash"
              size={14}
              label="Take the picture off the cover"
              off={readOnly || busy.value}
              onPress$={() => choose(null)}
            />
          )}
        </span>
      </header>
      <input
        ref={file}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        hidden
        onChange$={async (_, input) => {
          const chosen = input.files?.[0];
          if (chosen) await choose(chosen);
          input.value = "";
        }}
      />
      {here ? (
        <>
          <Slips
            composer={composer}
            view={view}
            group={COVER_PICTURE}
            readOnly={readOnly}
            bare
          />
          {here.density !== null && here.density < FINE && (
            <p class="set-drawer__fact" role="status">
              {here.density < COARSE ? (
                <Icon name="alert-triangle" size={14} />
              ) : null}{" "}
              {here.name} prints at {Math.round(here.density)} pixels to the
              inch.{" "}
              {here.density < COARSE
                ? `It will look soft: a printer asks for ${FINE}.`
                : `Printers ask for ${FINE}, but it will do.`}
            </p>
          )}
        </>
      ) : (
        <p class="set-drawer__fact">
          {picture === "elsewhere"
            ? "The picture for this cover is on the device where it was added. Choose it here too to print it."
            : "A photograph or drawing of your own."}{" "}
          <DestinationTag
            to="local"
            quiet
            description="The picture is kept on this device, for this cover only."
          />
        </p>
      )}
      {(notice.value || busy.value) && (
        <p class="set-drawer__fact" role="status">
          {busy.value ? "Making it fit for print…" : notice.value}
        </p>
      )}
    </section>
  );
});

const Words = component$<CoverProps>(({ composer, view, readOnly }) => {
  const made = composer.value;
  const typed = useSignal<string>();
  if (view.edition < 1 || !made) return null;
  const words = made.piece?.cover ?? {};
  const number = readIsbn(typed.value ?? words.isbn ?? "");
  const fault = number && "fault" in number ? number.fault : null;
  const crowded = view.cover?.crowded;
  return (
    <section class="set-slips set-cover-words" aria-label="Words on the cover">
      <header class="set-slips__head">
        <h3>Words on the cover</h3>
      </header>
      <div class="set-exact__row set-exact__row--wide">
        <label for="cover-title">Title</label>
        <textarea
          id="cover-title"
          rows={2}
          maxLength={300}
          value={words.title ?? ""}
          placeholder={coverTitle(undefined, made.title)}
          title="Break the lines yourself with Enter, or leave it to the cover."
          disabled={readOnly}
          onChange$={(_, input) =>
            composer.value?.setCover(
              { title: input.value.trim() },
              "Cover title",
            )
          }
        />
      </div>
      <div class="set-exact__row set-exact__row--wide">
        <label for="cover-blurb">Back cover</label>
        <textarea
          id="cover-blurb"
          rows={6}
          maxLength={4000}
          value={words.blurb ?? ""}
          placeholder="What the book is about. A short first line is set larger."
          disabled={readOnly}
          aria-describedby={crowded ? "cover-blurb-note" : undefined}
          onChange$={(_, input) =>
            composer.value?.setCover(
              { blurb: input.value.trim() },
              "Back cover",
            )
          }
        />
      </div>
      {crowded && (
        <p id="cover-blurb-note" class="set-cover-words__note" role="status">
          <Icon name="alert-triangle" size={14} />
          Set at {crowded} points to fit. A shorter text reads better.
        </p>
      )}
      <div class="set-exact__row set-exact__row--wide">
        <label for="cover-isbn">ISBN</label>
        <input
          id="cover-isbn"
          type="text"
          inputMode="text"
          maxLength={40}
          value={typed.value ?? words.isbn ?? ""}
          placeholder="None: no barcode is printed"
          disabled={readOnly}
          aria-invalid={fault ? true : undefined}
          aria-describedby="cover-isbn-note"
          onInput$={(_, input) => (typed.value = input.value)}
          onChange$={async (_, input) => {
            await composer.value?.setCover(
              { isbn: input.value.trim() },
              "ISBN",
            );
            typed.value = undefined;
          }}
        />
      </div>
      <p id="cover-isbn-note" class="set-cover-words__note" role="status">
        {fault ? (
          <>
            <Icon name="alert-triangle" size={14} />
            {fault} No barcode is printed.
          </>
        ) : number && "digits" in number ? (
          <>
            <Icon name="barcode" size={14} />
            {number.digits}
          </>
        ) : null}
      </p>
    </section>
  );
});

const Paper = component$<CoverProps>(({ composer, view, readOnly }) => {
  const made = composer.value;
  if (view.edition < 1 || !made) return null;
  const stock = made.piece?.cover?.stock;
  const own = ownSpine(stock);
  const spine = view.cover?.sheet.spine ?? 0;
  return (
    <section class="set-slips set-cover-words" aria-label="Paper and spine">
      <header class="set-slips__head">
        <h3>Paper and spine</h3>
      </header>
      <div class="set-exact__row set-exact__row--wide">
        <label for="cover-stock">Printed on</label>
        <select
          id="cover-stock"
          disabled={readOnly}
          onChange$={(_, input) =>
            composer.value?.setCover(
              {
                stock:
                  input.value === "own"
                    ? `mm:${millimetres(spine)}`
                    : input.value,
              },
              "Paper",
            )
          }
        >
          {STOCKS.map(({ id, label }, at) => (
            <option
              key={id}
              value={id}
              selected={own === null && (stock ? id === stock : at === 0)}
            >
              {label}
            </option>
          ))}
          <option value="own" selected={own !== null}>
            Another paper
          </option>
        </select>
      </div>
      {own !== null && (
        <div class="set-exact__row set-exact__row--wide">
          <label for="cover-spine">Spine</label>
          <span class="set-exact__number">
            <NumberField
              id="cover-spine"
              min={0.5}
              max={100}
              step={0.1}
              value={own}
              title="The width your printer gives for this number of pages"
              disabled={readOnly}
              onCommit$={(width) => {
                if (width === null || width < 0.5 || width > 100) return own;
                void composer.value?.setCover(
                  { stock: `mm:${width}` },
                  "Spine",
                );
              }}
            />
            <span class="set-exact__unit">mm</span>
          </span>
        </div>
      )}
      <p class="set-cover-words__note">
        {own === null
          ? "Spine by the figures of the largest print-on-demand house. Another printer may give its own."
          : "As your printer gave it. It does not follow the number of pages."}
      </p>
    </section>
  );
});
