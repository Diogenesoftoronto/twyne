import {
  component$,
  useContextProvider,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
} from "@qwik.dev/core";
import { nameOf, type Story } from "../../utils/story/model";
import type { StoryLens } from "../../utils/story/queries";
import { snapMinute } from "../../utils/story/scale";
import { dayOf, sayClock, sayDay } from "../../utils/story/time";
import { clockPeople, lawRows, strandLayout } from "../../utils/story/wall";
import { EmptyWall } from "../story/wall-empty";
import { WallFoot } from "../story/wall-foot";
import { WallRulers } from "../story/wall-rulers";
import {
  CastLine,
  CauseRows,
  KnowRows,
  lawHeights,
  LawRows,
  PeopleRows,
  SuspicionRows,
  ThreadRows,
} from "../story/wall-rows";
import { WallSlip } from "../story/wall-slip";
import {
  askLine,
  bookOf,
  byClock,
  clockOf,
  clockPlace,
  LENSES,
  movedWhen,
  readerPlace,
  rowPicks,
  sceneId,
  setTrial,
  shapeOf,
  shown,
  tryChange,
  WallContext,
  windowOf,
  type WallState,
} from "../story/wall-state";
import { WhereaboutRows } from "../story/wall-whereabouts";
import {
  lendTable,
  STORY_DESK,
  storyDesk,
  storyTable,
  type DeskNews,
} from "../story/story-desk";
import { Icon } from "../ui/icon";
import beside from "../story/story-beside.css?inline";
import parts from "../story/story-parts.css?inline";
import line from "../story/story-slip.css?inline";
import styles from "../story/story-wall.css?inline";
import type { RoomProps } from "./room-props";

/** Which way of looking shows a filed thing best. */
function lensFor(story: Story, id: string): StoryLens {
  const item = story.items.get(id);
  switch (item?.kind) {
    case "happening":
      return item.where && item.who?.length && item.when
        ? "whereabouts"
        : "causes";
    case "law":
      return "laws";
    case "fact":
      return "people";
    default:
      return "threads";
  }
}

/** A room opened from a mark, a query or the board opens on that very thing. */
function openAt(wall: WallState, focus: string): void {
  const table = storyTable();
  if (!table) return;
  const at = focus.indexOf("-");
  const kind = focus.slice(0, at);
  const id = focus.slice(at + 1);
  const story = table.story();
  if (kind === "item" && story.items.has(id)) {
    wall.lens = lensFor(story, id);
    wall.pick = `item:${id}`;
  } else if (kind === "query") {
    const query = table.queries().find((q) => q.id === id);
    if (!query) return;
    wall.lens = query.lens;
    wall.pick = `query:${id}`;
  } else if (kind === "question") {
    wall.lens = "suspicion";
    wall.pick = `question:${id}`;
  } else if (kind === "name") {
    wall.lens = "people";
    wall.pick = `name:${id}`;
  } else if (kind === "scene") {
    const scene = story.scenes[Number(id)];
    if (scene) wall.pick = `scene:${sceneId(scene)}`;
  } else return;
  wall.slip = true;
}

/** Take the scene out and set it down before another. */
function carryScene(wall: WallState, id: string, before: number): void {
  const now = shown(wall);
  if (!now) return;
  const { scenes } = now.story;
  const from = scenes.findIndex((s) => sceneId(s) === id);
  if (from < 0 || before < 0 || before > scenes.length) return;
  if (before === from || before === from + 1) return;
  const keys = scenes.map((s) => s.key);
  const [key] = keys.splice(from, 1);
  keys.splice(before > from ? before - 1 : before, 0, key);
  tryChange(wall, [{ do: "order", scenes: keys }]);
}

/** Try a thing at another minute, in another place, or both. */
function carryItem(
  wall: WallState,
  id: string,
  minute: number | null,
  where?: string,
): void {
  const now = shown(wall);
  const item = now?.story.items.get(id);
  if (!now || !item) return;
  const set = {
    ...(minute !== null && { when: movedWhen(now.story, item, minute) }),
    ...(where && { where }),
  };
  tryChange(wall, [{ do: "change", item: id, set }]);
}

