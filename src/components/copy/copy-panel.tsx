import {
  $,
  component$,
  sync$,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
} from "@qwik.dev/core";
import {
  corrector,
  DIALECTS,
  PASSES,
  type Dialect,
  type Pass,
} from "../../../packages/corrector/src";
import { around } from "../../utils/copy-desk/edits";
import { DIALECT_WORDS } from "../../utils/copy-desk/english";
import {
  isSure,
  isTurnedTo,
  proofLines,
  wordsOf,
  type DeskNote,
  type ProofLine,
  type Turn,
} from "../../utils/copy-desk/notes";
import {
  isWhole,
  PASS_WORDS,
  PENCIL_PASSES,
  PENCILS,
  type Pencil,
} from "../../utils/copy-desk/signs";
import { onScale } from "../../utils/copy-desk/strip";
import { loadModelBriefForFolio } from "../../utils/model-context";
import { Icon } from "../ui/icon";
import { SiteSelect } from "../ui/site-select";
import { copyDesk, type Receipt } from "./copy-desk";
import styles from "./copy-panel.css?inline";
import { some, useCopyNews } from "./copy-news";
import { Decide } from "./decide";
import { GalleyStrip } from "./galley-strip";
import { marked, Sign } from "./marks";
import marks from "./marks.css?inline";
import { TypeCase } from "./type-case";

/** Lines drawn at first, and with every further look down the list. */
const PORTION = 40;

const PENCIL_WORDS: Record<Pencil, { name: string; hint: string }> = {
  red: { name: "Put right", hint: "What is wrong: slips, grammar, points" },
  blue: {
    name: "Weigh",
    hint: "What may be better: length, words, voice, house style",
  },
};

type Wish = { manner: number; warmth: number; sight: number };

/**
 * The copy desk on the board: the piece as one strip, a pencil with two ends,
 * and the proof with its marks. Everything on it is read on this device.
 */
