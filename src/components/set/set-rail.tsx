import { component$, type NoSerialize } from "@qwik.dev/core";
import type { Press } from "../../utils/set/atlas/press";
import type { Job, Print } from "../../utils/set/atlas/prints";
import { doneSaid, jobSaid } from "../../utils/set/atlas/terms";
import { capital, hour } from "../../utils/set/say";
import type { PageScene } from "../../utils/set/page";
import type { Reader } from "../../utils/set/reader";
import type { Stage } from "../../utils/set/stage";
import { roundOf, stepOut, underneath } from "./eyes";
import { Glyph } from "./glyph";
import { SetPicture } from "./set-picture";
import { looking, type SetUi } from "./ui";
import type { PrintProps } from "./use-atlas";
import type { ReadProps } from "./use-reader";

interface Tile {
  id: string;
  kind: "print" | "round" | "photograph" | "world" | "words" | "job";
  name: string;
  /** When it is, or what has become of it. */
  small: string;
  file: string | null;
  at: number;
}

const ON_FOOT = "On foot";
export const takenBy = (stage: Stage, print: Pick<Print, "who">): string =>
  print.who ? capital(stage.called(print.who)) : ON_FOOT;

/** What was made of this scene from its words alone. */
const imaginedOf = (
  reader: NoSerialize<Reader>,
  pages: readonly PageScene[],
  order: number,
): Tile[] =>
  reader?.of(pages, order).map(({ id, picture }) => ({
    id,
    kind: "words",
    name: "From the words",
    small: picture.mode === "literal" ? "as written" : "filled in",
    file: id,
    at: picture.createdAt,
  })) ?? [];

/** What there is of this place, the oldest first. A room from all sides is one. */
function tilesOf(press: NoSerialize<Press>, stage: Stage): Tile[] {
  const { place, scene } = stage;
  if (!press || !place) return [];
  const here = <T extends { placeId: string }>(all: readonly T[]) =>
    all.filter(({ placeId }) => placeId === place.id);
  const state = ({ stateId }: { stateId: string | null }, small: string) =>
    stateId === scene.stateId
      ? small
      : (place.states.find(({ id }) => id === stateId)?.name ?? "at first");
  const prints = here(press.shelf.prints);
  return [
    ...prints
      .filter(
        (print) =>
          !print.round ||
          prints.find(({ round }) => round === print.round) === print,
      )
      .map(
        (print): Tile => ({
          id: print.id,
          kind: print.round
            ? "round"
            : print.from === "photograph"
              ? "photograph"
              : "print",
          name: print.round
            ? "All sides"
            : print.from === "photograph"
              ? "Photograph"
              : takenBy(stage, print),
          small: state(
            print,
            print.round
              ? `${roundOf(press, print.round).length} views`
              : print.from === "photograph"
                ? "a real place"
                : hour(print.clock),
          ),
          file: print.file,
          at: print.madeAt,
        }),
      ),
    ...here(press.shelf.worlds).map(
      (world): Tile => ({
        id: world.id,
        kind: "world",
        name: "Walk in",
        small: state(world, world.draft ? "a draft" : "the fine one"),
        file: roundOf(press, world.round)[0]?.file ?? null,
        at: world.madeAt,
      }),
    ),
    ...here(press.shelf.jobs).map(
      (job): Tile => ({
        id: job.id,
        kind: "job",
        name:
          job.kind === "round"
            ? "All sides"
            : job.kind === "world"
              ? "Walk in"
              : job.kind === "lens"
                ? "Photograph"
                : takenBy(stage, job),
        small: job.fault ? "held up" : job.stopKey ? "stopping" : "under way",
        file: null,
        at: job.askedAt,
      }),
    ),
  ];
}

