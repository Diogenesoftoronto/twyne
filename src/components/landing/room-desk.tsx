import { component$, type PropFunction } from "@qwik.dev/core";
import { said, Sign, Stet } from "../copy/marks";
import {
  DEMO_FOLIOS,
  personaById,
  type Block,
  type RoomMoment,
  type Run,
} from "./room-data";

interface RoomDeskProps {
  folioId: string;
  drawer: boolean;
  panel: boolean;
  moments: RoomMoment[];
  /** The editor whose note is open over the page. */
  personaId: string;
  onDrawer$: PropFunction<(open: boolean) => void>;
  onPanel$: PropFunction<(open: boolean) => void>;
  onPersona$: PropFunction<(personaId: string) => void>;
}

const TOOLBAR = ["Write", "Source", "Proof", "Split"];

/**
 * The main column of the room, laid out as the editor lays it out: the
 * masthead with its binder tabs, the toolbar, the ruler, the manuscript
 * sheet, and the status line underneath.
 *
 * The sheet uses the editor's own `.twyne-editor .ProseMirror` type and its
 * illuminated initial, persona-note marks and mark anchors, so it reads as
 * the same page rather than a picture of one.
 */
export const RoomDesk = component$<RoomDeskProps>(
  ({
    folioId,
    drawer,
    panel,
    moments,
    personaId,
    onDrawer$,
    onPanel$,
    onPersona$,
  }) => {
    const folio = DEMO_FOLIOS.find((f) => f.id === folioId) ?? DEMO_FOLIOS[0];
    const on = (moment: RoomMoment) => moments.includes(moment);
    const marks = on("marks") && folio.id === DEMO_FOLIOS[0].id;
    const persona = personaById(personaId);
    const noteOpen = marks && on("note");

    const renderRun = (run: Run, key: number) => {
      if (typeof run === "string") return <span key={key}>{run}</span>;
      if ("mark" in run) {
        const p = personaById(run.mark);
        if (!marks) return <span key={key}>{run.text}</span>;
        return (
          <span key={`mark-${key}`}>
            <span
              class={[
                "twyne-persona-note room-mark",
                { "is-active": noteOpen && run.mark === persona.id },
              ]}
              style={{ "--note-color": p.color }}
              data-room-target={
                noteOpen && run.mark === persona.id ? "mark-active" : "mark"
              }
              onClick$={() => onPersona$(p.id)}
            >
              {run.text}
            </span>
            {on("anchors") && (
              <span
                class="twyne-mark-anchor room-anchor"
                style={{ "--anchor-color": p.color }}
                data-room-target="anchors"
                title={`${p.name}, on ${p.anchor}`}
              >
                <span class="twyne-mark-anchor__face">
                  <img src={p.portrait} alt="" width={24} height={24} />
                </span>
              </span>
            )}
          </span>
        );
      }
      if ("fix" in run) {
        if (!on("copy") || folio.id !== DEMO_FOLIOS[0].id)
          return <span key={key}>{run.text}</span>;
        return (
          <span
            key={`fix-${key}`}
            class="room-fix"
            data-pencil="blue"
            data-room-target="copy"
          >
            <span class="room-fix__word">{run.text}</span>
            <span class="room-fix__slip" role="note" data-room-target="copy">
              <span class="room-fix__head">
                <Sign note={{ code: "wordy", title: "Wordy" }} />
                <b>Wordy</b>
              </span>
              <span>{said(`*${run.fix}* says the same.`)}</span>
              <span class="room-fix__keys">
                <span class="room-fix__sort">{run.fix}</span>
                <Stet />
              </span>
            </span>
          </span>
        );
      }
      return (
        <sup
          key={key}
          class={["room-cite", { "is-verified": on("verified") }]}
          data-room-target="cite"
        >
          {run.cite}
        </sup>
      );
    };

    // The open note hangs under the paragraph it argues with, over the text
    // that follows, as the editor's note card does. Spans, not blocks: it
    // sits inside a <p>.
    const noteCard = () => (
      <span
        class="room-note"
        style={{ "--comment-color": persona.color }}
        data-room-target="note"
        key={persona.id}
        role="note"
        aria-label={`Note from ${persona.name}`}
      >
        <img
          class="room-note__bust"
          src={persona.portrait}
          alt=""
          width={480}
          height={600}
          loading="lazy"
          decoding="async"
        />
        <span class="room-note__who">
          <strong>{persona.name}</strong>
          <span>
            {persona.role} · on {persona.anchor}
          </span>
        </span>
        <span class="room-note__text">{persona.note}</span>
        <span class="room-note__actions" aria-hidden="true">
          <span>Reply</span>
          <span>Strike</span>
        </span>
      </span>
    );
    const holdsNote = (block: Block) =>
      noteOpen &&
      block.runs.some(
        (run) =>
          typeof run !== "string" && "mark" in run && run.mark === persona.id,
      );

    const renderBlock = (block: Block, index: number) => {
      const note = holdsNote(block);
      const runs = [...block.runs.map(renderRun), note && noteCard()];
      if (block.kind === "h2") return <h2 key={index}>{runs}</h2>;
      if (block.kind === "quote")
        return (
          <blockquote key={index} class={{ "room-has-note": note }}>
            <p>{runs}</p>
          </blockquote>
        );
      if (index === 0) {
        // The opening letter is drawn as the editor draws it: the glyph
        // stays in the text and the engraving is painted behind it.
        const [first, ...rest] = block.runs;
        const firstText = typeof first === "string" ? first : first.text;
        return (
          <p key={index} class={{ "room-has-note": note }}>
            <span
              class={[
                "twyne-illuminated-initial",
                { "is-illuminated": !!folio.initialArt },
              ]}
              style={
                folio.initialArt
                  ? { "--twyne-initial-artwork": `url("${folio.initialArt}")` }
                  : undefined
              }
            >
              {folio.initial}
            </span>
            <span>{firstText.slice(1)}</span>
            {/* Its own element, so the note after it isn't recreated. */}
            <span>{rest.map((run, k) => renderRun(run, k + 1))}</span>
            {note && noteCard()}
          </p>
        );
      }
      return (
        <p key={index} class={{ "room-has-note": note }}>
          {runs}
        </p>
      );
    };

    return (
      <div class="room-desk">
        {/* ── Masthead ── */}
        <header class="room-masthead">
          <div class="room-masthead__row">
            <button
              type="button"
              class="room-icon focus-ring"
              title={drawer ? "Close the drawer" : "Open the drawer"}
              aria-label="Toggle the drawer sidebar"
              aria-expanded={drawer}
              onClick$={() => onDrawer$(!drawer)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  d="M3 5h18M3 12h18M3 19h18"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                />
              </svg>
            </button>
            <span class="room-binder" aria-hidden="true">
              <span>House</span>
              <span class="is-brief">Brief</span>
              <span class="is-open">Desk</span>
            </span>
            <span class="room-wordmark ink-bleed">TWYNE</span>
            <span class="room-masthead__end">
              <span class="room-icon" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24">
                  <g fill="none" stroke="currentColor" stroke-width="1.6">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </g>
                </svg>
              </span>
              <button
                type="button"
                class="room-icon focus-ring"
                title={panel ? "Close the board" : "Open the board"}
                aria-label="Toggle the editorial board panel"
                aria-expanded={panel}
                onClick$={() => onPanel$(!panel)}
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <g fill="none" stroke="currentColor" stroke-width="1.6">
                    <rect x="3" y="3" width="18" height="18" />
                    <path d="M15 3v18" />
                  </g>
                </svg>
              </button>
              <span class="room-file" aria-hidden="true">
                File ▾
              </span>
            </span>
          </div>
          <div class="room-rule" aria-hidden="true">
            <span />
            <i>✦</i>
            <span />
          </div>
        </header>

        {/* ── Toolbar and ruler ── */}
        <div class="room-toolbar" aria-hidden="true">
          <span class="room-toolbar__item">◎ Compositor</span>
          {TOOLBAR.map((label) => (
            <span
              key={label}
              class={["room-toolbar__item", { "is-on": label === "Write" }]}
            >
              {label}
            </span>
          ))}
        </div>
        <div class="room-ruler" aria-hidden="true" />

        {/* ── The sheet ── */}
        <div class="room-reveal room-desk__well" data-room-scroll>
          <div class="room-reveal__inner" data-room-inner>
            <article
              class="room-sheet twyne-editor"
              data-room-target="page"
              key={folio.id}
            >
              <div class="ProseMirror">
                <h1>{folio.heading}</h1>
                {folio.blocks.map(renderBlock)}
              </div>
            </article>
          </div>
        </div>

        <footer class="room-status" aria-hidden="true">
          <span>1,842 words</span>
          <span>Pages ▾</span>
          <span>Saved</span>
          <span class="room-status__section">§ The Margin as Method</span>
          <span>◉ Zen</span>
        </footer>
      </div>
    );
  },
);