export const CopyPanel = component$<{ active: boolean; readOnly: boolean }>(
  (props) => {
    useStyles$(marks);
    useStyles$(styles);
    const news = useCopyNews(["notes", "here"]);
    const list = useSignal<HTMLElement>();
    const state = useStore<{
      turn: Turn;
      shown: number;
      wish: Wish | null;
      wishWords: string;
    }>({
      turn: { pencil: "red", pass: null },
      shown: PORTION,
      wish: null,
      wishWords: "",
    });

    // The marks in the text follow what the board is turned to.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      const active = track(() => props.active);
      const { pencil, pass } = track(() => state.turn);
      track(news);
      copyDesk()?.turnTo(active ? { pencil, pass } : null);
      cleanup(() => copyDesk()?.turnTo(null));
    });

    // A mark pressed in the text is looked up on the proof.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      track(news);
      const desk = copyDesk();
      const note = desk?.note(desk.here);
      if (!note || !props.active) return;
      if (!isTurnedTo(state.turn, note))
        state.turn = { pencil: note.pencil, pass: null };
      requestAnimationFrame(() => {
        const line = list.value?.querySelector(".proof-line.is-here");
        line?.scrollIntoView({ block: "nearest" });
      });
    });

    // How the dossier wants it to sound, placed on the same scales as the text.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(async ({ track }) => {
      track(() => news.value > 0);
      const desk = copyDesk();
      if (!props.active || !desk || state.wishWords) return;
      const brief = await loadModelBriefForFolio(desk.folioId);
      const tone = brief?.answers.tone?.replace(/\s+/g, " ").trim();
      if (!tone) return;
      const wish = await placeOf(tone, desk.dialect);
      if (wish) {
        state.wish = wish;
        state.wishWords = tone.length > 60 ? `${tone.slice(0, 57)}…` : tone;
      }
    });

    /** Turn the pencil, or take one of its passes. */
    const turnOver = $((pencil: Pencil, pass: Pass | null) => {
      state.turn = { pencil, pass };
      state.shown = PORTION;
      const desk = copyDesk();
      const note = desk?.note(desk.here);
      if (note && !isTurnedTo({ pencil, pass }, note))
        desk?.lookAt(null, false);
    });

    /** Keep the keyboard on the line looked at, once it is drawn. */
    const follow = $(() => {
      const on = (tries: number) => {
        const line = list.value?.querySelector<HTMLElement>(
          ".proof-line.is-here .proof-line__words",
        );
        if (line) line.focus({ preventScroll: true });
        else if (tries) requestAnimationFrame(() => on(tries - 1));
      };
      requestAnimationFrame(() => on(12));
    });

    /** What a key on the proof does, whether it is pressed or typed. */
    const act = $(async (what: string, id: number, which = 0) => {
      const desk = copyDesk();
      const note = desk?.note(id);
      if (!desk || !note) return;
      const same = proofLines(desk.notes).find(({ notes }) =>
        notes.some((one) => one.id === id),
      );
      if (what === "take") desk.take([id], which);
      else if (what === "all")
        desk.take(same?.notes.map((one) => one.id) ?? [id], which);
      else if (what === "stand") await desk.stand(id);
      else if (what === "keep") await desk.keepWord(note);
    });

    const press = $((event: MouseEvent, el: HTMLElement) => {
      const target = event.target as Element;
      const line = target.closest<HTMLElement>("[data-note]");
      if (!line || !el.contains(line)) return;
      const id = Number(line.dataset.note);
      const key = target.closest<HTMLElement>("[data-do]");
      if (key) return act(key.dataset.do!, id, Number(key.dataset.which ?? 0));
      if (target.closest(".decide")) return;
      const desk = copyDesk();
      // Pressed again, a line found in several places shows the next of them.
      const here = desk?.here;
      const all = proofLines(desk?.inTurn() ?? []).find(({ notes }) =>
        notes.some((one) => one.id === id),
      )?.notes;
      const at = all?.findIndex((one) => one.id === here) ?? -1;
      desk?.lookAt(all && at >= 0 ? all[(at + 1) % all.length].id : id);
    });

    const type = $(async (event: KeyboardEvent) => {
      const desk = copyDesk();
      if (!desk || event.ctrlKey || event.metaKey || event.altKey) return;
      const { key } = event;
      const { here } = desk;
      const by = /^(ArrowDown|j)$/.test(key)
        ? 1
        : /^(ArrowUp|k)$/.test(key)
          ? -1
          : 0;
      if (by) desk.step(by);
      else if (here === null) return;
      else if (key === "Escape") return desk.enter(here);
      else if (key === "Enter") {
        // On a key of its own, Enter presses that key.
        if ((event.target as Element).closest("[data-do], summary")) return;
        await act("take", here);
      } else if (/^[1-9]$/.test(key)) await act("take", here, Number(key) - 1);
      else if (key === "s") await act("stand", here);
      else if (key === "m") await act("keep", here);
      else return;
      void follow();
    });

    // More of a long proof is drawn as it is scrolled to.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      track(() => state.shown);
      track(news);
      const end = list.value?.querySelector(".proof-more");
      if (!end) return;
      const watch = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting))
            state.shown += PORTION;
        },
        { root: list.value, rootMargin: "600px" },
      );
      watch.observe(end);
      cleanup(() => watch.disconnect());
    });

    void news.value;
    // Taken out of the desk before they are drawn: Qwik takes what is read off
    // a plain object inside JSX to stay as it is.
    const desk = copyDesk();
    const here = desk?.here ?? null;
    const receipt = desk?.receipt;
    const counted = desk?.state === "read";
    const { turn } = state;
    const notes = desk?.notes ?? [];
    const lines = proofLines(notes.filter((note) => isTurnedTo(turn, note)));
    const sure = notes.filter((note) => isTurnedTo(turn, note) && isSure(note));
    const tally = (pass: Pass) =>
      notes.reduce((n, note) => n + (note.pass === pass ? 1 : 0), 0);

    return (
      <section class="copy-panel" aria-label="Copy desk">
        <GalleyStrip
          pencil={turn.pencil}
          wish={state.wish}
          wishWords={state.wishWords}
        />

        <div class="copy-pencil" role="radiogroup" aria-label="Which pencil">
          {PENCILS.map((pencil) => {
            const count = notes.reduce(
              (n, note) => n + (note.pencil === pencil ? 1 : 0),
              0,
            );
            return (
              <button
                key={pencil}
                type="button"
                role="radio"
                aria-checked={turn.pencil === pencil}
                data-pencil={pencil}
                class="copy-pencil__half"
                title={PENCIL_WORDS[pencil].hint}
                onClick$={() => turnOver(pencil, null)}
              >
                <span class="copy-pencil__point" aria-hidden="true" />
                <span class="copy-pencil__barrel">
                  <b>{PENCIL_WORDS[pencil].name}</b>
                  <i>{counted || count ? count : ""}</i>
                </span>
              </button>
            );
          })}
        </div>

        <div class="copy-passes" data-pencil={turn.pencil}>
          {PASSES.filter((pass) =>
            PENCIL_PASSES[turn.pencil].includes(pass),
          ).map((pass) => {
            const count = tally(pass);
            return (
              <button
                key={pass}
                type="button"
                class="copy-pass"
                aria-pressed={turn.pass === pass}
                disabled={!count && turn.pass !== pass}
                title={PASS_WORDS[pass].hint}
                onClick$={() =>
                  turnOver(turn.pencil, turn.pass === pass ? null : pass)
                }
              >
                {PASS_WORDS[pass].name}
                {count > 0 && <i>{count}</i>}
              </button>
            );
          })}
          {!props.readOnly && sure.length > 1 && (
            <button
              type="button"
              class="copy-sure"
              title={`Put right the ${sure.length} that leave no doubt. One undo takes them all back.`}
              onClick$={() => {
                const live = copyDesk();
                live?.take(
                  live
                    .inTurn()
                    .filter(isSure)
                    .map(({ id }) => id),
                );
              }}
            >
              <Icon name="checklist" size={16} />
              {sure.length} sure
            </button>
          )}
        </div>

        <ol
          ref={list}
          class="proof"
          data-pencil={turn.pencil}
          aria-label={`${PENCIL_WORDS[turn.pencil].name}: ${lines.length}`}
          onClick$={press}
          onKeyDown$={[
            sync$((event: KeyboardEvent) => {
              const plain = !(event.ctrlKey || event.metaKey || event.altKey);
              if (plain && /^(Arrow(Up|Down)|j|k|s|m|[1-9])$/.test(event.key))
                event.preventDefault();
              const target = event.target as Element;
              if (
                plain &&
                event.key === "Enter" &&
                target.closest(".proof-line.is-here .proof-line__words")
              )
                event.preventDefault();
            }),
            type,
          ]}
        >
          {some(lines.slice(0, state.shown))?.map((line) => (
            <Line
              key={line.key}
              line={line}
              here={here}
              readOnly={props.readOnly}
            />
          ))}
          {lines.length > state.shown && (
            <li class="proof-more" key="more">
              {lines.length - state.shown} more
            </li>
          )}
          {!lines.length && <Quiet key="quiet" turn={turn} />}
        </ol>

        {receipt && (
          <Slip did={receipt.did} about={receipt.about} title={receipt.title} />
        )}
        <TypeCase active={props.active} readOnly={props.readOnly} />
      </section>
    );
  },
);

