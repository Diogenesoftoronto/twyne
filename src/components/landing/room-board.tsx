import { component$, useStyles$, type PropFunction } from "@qwik.dev/core";
import { marked, Sign } from "../copy/marks";
import marks from "../copy/marks.css?inline";
import { Icon } from "../ui/icon";
import { BOARD_TABS } from "../editorial-board/board-tabs";
import { WRITING_LENSES } from "../../utils/writing-lenses";
import type { PanelId } from "../../utils/panel-activity";
import {
  DEMO_CRITERIA,
  DEMO_SOURCES,
  DEMO_VERSIONS,
  PREVIEW_BRIEF,
  PREVIEW_PERSONAS,
  personaById,
  type RoomMoment,
} from "./room-data";

interface RoomBoardProps {
  tab: PanelId;
  moments: RoomMoment[];
  personaId: string;
  onTab$: PropFunction<(tab: PanelId) => void>;
  onPersona$: PropFunction<(personaId: string) => void>;
  onClose$: PropFunction<() => void>;
}

/**
 * The Editorial Board: the same topline and numbered context tabs as the
 * editor (its `.editorial-board-*` classes and `BOARD_TABS`), over canned
 * versions of each panel.
 */
export const RoomBoard = component$<RoomBoardProps>(
  ({ tab, moments, personaId, onTab$, onPersona$, onClose$ }) => {
    useStyles$(marks);
    const on = (moment: RoomMoment) => moments.includes(moment);
    const active = BOARD_TABS.find((t) => t.id === tab) ?? BOARD_TABS[0];
    const index = Math.max(0, BOARD_TABS.indexOf(active));
    const selected = personaById(personaId);
    const graded = on("graded");
    const verified = on("verified");

    return (
      <aside class="room-board" aria-label="The Editorial Board">
        <div class="editorial-overlay__topline room-board__topline">
          <p class="dept-label">The Editorial Board</p>
          <button
            type="button"
            class="editorial-overlay__close focus-ring"
            onClick$={onClose$}
            aria-label="Close the Editorial Board"
          >
            ×
          </button>
        </div>
        <div
          class="editorial-board-card__head room-board__head"
          style={{ "--board-accent": active.accent }}
        >
          <nav
            class="editorial-board-contexts"
            aria-label="Board context"
            style={{
              "--room-tab-index": index,
              "--room-tab-count": BOARD_TABS.length,
            }}
          >
            <span class="room-tab-indicator" aria-hidden="true" />
            {BOARD_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                class={[
                  "editorial-board-context focus-ring",
                  { "editorial-board-context--active": t.id === tab },
                ]}
                style={{ "--context-accent": t.accent }}
                aria-pressed={t.id === tab}
                aria-label={t.label}
                title={t.kicker}
                onClick$={() => onTab$(t.id)}
              >
                <span aria-hidden="true">{t.numeral}</span>
                <strong>{t.label}</strong>
              </button>
            ))}
          </nav>
        </div>

        <div class="room-reveal room-board__well" data-room-scroll>
          <div class="room-reveal__inner room-board__body" data-room-inner>
            {tab === "personas" && (
              <div class="room-panel" key="personas">
                <header class="room-panel__head">
                  <h3>The Cast</h3>
                  <p>{PREVIEW_BRIEF.answers.workingTitle}</p>
                </header>
                <div class="room-cast-bar">
                  <span class="dept-label">Cast</span>
                  <span class="room-cast-bar__faces">
                    {PREVIEW_PERSONAS.map((p) => (
                      <img
                        key={p.id}
                        src={p.portrait}
                        alt=""
                        width={28}
                        height={28}
                        style={{ "--c": p.color }}
                        loading="lazy"
                        decoding="async"
                      />
                    ))}
                  </span>
                </div>
                <div class="room-cast-actions" aria-hidden="true">
                  <span class="is-dark">✦ Get notes</span>
                  <span>Propose edits</span>
                </div>
                <ul class="room-cast" data-room-target="cast">
                  {PREVIEW_PERSONAS.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        class={[
                          "room-cast__card focus-ring",
                          { "is-active": p.id === selected.id },
                        ]}
                        style={{ "--c": p.color }}
                        aria-pressed={p.id === selected.id}
                        onClick$={() => onPersona$(p.id)}
                      >
                        <span class="room-cast__face">{p.icon}</span>
                        <span class="room-cast__who">
                          <strong>{p.name}</strong>
                          <span>
                            {p.role} · {p.anchor}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {tab === "rubric" && (
              <div
                class={["room-panel room-rubric", { "is-graded": graded }]}
                key="rubric"
                data-room-target="rubric"
              >
                <div class="room-grade">
                  <span class="room-grade__stamp">{graded ? "B+" : "…"}</span>
                  <span>
                    <strong>{graded ? "84 of 100" : "Grading…"}</strong>
                    <span>
                      Thesis holds; evidence thins in the final third.
                    </span>
                  </span>
                </div>
                <ul class="room-criteria">
                  {DEMO_CRITERIA.map((c, i) => (
                    <li key={c.id} style={{ "--score": c.score, "--i": i }}>
                      <span class="room-criteria__row">
                        <strong>{c.label}</strong>
                        <span>{graded ? `${c.score}/10` : "–/10"}</span>
                      </span>
                      <span
                        class="room-criteria__bar"
                        role="img"
                        aria-label={`${c.label}: ${c.score} of 10`}
                      >
                        <span />
                      </span>
                      <span class="room-criteria__note">{c.feedback}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {tab === "comments" && (
              <div
                class="room-panel"
                key="comments"
                data-room-target="marginalia"
              >
                <p class="dept-label">Marginalia · 5 notes</p>
                <ul class="room-notes">
                  {PREVIEW_PERSONAS.map((p) => (
                    <li key={p.id} style={{ "--c": p.color }}>
                      <span class="room-notes__who">
                        {p.icon} {p.name} · {p.anchor}
                      </span>
                      <span class="room-notes__text">{p.note}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {tab === "citations" && (
              <div class="room-panel" key="citations">
                <div class="room-steer" aria-hidden="true">
                  <span class="dept-label">Steer search</span>
                  <span>Prefer primary sources, trace the original…</span>
                </div>
                <p class="dept-label room-panel__kicker">
                  Sources · {DEMO_SOURCES.length} saved
                </p>
                <ul class="room-sources" data-room-target="sources">
                  {DEMO_SOURCES.map((source, i) => (
                    <li key={source.title} style={{ "--i": i }}>
                      <span
                        class="room-sources__kind"
                        style={{ background: source.accent }}
                      >
                        {source.kind}
                      </span>
                      <span class="room-sources__body">
                        <strong>{source.title}</strong>
                        <span>{source.detail}</span>
                      </span>
                      <span
                        class={[
                          "room-sources__state",
                          verified
                            ? source.ok
                              ? "is-ok"
                              : "is-bad"
                            : "is-checking",
                        ]}
                      >
                        {verified
                          ? source.ok
                            ? "✓ Verified"
                            : "✕ Review"
                          : "Checking…"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {tab === "tools" && (
              <div class="room-panel room-tools" key="tools">
                <div data-room-target="tools">
                  <h3>
                    <Icon name="edit" /> Copy desk
                  </h3>
                  <div class="room-proof" data-pencil="blue">
                    <Sign note={{ code: "wordy", title: "Wordy" }} />
                    <span class="room-proof__words">
                      {marked("in order to", "to")} answer someone else’s
                      argument.
                    </span>
                  </div>
                </div>
                <h3>
                  <Icon name="checklist" /> Writing checks
                </h3>
                <ul>
                  {WRITING_LENSES.map((lens) => (
                    <li key={lens.id} title={lens.description}>
                      {lens.label}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {tab === "history" && (
              <div class="room-panel" key="history">
                <p class="dept-label">Version history · 3 revisions</p>
                <ol class="room-versions" data-room-target="versions">
                  {DEMO_VERSIONS.map((v) => (
                    <li key={v.rev} class={{ "is-current": v.current }}>
                      <span class="room-versions__row">
                        <strong>{v.rev}</strong>
                        {v.current && <span class="stamp">Current</span>}
                      </span>
                      <span class="room-versions__when">
                        {v.when} · {v.words}
                      </span>
                      <span class="room-versions__note">{v.note}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <p class="room-board__foot">
              {active.numeral} · {active.kicker}
            </p>
          </div>
        </div>
      </aside>
    );
  },
);
