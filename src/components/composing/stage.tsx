import {
  component$,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  type QRL,
  type Signal,
} from "@qwik.dev/core";
import type { PartId } from "../../utils/design/fields";
import { Icon } from "../ui/icon";
import { sheetSize } from "../../utils/design/cover";
import type { Composer, ComposerView } from "./composer";
import { CoverOnStone } from "./cover-stage";
import { partAt } from "./place";
import { Tool } from "./tool";

interface StageProps {
  composer: Signal<NoSerialize<Composer> | undefined>;
  view: ComposerView;
  /** The writer pointed at something on the page. */
  onPart$: QRL<(part: PartId) => void>;
}

/** Pixels to the point when the writer leans in. */
const CLOSE = 1.75;
/** Between two loose pages, as in the stylesheet. */
const GAP = 20;

const pageNames = (view: ComposerView) => {
  const pages = view.spread.flatMap((sheet) =>
    sheet ? [sheet.index + 1] : [],
  );
  return pages.length > 1 ? `${pages[0]}–${pages.at(-1)}` : `${pages[0] ?? 1}`;
};

/** The writer's own pages, as the typesetter has just made them. */
export const ComposingStage = component$<StageProps>(
  ({ composer, view, onPart$ }) => {
    const desk = useSignal<HTMLElement>();
    const box = useSignal({ width: 0, height: 0 });
    const close = useSignal(false);

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup }) => {
      const element = desk.value;
      if (!element) return;
      const watch = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        if (!width) return;
        box.value = { width, height };
      });
      watch.observe(element);
      cleanup(() => watch.disconnect());
    });

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      const { width, height } = track(box);
      const design = track(() => view.design);
      const near = track(close);
      const made = track(composer);
      if (!width || !design || !made) return;
      const { page } = design;
      const one = Math.min(width / page.width, height / page.height);
      const two = Math.min(width / (2 * page.width), height / page.height);
      // Facing pages belong together; loose ones only when they lose little.
      void made.spreadOut(!near && two >= one * (page.facing ? 0.7 : 0.9));
    });

    const cover = view.on === "cover" ? view.cover : null;
    const flat = cover && sheetSize(cover.sheet);
    const first = view.spread.find(Boolean);
    const count = view.spread.length || 1;
    const gap = first?.side === "single" ? (count - 1) * GAP : 0;
    const scale = !first
      ? 1
      : close.value
        ? CLOSE
        : Math.min(
            (box.value.width - gap) / (count * first.width),
            box.value.height / first.height,
          );
    const thick = (pages: number) =>
      `${Math.min(9, Math.ceil(pages / 14) + (pages > 0 ? 1 : 0))}px`;

    return (
      <section class="set-stage" aria-label="Pages">
        <div
          ref={desk}
          class="set-stage__desk focus-ring"
          tabIndex={0}
          role="group"
          aria-label={
            cover
              ? "Cover"
              : view.pages
                ? `Page ${pageNames(view)} of ${view.pages}. Left and right arrows turn the page.`
                : "Pages"
          }
          aria-busy={view.busy}
          data-close={close.value}
          onKeyDown$={(event) => {
            if (view.on === "cover") return;
            const step = {
              ArrowRight: 1,
              PageDown: 1,
              ArrowLeft: -1,
              PageUp: -1,
            }[event.key];
            if (step) void composer.value?.leaf(step as 1 | -1);
            else if (event.key === "Home") void composer.value?.turn(0);
            else if (event.key === "End")
              void composer.value?.turn(view.pages - 1);
          }}
        >
          {cover && flat && box.value.width > 0 && (
            <CoverOnStone
              cover={cover}
              scale={
                close.value
                  ? CLOSE
                  : Math.min(
                      box.value.width / flat.width,
                      box.value.height / flat.height,
                    )
              }
            />
          )}
          {!cover && first && box.value.width > 0 && (
            <div
              class="set-stage__spread"
              data-facing={first.side !== "single"}
              style={{
                "--before": thick(first.index),
                "--after": thick(
                  view.pages - 1 - (view.spread.at(-1) ?? first).index,
                ),
              }}
            >
              {view.spread.map((sheet, at) =>
                sheet ? (
                  <button
                    key={at}
                    type="button"
                    class="set-sheet"
                    data-side={sheet.side}
                    tabIndex={-1}
                    style={{
                      width: `${sheet.width * scale}px`,
                      height: `${sheet.height * scale}px`,
                    }}
                    aria-label={`Page ${sheet.index + 1}. Press a part of the page to open its drawer.`}
                    onClick$={(event, element) => {
                      const area = element.getBoundingClientRect();
                      const design = view.design;
                      if (!design || !area.width) return;
                      const per = sheet.width / area.width;
                      void onPart$(
                        partAt(
                          design,
                          view.marks,
                          sheet,
                          (event.clientX - area.left) * per,
                          (event.clientY - area.top) * per,
                        ),
                      );
                    }}
                  >
                    <img
                      src={sheet.url}
                      width={Math.round(sheet.width)}
                      height={Math.round(sheet.height)}
                      alt=""
                      draggable={false}
                    />
                    {view.ringed?.page === sheet.index && (
                      <span
                        class="set-sheet__ring press-fade"
                        style={{
                          left: `${(100 * view.ringed.x) / sheet.width}%`,
                          top: `${(100 * view.ringed.y) / sheet.height}%`,
                          width: `${(100 * view.ringed.width) / sheet.width}%`,
                          height: `${(100 * view.ringed.height) / sheet.height}%`,
                        }}
                      />
                    )}
                  </button>
                ) : view.pages > 1 ? (
                  <span
                    key={at}
                    class="set-sheet set-sheet--none"
                    aria-hidden="true"
                    style={{
                      width: `${first.width * scale}px`,
                      height: `${first.height * scale}px`,
                    }}
                  />
                ) : null,
              )}
            </div>
          )}
          {!cover && !first && view.status !== "failed" && (
            <p class="set-stage__wait" role="status">
              Setting your pages…
            </p>
          )}
          {view.problem && (
            <div class="set-stage__problem" role="alert">
              <Icon name="alert-triangle" size={18} />
              <p>{view.problem}</p>
            </div>
          )}
        </div>
        <footer class="set-stage__foot">
          {cover && flat ? (
            <p class="set-stage__facts">
              {[flat.width, flat.height]
                .map((side) => (side / 72).toFixed(2))
                .join(" × ")}{" "}
              in with what is cut off
            </p>
          ) : (
            <>
              <Tool
                icon="arrow-left"
                label="Previous pages"
                title="Previous pages (←)"
                off={!first || first.index === 0}
                onPress$={() => composer.value?.leaf(-1)}
              />
              <input
                class="set-stage__edge"
                type="range"
                min={1}
                max={Math.max(1, view.pages)}
                value={first ? first.index + 1 : 1}
                disabled={view.pages < 2}
                aria-label="Page"
                aria-valuetext={`Page ${pageNames(view)} of ${view.pages}`}
                onInput$={(_, input) =>
                  composer.value?.turn(Number(input.value) - 1)
                }
              />
              <span class="set-stage__count" aria-hidden="true">
                {view.pages ? `${pageNames(view)} of ${view.pages}` : ""}
              </span>
              <Tool
                icon="arrow-right"
                label="Next pages"
                title="Next pages (→)"
                off={
                  !first ||
                  (view.spread.at(-1) ?? first).index >= view.pages - 1
                }
                onPress$={() => composer.value?.leaf(1)}
              />
            </>
          )}
          <Tool
            icon={close.value ? "zoom-out" : "zoom-in"}
            label="Look closer"
            title={close.value ? "See the whole sheet" : "Look closer"}
            pressed={close.value}
            onPress$={() => (close.value = !close.value)}
          />
        </footer>
      </section>
    );
  },
);
