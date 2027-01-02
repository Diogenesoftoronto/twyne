import {
  $,
  component$,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { followPage, goToPlace, unfollowed } from "../../utils/set/changes";
import type { SetMoment } from "../../utils/set/model";
import type { PageLine, PageScene } from "../../utils/set/page";
import { capital, hour, listed } from "../../utils/set/say";
import {
  contradictions,
  type Reading,
  type Stage,
} from "../../utils/set/stage";
import { placedMoments } from "../../utils/set/staging";
import { givenTo, type Given } from "../../utils/set/senses";
import { Icon } from "../ui/icon";
import type { RoomPassage } from "../rooms/room-props";
import { SetRun } from "./set-run";
import { SetSenses } from "./set-senses";
import type { PartProps } from "./ui";

/** What a cue in the margin does, for its tooltip. */
function cueSaid(stage: Stage, moment: SetMoment, first: boolean): string {
  const { called } = stage;
  const said: string[] = [];
  const marks = Object.entries(moment.marks);
  const on = marks.filter(([, mark]) => mark).map(([id]) => called(id));
  const off = marks.filter(([, mark]) => !mark).map(([id]) => called(id));
  if (on.length)
    said.push(
      `${listed(on)} ${first ? "on a mark" : on.length > 1 ? "move" : "moves"}`,
    );
  if (off.length)
    said.push(`${listed(off)} ${off.length > 1 ? "go" : "goes"} out`);
  for (const [id, leaf] of Object.entries(moment.leaves ?? {}))
    said.push(`${called(id)} ${leaf}`);
  for (const [id, lit] of Object.entries(moment.lamps ?? {}))
    said.push(`${called(id)} ${lit ? "lit" : "out"}`);
  if (moment.clock !== undefined) said.push(hour(moment.clock));
  return capital(said.join("; "));
}

interface Span {
  key: string;
  from: number;
  to: number;
  /** The plan's own quarrel with these words; without one they are lit for a sense. */
  reading?: string;
}

/** One sentence, with a proof mark where the plan disagrees and the lit words lit. */
function marked(
  line: PageLine,
  readings: readonly Reading[],
  given: readonly Given[],
) {
  const spans: Span[] = [];
  const free = ({ from, to }: { from: number; to: number }) =>
    to > from && !spans.some((span) => from < span.to && to > span.from);
  for (const reading of readings)
    if (free(reading)) spans.push({ ...reading, reading: reading.key });
  for (const { from, to } of given)
    if (free({ from, to })) spans.push({ key: `given-${from}`, from, to });
  spans.sort((p, q) => p.from - q.from);
  let at = 0;
  const out = spans.flatMap(({ key, from, to, reading }) => {
    const before = line.text.slice(at, from);
    at = to;
    return [
      before,
      <mark
        key={key}
        class={reading ? "set-doubt" : "set-given"}
        data-reading={reading}
      >
        {line.text.slice(from, to)}
      </mark>,
    ];
  });
  return [...out, line.text.slice(at)];
}

/** A scene by its heading, or by its first words when it shares one. */
function sceneCalled(pages: readonly PageScene[], page: PageScene): string {
  const first =
    pages.findIndex((other) => other.heading === page.heading) === page.order;
  const name =
    page.heading && first
      ? page.heading
      : `${page.lines[0]?.text.slice(0, 42)}…`;
  return pages.length > 1
    ? `Scene ${page.order + 1} of ${pages.length}: ${name}`
    : name;
}

interface SetPageProps extends PartProps {
  active: boolean;
  onPassage$: QRL<(passage: RoomPassage) => void>;
}

/**
 * The page, as a prompt book has it: the scene's own words, a number in the
 * margin where something changes, a proof mark where the plan disagrees.
 */
export const SetPage = component$<SetPageProps>((props) => {
  void props.version;
  const { ui } = props;
  const prose = useSignal<HTMLElement>();
  const desk = props.desk;
  const pages = desk?.pages ?? [];
  const stage = desk?.stage(ui.order);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const line = track(() => ui.line);
    track(() => ui.order);
    track(() => ui.sense);
    if (!track(() => props.active)) return;
    requestAnimationFrame(() => {
      const box = prose.value;
      const here = box?.querySelector<HTMLElement>(`[data-line="${line}"]`);
      if (!box || !here) return;
      const [from, to] = [
        here.offsetTop - box.offsetTop,
        here.offsetTop - box.offsetTop + here.offsetHeight,
      ];
      if (
        from < box.scrollTop + 24 ||
        to > box.scrollTop + box.clientHeight - 24
      )
        box.scrollTop = Math.max(0, from - box.clientHeight / 3);
    });
  });

  const goTo = $((line: number, focus: boolean) => {
    const last = (props.desk?.pages[ui.order]?.lines.length ?? 1) - 1;
    ui.line = Math.max(0, Math.min(last, line));
    if (focus)
      requestAnimationFrame(() =>
        prose.value
          ?.querySelector<HTMLElement>(`[data-line="${ui.line}"]`)
          ?.focus({ preventScroll: true }),
      );
  });

  if (!stage) return null;
  const doubts = contradictions(stage);
  const behind = unfollowed(stage).length;
  const cues = placedMoments(stage.scene, stage.lines).filter(
    ({ moment, line, lost }) =>
      !lost &&
      // The hour that was there already is nothing new.
      (moment.clock !== (line ? stage.at(line - 1) : stage.scene).clock ||
        [moment.marks, moment.leaves, moment.lamps].some(
          (change) => change && Object.keys(change).length > 0,
        )),
  );
  const numbered = [...new Set(cues.map((placed) => placed.line))];
  const line = Math.min(ui.line, stage.lines.length - 1);
  const heading = pages[ui.order]?.heading;
  const paragraphs = stage.lines.reduce<PageLine[][]>((all, entry) => {
    const last = all[all.length - 1];
    if (last && last[0].block === entry.block) last.push(entry);
    else all.push([entry]);
    return all;
  }, []);
  const places = desk!.state.places;
  const given = ui.sense ? givenTo(stage.lines)[ui.sense] : [];
  return (
    <section class="set-page" aria-label="The page">
      <header class="set-page__head">
        <div class="set-page__which">
          {pages.length > 1 && (
            <button
              type="button"
              class="tool-btn"
              disabled={ui.order === 0}
              aria-label="The scene before"
              title="The scene before"
              onClick$={() => {
                ui.order--;
                ui.line = 0;
              }}
            >
              <Icon name="arrow-left" size={15} />
            </button>
          )}
          <label class="set-page__scene">
            <span class="sr-only">Scene</span>
            <select
              value={String(ui.order)}
              onChange$={(_, select) => {
                ui.order = Number(select.value);
                ui.line = 0;
              }}
            >
              {pages.map((page) => (
                <option
                  key={page.order}
                  value={String(page.order)}
                  selected={page.order === ui.order}
                >
                  {sceneCalled(pages, page)}
                </option>
              ))}
            </select>
          </label>
          {pages.length > 1 && (
            <button
              type="button"
              class="tool-btn"
              disabled={ui.order >= pages.length - 1}
              aria-label="The next scene"
              title="The next scene"
              onClick$={() => {
                ui.order++;
                ui.line = 0;
              }}
            >
              <Icon name="arrow-right" size={15} />
            </button>
          )}
        </div>
        <div class="set-page__title">
          {heading && <h2 class="set-page__heading">{heading}</h2>}
          <SetRun
            desk={props.desk}
            version={props.version}
            ui={ui}
            trial={props.trial}
            readOnly={props.readOnly}
            active={props.active}
          />
        </div>
        {places.length > 0 && (
          <label class="set-page__place">
            <span>plays in</span>
            <select
              value={stage.scene.placeId ?? ""}
              disabled={props.readOnly}
              onChange$={(_, select) => {
                if (props.desk)
                  goToPlace(props.desk, ui.order, select.value || null);
                ui.selected = null;
                ui.eyes = null;
              }}
            >
              <option value="" selected={!stage.scene.placeId}>
                nowhere yet
              </option>
              {places.map((place) => (
                <option
                  key={place.id}
                  value={place.id}
                  selected={place.id === stage.scene.placeId}
                >
                  {place.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      <div
        ref={prose}
        class="set-page__prose"
        role="group"
        aria-label="Sentences. The plan shows the one you are on"
        onKeyDown$={(event) => {
          const by = {
            ArrowDown: 1,
            ArrowRight: 1,
            ArrowUp: -1,
            ArrowLeft: -1,
          }[event.key];
          if (by) void goTo(ui.line + by, true);
          else if (event.key === "Home") void goTo(0, true);
          else if (event.key === "End") void goTo(1e6, true);
        }}
      >
        {paragraphs.map((sentences) => (
          <p key={sentences[0].n}>
            {sentences.map((entry) => {
              const cue = cues.filter((placed) => placed.line === entry.n);
              const wrong = doubts.filter(
                (reading) => reading.line === entry.n,
              );
              const current = entry.n === line;
              return [
                cue.length > 0 && (
                  <span
                    key={`cue-${entry.n}`}
                    class={["set-cue", { "set-cue--on": current }]}
                    title={cue
                      .map((placed) =>
                        cueSaid(stage, placed.moment, entry.n === 0),
                      )
                      .join("; ")}
                    aria-hidden="true"
                  >
                    {numbered.indexOf(entry.n) + 1}
                  </span>
                ),
                <span
                  key={entry.n}
                  class="set-line"
                  data-line={entry.n}
                  role="button"
                  tabIndex={current ? 0 : -1}
                  aria-current={current ? "true" : undefined}
                  aria-description={
                    [
                      cue
                        .map((placed) =>
                          cueSaid(stage, placed.moment, entry.n === 0),
                        )
                        .join("; "),
                      wrong.length ? "The plan disagrees" : "",
                    ]
                      .filter(Boolean)
                      .join(". ") || undefined
                  }
                  onClick$={(event) => {
                    const key = (event.target as Element).closest<HTMLElement>(
                      "[data-reading]",
                    )?.dataset.reading;
                    ui.line = entry.n;
                    ui.reading = key ?? null;
                  }}
                >
                  {marked(
                    entry,
                    wrong,
                    given.filter(({ line }) => line === entry.n),
                  )}
                </span>,
                " ",
              ];
            })}
          </p>
        ))}
      </div>
      <SetSenses
        desk={props.desk}
        version={props.version}
        ui={ui}
        trial={props.trial}
        readOnly={props.readOnly}
      />
      <footer class="set-page__foot">
        <button
          type="button"
          class="set-word-key focus-ring"
          onClick$={() => {
            const at = props.desk?.pages[ui.order]?.lines[ui.line];
            if (at) void props.onPassage$({ from: at.from, to: at.from });
          }}
        >
          Write here
        </button>
        {behind > 1 && (
          <button
            type="button"
            class="set-word-key focus-ring"
            data-consequence="local"
            disabled={props.readOnly}
            title="Put everybody where each sentence has them, all through the scene. One step takes it back"
            onClick$={() => {
              if (props.desk) followPage(props.desk, ui.order);
            }}
          >
            Follow the page
          </button>
        )}
        {doubts.length > 0 && (
          <button
            type="button"
            class="set-page__doubts set-word-key focus-ring"
            onClick$={() => {
              const now = props.desk?.stage(ui.order);
              const all = now ? contradictions(now) : [];
              const at = all.findIndex((reading) => reading.key === ui.reading);
              const next = all[(at + 1) % Math.max(1, all.length)];
              if (!next) return;
              ui.line = next.line;
              ui.reading = next.key;
            }}
          >
            {doubts.length === 1
              ? "One thing disagrees"
              : `${doubts.length} things disagree`}
          </button>
        )}
      </footer>
    </section>
  );
});