/** One line of the proof, opened when it is the one looked at. */
const Line = component$<{
  line: ProofLine;
  here: number | null;
  readOnly: boolean;
}>(({ line, here, readOnly }) => {
  const { notes } = line;
  const at = notes.findIndex(({ id }) => id === here);
  const open = at >= 0;
  const note = notes[Math.max(0, at)];
  const [fix] = note.fixes;
  return (
    <li
      class={["proof-line", open ? "is-here" : ""]}
      data-note={note.id}
      aria-current={open}
    >
      <div class="proof-line__margin">
        <Sign note={note} />
        {notes.length > 1 && (
          <span
            class="proof-line__times"
            title={
              open
                ? `${at + 1} of ${notes.length}: press the line for the next`
                : `In ${notes.length} places`
            }
          >
            {open ? `${at + 1} of ${notes.length}` : `×${notes.length}`}
          </span>
        )}
      </div>
      <div class="proof-line__body">
        <button
          type="button"
          class={[
            "proof-words proof-line__words",
            open || isLong(note) ? "" : "is-single",
          ]}
          aria-label={sayLine(note)}
        >
          <Words note={note} open={open} />
        </button>
        {open && (
          <Decide note={note} places={notes.length} readOnly={readOnly} />
        )}
      </div>
      {!open && !readOnly && fix !== undefined && (
        <button
          type="button"
          class="proof-line__take"
          data-do="take"
          title={fix ? `Set “${fix}”` : "Take it out"}
          aria-label={fix ? `Set ${fix}` : "Take it out"}
        >
          <Icon name="check" size={16} />
        </button>
      )}
    </li>
  );
});