/** Take a picture from the row, and stand where it was taken. */
export function pick(ui: SetUi, press: NoSerialize<Press>, id: string): void {
  const { print, world } = underneath(press, id);
  const job = press?.shelf.jobs.find((one) => one.id === id);
  const photograph = print?.from === "photograph";
  const camera = print
    ? photograph
      ? print.camera
      : null
    : job?.kind === "view"
      ? job.taken[0]?.camera
      : ui.feet || ui.eyes
        ? null
        : ((world ?? job)?.taken[0]?.camera ??
          underneath(press, job?.of ?? null).print?.camera);
  if (camera) stepOut(ui, camera);
  if (ui.feet)
    ui.feet = { ...ui.feet, lens: photograph ? print.camera.fov : undefined };
  // A photograph is matched to the plan by the drawing that lies over it.
  ui.lines = photograph;
  ui.under = id;
  ui.docket = null;
  ui.asking = null;
  ui.wide = true;
}

/** What a finished job left on the row, if it is still there. */
export function leftBy(press: NoSerialize<Press>, job: Job): string | null {
  const id = job.kind === "lens" ? job.of : job.id;
  return (
    press?.shelf.prints.find((one) => one.id === id || one.id === `${id}.0`)
      ?.id ??
    press?.shelf.worlds.find((one) => one.id === id)?.id ??
    null
  );
}

/** For somebody looking at the plan: what is out at World Labs, and what has come. */
export const SetOut = component$<PrintProps>((props) => {
  const { ui, press } = props;
  void props.prints;
  const place = props.desk?.stage(ui.order)?.place?.id;
  const jobs = press?.shelf.jobs.filter((job) => job.placeId === place) ?? [];
  const news = press?.news;
  const come =
    news?.end === "done" &&
    news.job.placeId === place &&
    ui.looked !== news.job.id
      ? leftBy(press, news.job)
      : null;
  return (
    <div class="set-out" role="status">
      <span class="set-lot">
        {jobs.map((job) => (
          <button
            key={job.id}
            type="button"
            class="set-word-key focus-ring"
            onClick$={() => pick(ui, props.press, job.id)}
          >
            {jobSaid(job)}
            {job.fault ? ": held up" : "…"}
          </button>
        ))}
      </span>
      {come && (
        <button
          key="come"
          type="button"
          class="set-word-key focus-ring"
          onClick$={() => {
            ui.looked = props.press?.news?.job.id ?? null;
            pick(ui, props.press, come);
          }}
        >
          {doneSaid(news!.job)}. Look at it
        </button>
      )}
    </div>
  );
});

/** Everything there is to lay under the drawing, as prints on a picture desk. */
export const SetRail = component$<ReadProps>((props) => {
  const here = looking(props);
  const { ui } = props;
  void props.prints;
  void props.readings;
  if (!here?.stage.place) return null;
  const tiles = [
    ...tilesOf(props.press, here.stage),
    ...imaginedOf(props.reader, props.desk!.pages, ui.order),
  ].sort((a, b) => a.at - b.at);
  const { print } = underneath(props.press, ui.under);
  const chosen = tiles.find(
    ({ id }) =>
      id === ui.under ||
      (!!print?.round &&
        underneath(props.press, id).print?.round === print.round),
  )?.id;
  return (
    <div class="set-rail" role="group" aria-label="Pictures of this place">
      <button
        type="button"
        class="set-tile focus-ring"
        aria-pressed={!chosen}
        title="The drawing, from the same place"
        data-rest
        onClick$={() => {
          const { print } = underneath(props.press, ui.under);
          if (print) stepOut(ui, print.camera);
          ui.under = null;
        }}
      >
        <span class="set-tile__frame set-tile__frame--pen">
          <Glyph name="pen" size={26} />
        </span>
        <b>The drawing</b>
        <small>from the plan</small>
      </button>
      {tiles.map((tile) => (
        <button
          key={tile.id}
          type="button"
          class={["set-tile focus-ring", `set-tile--${tile.kind}`]}
          aria-pressed={tile.id === chosen}
          onClick$={() => pick(ui, props.press, tile.id)}
        >
          <span class="set-tile__frame">
            {tile.file && (
              <SetPicture
                active={props.active}
                press={tile.kind === "words" ? props.reader : props.press}
                file={tile.file}
              />
            )}
            {tile.kind === "world" && <Glyph name="feet" size={26} />}
          </span>
          <b>{tile.name}</b>
          <small>{tile.small}</small>
        </button>
      ))}
    </div>
  );
});