const minuteNow = (wall: WallState, id: string): number | null => {
  const time = shown(wall)?.story.times.get(id);
  return time && Number.isFinite(time.lo) && Number.isFinite(time.hi)
    ? (time.lo + time.hi) / 2
    : null;
};

/**
 * The story wall. Two orders run along the head of it, what happened and how
 * it is told; every way of looking lays its rows under the one it goes by, on
 * the same sheet and to the same measure.
 */
export const StoryRoom = component$<RoomProps>((props) => {
  useStyles$(parts);
  useStyles$(line);
  useStyles$(beside);
  useStyles$(styles);
  const root = useSignal<HTMLElement>();
  const sheet = useSignal<HTMLElement>();
  const wall = useStore<WallState>(
    {
      rev: 0,
      lens: "threads",
      pick: null,
      tell: null,
      lit: null,
      band: undefined,
      part: undefined,
      width: 0,
      narrow: false,
      scroll: 0,
      view: 0,
      reader: null,
      minute: null,
      people: null,
      person: null,
      everybody: false,
      gap: null,
      readout: "",
      readX: 0,
      readY: 0,
      trial: undefined,
      named: "",
      dropped: undefined,
      slip: false,
      line: "",
      lineKind: "happening",
      lineMinute: null,
      lineAsks: 0,
    },
    { deep: false },
  );
  useContextProvider(WallContext, wall);

  // The story moves under the wall, and the whole book is on it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (!track(() => props.active)) return;
    const hear = (event: Event) => {
      if ((event as CustomEvent<DeskNews>).detail !== "caret") wall.rev++;
    };
    window.addEventListener(STORY_DESK, hear);
    void storyDesk()?.readAll();
    wall.rev++;
    cleanup(() => {
      window.removeEventListener(STORY_DESK, hear);
      storyDesk()?.light([]);
    });
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => props.request);
    // Other chapters may hold what was asked for.
    const whole = track(() => wall.rev) && storyTable()?.whole;
    if (
      props.focus &&
      whole &&
      root.value?.dataset.opened !== String(props.request)
    ) {
      root.value!.dataset.opened = String(props.request);
      openAt(wall, props.focus);
    }
  });

  // An example hung on the wall is taken down with it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    cleanup(() => lendTable(null));
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const paper = track(sheet);
    if (!paper || !track(() => props.active)) return;
    const measure = () => {
      const rem = parseFloat(
        getComputedStyle(document.documentElement).fontSize,
      );
      wall.narrow = paper.clientWidth < 620;
      const gutter = wall.narrow
        ? 14
        : parseFloat(getComputedStyle(paper).getPropertyValue("--gutter")) *
          rem;
      wall.width = Math.max(
        0,
        Math.floor(paper.clientWidth - gutter - (wall.narrow ? 14 : 28)),
      );
      wall.view = paper.clientHeight;
    };
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (
          Math.abs(wall.scroll - paper.scrollTop) > 120 ||
          paper.scrollTop < 120
        )
          wall.scroll = paper.scrollTop;
      });
    };
    const watch = new ResizeObserver(measure);
    watch.observe(paper);
    measure();
    paper.addEventListener("scroll", onScroll, { passive: true });
    cleanup(() => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      paper.removeEventListener("scroll", onScroll);
    });
  });

  // One listener of each kind serves every mark on the wall.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const frame = track(root);
    if (!frame || !track(() => props.active)) return;
    const near = <T extends string>(event: Event, name: T) =>
      (event.target as Element | null)?.closest?.<HTMLElement>(
        `[data-${name}]`,
      ) ?? null;
    const xOn = (clientX: number) => {
      const field = frame.querySelector(".wall-field");
      return field ? clientX - field.getBoundingClientRect().left : 0;
    };

    /* ── Under the pointer ─────────────────────────────────────────────── */
    let restX = -1;
    let restY = -1;
    const onOver = (event: PointerEvent) => {
      // A mark that slides under a resting pointer is not being pointed at.
      const still = event.clientX === restX && event.clientY === restY;
      restX = event.clientX;
      restY = event.clientY;
      if (still || carried?.live || event.pointerType === "touch") return;
      const lit = near(event, "lit")?.dataset.lit ?? null;
      if (lit !== wall.lit) wall.lit = lit;
    };
    const onOut = () => {
      if (!carried?.live) wall.lit = null;
    };

    /* ── Carrying ──────────────────────────────────────────────────────── */
    let carried: {
      what: string;
      x: number;
      y: number;
      live: boolean;
      /** The minute it stood at, and what was already being tried, when it was taken up. */
      was: number | null;
      trial: WallState["trial"];
      named: string;
      hand: Pick<WallState, "minute" | "reader">;
    } | null = null;
    let settled = 0;
    let step = 0;
    const read = (text: string, event: PointerEvent) => {
      wall.readout = text;
      wall.readX = event.clientX;
      wall.readY = event.clientY;
    };
    const carry = (event: PointerEvent) => {
      const now = shown(wall);
      if (!carried || !now) return;
      const { base, story } = now;
      const x = xOn(event.clientX);
      const at = carried.what.indexOf(":");
      const kind = at < 0 ? carried.what : carried.what.slice(0, at);
      const id = at < 0 ? "" : carried.what.slice(at + 1);
      if (kind === "scene") {
        const book = bookOf(wall, story);
        const cell = book.cells.findIndex((c) => x < (c.x0 + c.x1) / 2);
        wall.gap = cell < 0 ? book.cells.length : cell;
        return read("Let go to try it here", event);
      }
      if (kind === "hand" && !byClock(wall.lens)) {
        const book = bookOf(wall, story);
        wall.reader = x >= book.width - 3 ? null : Math.max(0, book.at(x));
        return;
      }
      const clock = clockOf(wall, base);
      const band = clock.bandAt(x);
      if (!band) return;
      if (kind === "hand") {
        wall.minute = snapMinute(clock.at(x), band);
        return;
      }
      // Carried straight up or down, it changes its place and keeps its hour.
      const { was } = carried;
      const upright =
        kind === "knot" && Math.abs(event.clientX - carried.x) < 8;
      const minute =
        was === null
          ? snapMinute(clock.at(x), band)
          : upright
            ? null
            : snapMinute(was + clock.at(x) - clock.at(xOn(carried.x)), band);
      let where: string | undefined;
      if (kind === "knot")
        for (const stave of frame.querySelectorAll<HTMLElement>(
          "[data-place]",
        )) {
          const box = stave.getBoundingClientRect();
          if (event.clientY >= box.top && event.clientY < box.bottom)
            where = stave.dataset.place;
        }
      wall.trial = carried.trial;
      wall.named = carried.named;
      carryItem(wall, id, minute, where);
      const { day1 } = story.file;
      const hour = minute ?? was!;
      read(
        [
          band.kind === "hours" ? sayClock(hour) : "",
          sayDay(dayOf(hour), day1, true),
          where && where !== base.items.get(id)?.where
            ? nameOf(story, where)
            : "",
        ]
          .filter(Boolean)
          .join(", "),
        event,
      );
    };
    const drop = (event: Event, kept: boolean) => {
      const was = carried;
      carried = null;
      cancelAnimationFrame(step);
      delete frame.dataset.carrying;
      wall.readout = "";
      if (!was?.live) return;
      settled = event.timeStamp;
      const [kind, ...rest] = was.what.split(":");
      if (kind === "scene") {
        const { gap } = wall;
        wall.gap = null;
        if (kept && gap !== null) carryScene(wall, rest.join(":"), gap);
        return;
      }
      if (kind === "hand") {
        if (!kept) Object.assign(wall, was.hand);
        return;
      }
      if (!kept) {
        wall.named = was.named;
        return setTrial(wall, was.trial ?? null);
      }
      wall.pick = `item:${rest.join(":")}`;
      wall.slip = true;
    };
    const onDown = (event: PointerEvent) => {
      const held = near(event, "drag");
      if (!held || event.button || storyTable()?.readOnly) return;
      carried = {
        what: held.dataset.drag!,
        x: event.clientX,
        y: event.clientY,
        live: held.dataset.drag === "hand",
        was: minuteNow(wall, held.dataset.drag!.replace(/^\w+:/, "")),
        trial: wall.trial,
        named: wall.named,
        hand: { minute: wall.minute, reader: wall.reader },
      };
      if (carried.live) {
        frame.dataset.carrying = "hand";
        frame.setPointerCapture(event.pointerId);
      }
    };
    const onMove = (event: PointerEvent) => {
      restX = event.clientX;
      restY = event.clientY;
      if (!carried) return;
      if (!carried.live) {
        if (
          Math.hypot(event.clientX - carried.x, event.clientY - carried.y) < 5
        )
          return;
        carried.live = true;
        frame.dataset.carrying = carried.what.split(":")[0];
        frame.setPointerCapture(event.pointerId);
      }
      event.preventDefault();
      cancelAnimationFrame(step);
      step = requestAnimationFrame(() => carry(event));
    };
    const onUp = (event: PointerEvent) => {
      if (carried?.live) carry(event);
      drop(event, true);
    };
    const onCancel = (event: PointerEvent) => drop(event, false);

    /* ── Pressing ──────────────────────────────────────────────────────── */
    const onClick = (event: MouseEvent) => {
      // The press that ends a carry is not a press on anything.
      if (settled && event.timeStamp - settled < 80) return;
      const band = near(event, "band")?.dataset.band;
      if (band) {
        wall.band = wall.band === band ? undefined : band;
        return;
      }
      const part = near(event, "part")?.dataset.part;
      if (part) {
        wall.part = wall.part === Number(part) ? undefined : Number(part);
        return;
      }
      const lens = near(event, "lens")?.dataset.lens as StoryLens | undefined;
      if (lens) {
        wall.lens = lens;
        if (wall.pick?.startsWith("query:")) wall.pick = null;
        return;
      }
      const picked = near(event, "pick");
      if (picked?.dataset.pick) {
        wall.pick = picked.dataset.pick;
        wall.tell = near(event, "tell")?.dataset.tell ?? null;
        wall.slip = true;
        return;
      }
      // An hour with nothing at it asks what happened then.
      const now = shown(wall);
      if (!now || now.table.readOnly) return;
      if ((event.target as Element).closest(".wall-clock")) {
        const clock = clockOf(wall, now.base);
        const spot = clock.bandAt(xOn(event.clientX));
        if (spot)
          askLine(
            wall,
            "happening",
            snapMinute(clock.at(xOn(event.clientX)), spot),
          );
      }
    };

    /* ── Keys ──────────────────────────────────────────────────────────── */
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = target.matches(
        "input, textarea, select, [contenteditable]",
      );
      const { key } = event;
      if (
        (event.ctrlKey || event.metaKey) &&
        key.toLowerCase() === "z" &&
        !typing
      ) {
        event.preventDefault();
        event.stopPropagation();
        void (event.shiftKey ? storyTable()?.redo() : storyTable()?.undo());
        return;
      }
      if (typing) return;
      const lens = target.closest<HTMLElement>("[data-lens]");
      if (lens && (key === "ArrowLeft" || key === "ArrowRight")) {
        event.preventDefault();
        const at = LENSES.findIndex((l) => l.id === wall.lens);
        const next =
          LENSES[
            (at + (key === "ArrowRight" ? 1 : -1) + LENSES.length) %
              LENSES.length
          ];
        wall.lens = next.id;
        requestAnimationFrame(() =>
          frame.querySelector<HTMLElement>(`[data-lens="${next.id}"]`)?.focus(),
        );
        return;
      }
      const group = target.closest<HTMLElement>("[data-group]")?.dataset.group;
      const now = shown(wall);
      if (!group || !now) return;
      const { story, base } = now;
      const forward = key === "ArrowRight" || key === "ArrowDown";
      const arrow = forward || key === "ArrowLeft" || key === "ArrowUp";
      const pace = event.shiftKey ? 60 : 5;

      if (group === "hand") {
        if (!arrow && key !== "Home" && key !== "End") return;
        event.preventDefault();
        if (byClock(wall.lens)) {
          const clock = clockOf(wall, base);
          const at =
            key === "Home"
              ? clock.at(0)
              : key === "End"
                ? clock.at(clock.width)
                : clockPlace(wall, story, clock) + (forward ? pace : -pace);
          wall.minute = Math.round(at / 5) * 5;
          return;
        }
        const at = readerPlace(wall, story);
        const starts = [...story.scenes.map((s) => s.start), story.words];
        const next =
          key === "Home"
            ? 0
            : key === "End"
              ? story.words
              : forward
                ? (starts.find((s) => s > at + 1) ?? story.words)
                : ([...starts].reverse().find((s) => s < at - 1) ?? 0);
        wall.reader = next >= story.words ? null : next;
        return;
      }

      const knots =
        group === "knots"
          ? strandLayout(
              story,
              clockOf(wall, base),
              wall.people ??
                clockPeople(story, now.queries, wall.narrow ? 4 : 6),
            )
          : null;
      const order = knots
        ? [...knots.knots].sort((a, b) => a.x - b.x).map((k) => `knot:${k.key}`)
        : group === "clock"
          ? story.order.map((id) => `item:${id}`)
          : group === "book"
            ? story.scenes.map((s) => `scene:${sceneId(s)}`)
            : rowPicks(wall);
      if (!order.length) return;
      const own = order.indexOf(wall.lit ?? "");
      const at = own >= 0 ? own : order.indexOf(wall.pick ?? "");

      if (arrow && event.altKey) {
        event.preventDefault();
        if (at < 0) return;
        if (group === "book") {
          carryScene(wall, order[at].slice(6), forward ? at + 2 : at - 1);
          return;
        }
        const knot = knots?.knots.find((k) => `knot:${k.key}` === order[at]);
        if (knot?.placement.source === "scene") return;
        const id = knot ? knot.placement.id : order[at].slice(5);
        if (group === "rows" || !story.items.has(id)) return;
        if (knot && (key === "ArrowUp" || key === "ArrowDown")) {
          const places = knots!.bands.map((b) => b.place);
          const next =
            places[places.indexOf(knot.placement.place) + (forward ? 1 : -1)];
          if (next) {
            carryItem(wall, id, null, next);
            wall.lit = `knot:${knot.placement.person}:${id}:${next}`;
          }
          return;
        }
        const minute = minuteNow(wall, id);
        if (minute !== null)
          carryItem(wall, id, minute + (forward ? pace : -pace));
        return;
      }
      if (arrow || key === "Home" || key === "End") {
        event.preventDefault();
        const next =
          key === "Home"
            ? 0
            : key === "End"
              ? order.length - 1
              : at < 0
                ? 0
                : Math.max(
                    0,
                    Math.min(order.length - 1, at + (forward ? 1 : -1)),
                  );
        wall.lit = order[next];
        if (group === "rows" && sheet.value) {
          const shape = shapeOf(wall.narrow);
          const head =
            sheet.value.querySelector(".wall-head")?.clientHeight ?? 0;
          const view = sheet.value.clientHeight - head - 24;
          if (wall.lens === "suspicion")
            frame
              .querySelector(
                `#wall-row-${CSS.escape(order[next].split(":")[1])}`,
              )
              ?.scrollIntoView({ block: "center" });
          else {
            const { tops, total } = windowOf(
              wall.lens === "laws"
                ? lawHeights(
                    wall,
                    lawRows(story, now.queries).map((r) => r.law),
                  )
                : order.map(() => shape.row),
              wall,
            );
            const [top, end] = [tops[next], tops[next + 1] ?? total];
            if (top < sheet.value.scrollTop) sheet.value.scrollTop = top;
            else if (end > sheet.value.scrollTop + view)
              sheet.value.scrollTop = end - view;
          }
        }
        return;
      }
      if ((key === "Enter" || key === " ") && at >= 0) {
        event.preventDefault();
        const knot = knots?.knots.find((k) => `knot:${k.key}` === order[at]);
        if (knot?.placement.source === "scene") {
          const scene = story.scenes.find((s) => s.key === knot.placement.id);
          if (scene) wall.pick = `scene:${sceneId(scene)}`;
        } else wall.pick = knot ? `item:${knot.placement.id}` : order[at];
        wall.tell = null;
        wall.slip = true;
      }
    };

    // Escape takes one step back at a time, before the frame hears of it.
    const onEscape = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== "Escape") return;
      if (carried?.live) {
        event.preventDefault();
        event.stopPropagation();
        return drop(event, false);
      }
      if (!frame.contains(target)) return;
      if (
        target.closest(
          '.story-word__field, [role="combobox"], [role="dialog"], [role="menu"], select',
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (target.matches("input, textarea")) {
        const field = target as HTMLInputElement;
        if (field.classList.contains("wall-foot__line")) {
          if (wall.line) {
            wall.line = field.value = "";
            return;
          }
        } else field.value = field.dataset.was ?? field.value;
        frame.focus({ preventScroll: true });
      } else if (wall.slip && wall.narrow) wall.slip = false;
      else if (wall.trial) setTrial(wall, null);
      else if (wall.pick) {
        wall.pick = null;
        wall.tell = null;
      } else void props.onLeave$();
    };
    window.addEventListener("keydown", onEscape, true);

    // What was pressed may be gone a moment later, and the keys with it.
    const watch = new MutationObserver(() => {
      if (document.activeElement !== document.body) return;
      const slip = frame.querySelector<HTMLElement>(".wall-slip__in");
      (slip?.offsetParent ? slip : frame).focus({ preventScroll: true });
    });
    watch.observe(frame, { childList: true, subtree: true });

    frame.addEventListener("pointerover", onOver);
    frame.addEventListener("pointerleave", onOut);
    frame.addEventListener("pointerdown", onDown);
    frame.addEventListener("pointermove", onMove);
    frame.addEventListener("pointerup", onUp);
    frame.addEventListener("pointercancel", onCancel);
    frame.addEventListener("click", onClick);
    frame.addEventListener("keydown", onKey);
    cleanup(() => {
      cancelAnimationFrame(step);
      watch.disconnect();
      window.removeEventListener("keydown", onEscape, true);
      frame.removeEventListener("pointerover", onOver);
      frame.removeEventListener("pointerleave", onOut);
      frame.removeEventListener("pointerdown", onDown);
      frame.removeEventListener("pointermove", onMove);
      frame.removeEventListener("pointerup", onUp);
      frame.removeEventListener("pointercancel", onCancel);
      frame.removeEventListener("click", onClick);
      frame.removeEventListener("keydown", onKey);
    });
  });

  const now = shown(wall);
  const table = now?.table;
  const steps = table?.steps() ?? {};
  const example = !!table && table !== storyDesk();
  const empty = !!table && !table.filed() && !wall.trial;
  const counts = new Map<StoryLens, number>();
  for (const q of now?.queries ?? [])
    if (!q.meant) counts.set(q.lens, (counts.get(q.lens) ?? 0) + 1);

  return (
    <div
      ref={root}
      tabIndex={-1}
      class={[
        "story-room",
        wall.narrow ? "is-narrow" : "",
        wall.trial ? "is-trying" : "",
      ]}
    >
      <div class="wall-lenses">
        <div role="tablist" aria-label="Ways to look at the wall">
          {LENSES.map((lens) => {
            const on = lens.id === wall.lens;
            const count = counts.get(lens.id) ?? 0;
            return (
              <button
                key={lens.id}
                type="button"
                role="tab"
                id={`wall-lens-${lens.id}`}
                class="wall-lens"
                aria-selected={on}
                aria-controls="wall-sheet"
                tabIndex={on ? 0 : -1}
                data-lens={lens.id}
                title={`${lens.hint}${count ? `. ${count} ${count > 1 ? "queries" : "query"}` : ""}`}
                aria-label={`${lens.name}${count ? `, ${count} ${count > 1 ? "queries" : "query"}` : ""}`}
              >
                {lens.name}
                {count > 0 && <sup>{count}</sup>}
              </button>
            );
          })}
        </div>
        <span class="wall-steps">
          <button
            type="button"
            class="story-tool"
            disabled={!steps.undo}
            title={steps.undo ? `Undo: ${steps.undo}` : "Nothing to undo"}
            aria-label={steps.undo ? `Undo: ${steps.undo}` : "Nothing to undo"}
            onClick$={() => storyTable()?.undo()}
          >
            <Icon name="undo" size={16} />
          </button>
          <button
            type="button"
            class="story-tool"
            disabled={!steps.redo}
            title={
              steps.redo ? `Do it again: ${steps.redo}` : "Nothing to do again"
            }
            aria-label={
              steps.redo ? `Do it again: ${steps.redo}` : "Nothing to do again"
            }
            onClick$={() => storyTable()?.redo()}
          >
            <Icon name="redo" size={16} />
          </button>
        </span>
      </div>

      <div
        ref={sheet}
        id="wall-sheet"
        class="wall-sheet"
        role="tabpanel"
        aria-labelledby={`wall-lens-${wall.lens}`}
      >
        {example && (
          <p class="wall-example">
            <b>The Low Causeway</b>, an example to take apart. Drag things, try
            things; nothing here touches your piece.
            <button
              type="button"
              class="btn-paper"
              onClick$={() => {
                setTrial(wall, null);
                wall.dropped = undefined;
                wall.pick = null;
                lendTable(null);
              }}
            >
              Put it away
            </button>
          </p>
        )}
        {table ? (
          <>
            <WallRulers />
            <div class="wall-body" key={wall.lens}>
              {empty ? (
                <EmptyWall />
              ) : (
                <>
                  {(wall.lens === "whereabouts" || wall.lens === "knows") && (
                    <CastLine many={wall.lens === "whereabouts"} />
                  )}
                  {wall.lens === "threads" && <ThreadRows />}
                  {wall.lens === "whereabouts" && <WhereaboutRows />}
                  {wall.lens === "knows" && <KnowRows />}
                  {wall.lens === "suspicion" && <SuspicionRows />}
                  {wall.lens === "causes" && <CauseRows />}
                  {wall.lens === "laws" && <LawRows />}
                  {wall.lens === "people" && <PeopleRows />}
                </>
              )}
            </div>
          </>
        ) : (
          <p class="wall-nothing">
            {props.readOnly
              ? "The story wall stays with the writer of this piece."
              : "Hanging the wall…"}
          </p>
        )}
      </div>

      <WallFoot />
      <WallSlip />
      {wall.readout && (
        <span
          class="wall-readout"
          aria-hidden="true"
          style={{
            transform: `translate(${wall.readX + 14}px, ${wall.readY - 34}px)`,
          }}
        >
          {wall.readout}
        </span>
      )}
      <span class="sr-only" role="status">
        {wall.trial
          ? `Trying: ${wall.trial.name}. ${now?.tried?.raised.length ?? 0} new queries, ${now?.tried?.passages.length ?? 0} passages that say otherwise`
          : ""}
      </span>
    </div>
  );
});