/** Marked words that need more than one line to be read. */
const isLong = (note: DeskNote) =>
  wordsOf(note).length + (note.fixes[0]?.length ?? 0) > 48;

/** The writer's words, with the marks on the ones that are meant. */
const Words = ({ note, open }: { note: DeskNote; open: boolean }) => {
  const whole = isWhole(note.code);
  // Enough to know the place by; the line looked at shows its sentence.
  const { before, after } = around(
    note.text,
    note.at,
    note.end,
    open ? 60 : 17,
    open ? 60 : isLong(note) ? 17 : 90,
  );
  const words = wordsOf(note);
  const [fix] = note.fixes;
  return (
    <>
      {!whole && before}
      <span class={fix === undefined ? "proof-asked" : "proof-meant"}>
        {fix === undefined
          ? whole && words.length > 150
            ? `${words.slice(0, 150).replace(/\s+\S*$/, "")} …`
            : words
          : marked(words, fix)}
      </span>
      {!whole && after}
    </>
  );
};

const sayLine = (note: DeskNote): string => {
  const words = wordsOf(note).trim();
  const [fix] = note.fixes;
  const what =
    fix === undefined ? "" : fix ? `, change to ${fix}` : ", take it out";
  return `${note.title}: ${words || "here"}${what}`;
};

/** What was just decided, and how to take it further or back. */
const Slip = component$<Pick<Receipt, "did" | "about" | "title">>((props) => {
  const { did, about, title } = props;
  const lead = {
    taken: /^\d+$/.test(about) ? `${about} put right` : "Set",
    stood: "Stands",
    group: `Stands in ${about} places`,
    kind: "No more of these here",
    kept: "Kept",
  }[did];
  return (
    <div class="copy-receipt press-arrive" role="status">
      <span class="copy-receipt__what">
        <b>{lead}</b>
        {(did === "stood" ||
          did === "kept" ||
          (did === "taken" && !/^\d+$/.test(about))) && <q>{about || "out"}</q>}
        {did === "kind" && <q>{title}</q>}
      </span>
      {did === "stood" && (
        <button
          type="button"
          title="Let everything like it stand in this piece"
          onClick$={() => {
            const desk = copyDesk();
            if (desk?.receipt) return desk.standAll(desk.receipt);
          }}
        >
          all like it
        </button>
      )}
      {(did === "stood" || did === "group") && (
        <button
          type="button"
          title={`No more notes of this kind in this piece: ${title}. It goes into the Charter, for the room to see.`}
          onClick$={() => {
            const desk = copyDesk();
            if (desk?.receipt) return desk.silence(desk.receipt);
          }}
        >
          no more of this kind
        </button>
      )}
      <button
        type="button"
        class="copy-receipt__back"
        title="Take it back"
        aria-label="Take it back"
        onClick$={() => copyDesk()?.takeBack()}
      >
        <Icon name="undo" size={15} />
      </button>
    </div>
  );
});

/** What the proof says when there is nothing on it. */
const Quiet = component$<{ turn: Turn }>(({ turn }) => {
  const news = useCopyNews(["notes", "sofar"]);
  void news.value;
  const desk = copyDesk();
  const part = desk?.part ?? 0;
  const words = desk?.reading?.figures.words ?? 0;
  if (!desk || desk.state === "opening")
    return (
      <li class="proof-quiet">
        <p>The desk is being laid.</p>
        <span class="proof-quiet__bar">
          <i style={{ transform: `scaleX(${part})` }} />
        </span>
      </li>
    );
  if (desk.state === "failed")
    return (
      <li class="proof-quiet">
        <p>The copy desk could not open.</p>
        <button
          type="button"
          class="type-sort"
          onClick$={() => void copyDesk()?.read()}
        >
          Try again
        </button>
      </li>
    );
  if (desk.state === "foreign")
    return (
      <li class="proof-quiet">
        <p>The copy desk reads English, and this seems to be something else.</p>
        <button
          type="button"
          class="type-sort"
          onClick$={() => void copyDesk()?.insist()}
        >
          It is English
        </button>
      </li>
    );
  if (!words)
    return (
      <li class="proof-quiet">
        <p>Once there is something on the page, its proof is pulled here.</p>
      </li>
    );
  if (desk.state === "reading") return null;
  return (
    <li class="proof-quiet">
      <span class="proof-clean">Clean copy</span>
      <p>
        {turn.pencil === "red" ? "Nothing to put right." : "Nothing to weigh."}
      </p>
    </li>
  );
});

/** Words like “wry, warm, plain” as one place on the three scales. */
async function placeOf(tone: string, dialect: Dialect): Promise<Wish | null> {
  const words = tone.match(/[\p{L}’'-]{4,}/gu)?.slice(0, 8) ?? [];
  const sum = { manner: 0, warmth: 0, sight: 0 };
  let known = 0;
  for (const word of words) {
    const place = await corrector()
      .words({ dialect, kept: [] }, { sort: "heading", text: word }, 0, 1)
      .catch(() => null);
    if (!place) continue;
    known++;
    for (const scale of ["manner", "warmth", "sight"] as const)
      sum[scale] += place[scale];
  }
  if (!known) return null;
  const at = (value: number) => onScale((value / known) * 0.8);
  return {
    manner: at(sum.manner),
    warmth: at(sum.warmth),
    sight: at(sum.sight),
  };
}

/** Which English the piece is read in. */
export const EnglishKey = component$(() => {
  const news = useCopyNews(["notes"]);
  void news.value;
  const desk = copyDesk();
  if (!desk) return null;
  // Worked out here and not in the JSX, where Qwik would keep the first answer.
  const { chosen, dialect: now } = desk;
  const value: string = chosen ? now : "";
  const options = [
    {
      value: "",
      label: chosen ? "As the piece is spelled" : DIALECT_WORDS[now].name,
      description: chosen ? undefined : "As the piece is spelled",
    },
    ...DIALECTS.filter((d) => chosen || d !== now).map((dialect) => ({
      value: dialect as string,
      label: DIALECT_WORDS[dialect].name,
    })),
  ];
  return (
    <SiteSelect
      class="copy-english"
      ariaLabel="Which English this is read in"
      value={value}
      options={options}
      onChange$={(value) =>
        copyDesk()?.writeIn((value || null) as Dialect | null)
      }
    />
  );
});
