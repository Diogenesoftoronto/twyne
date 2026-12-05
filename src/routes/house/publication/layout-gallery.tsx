import {
  $,
  component$,
  useOnWindow,
  useSignal,
  useVisibleTask$,
} from "@qwik.dev/core";
import { layoutReturnHref, PublicationTrail } from "./publication-trail";
import { LongGalley } from "./long-galley";
import {
  longProofCount,
  readSampleRules,
  type QueueView,
  type AppliedCopy,
  type RuleWording,
  type BatchDraft,
} from "./galley-manuscript";
import { ProofEntry, ProofProgress } from "./proof-queue";
import { Icon } from "../../../components/ui/icon";
import "./layout-gallery.css";

const layouts = [
  {
    id: "folio",
    name: "Open folio",
    group: "Read the manuscript",
    detail: "Facing pages pair the manuscript with its House charter.",
  },
  {
    id: "margin",
    name: "Red pencil",
    group: "Read the manuscript",
    detail: "Select an underlined phrase to open a note on that line.",
  },
  {
    id: "footnotes",
    name: "Footnotes",
    group: "Read the manuscript",
    detail: "Follow a raised reference to its note at the foot of the text.",
  },
  {
    id: "broadsheet",
    name: "Sunday edition",
    group: "Read the manuscript",
    detail: "Read a newspaper proof with editorial notes beside the column.",
  },
  {
    id: "catalogue",
    name: "Card catalogue",
    group: "Start with a rule",
    detail: "Pull a rule card forward to inspect one example at a time.",
  },
  {
    id: "ledger",
    name: "Rule register",
    group: "Start with a rule",
    detail: "Expand a register row to review the wording and its correction.",
  },
  {
    id: "plate",
    name: "Specimen plate",
    group: "Start with a rule",
    detail: "Match a numbered observation to its passage in the field guide.",
  },
  {
    id: "letter",
    name: "Editor's letter",
    group: "Work a correction",
    detail: "Read each suggestion as a short letter from the copy desk.",
  },
  {
    id: "parallel",
    name: "Parallel proof",
    group: "Work a correction",
    detail: "Compare the original and proposed sentence before applying it.",
  },
  {
    id: "galley",
    name: "Final galley",
    group: "Work a correction",
    detail: "Clear a short proof queue while watching the manuscript change.",
  },
  {
    id: "annotated-galley",
    name: "Annotated galley",
    group: "Work a correction",
    detail:
      "Read the numbered footnotes in order, or review one House rule across the manuscript.",
  },
] as const;
const rules = [
  {
    label: "House spelling",
    title: "Use “gray” throughout.",
    before: "grey",
    after: "gray",
    a: "At dawn the river was ",
    b: " as pewter.",
    note: "Our field letters use American spelling. Change just the vowel.",
    verb: "Use “gray”",
  },
  {
    label: "Modifiers",
    title: "Let “still” stand alone.",
    before: "very still",
    after: "still",
    a: "The water lay ",
    b: " beneath the wire.",
    note: "The river is already motionless. The extra word softens the image.",
    verb: "Cut “very”",
  },
  {
    label: "Verbs",
    title: "Give the bird a verb.",
    before: "made a turn",
    after: "wheeled",
    a: "Above us, a raven ",
    b: " into the wind.",
    note: "One verb carries the whole turn. Keep the bird in motion.",
    verb: "Use “wheeled”",
  },
] as const;
const groups = [...new Set(layouts.map((layout) => layout.group))];
const roman = ["I", "II", "III"];
const raven = "/assets/avatars/engraved-2026-09/raven.webp";
const owl = "/assets/avatars/engraved-2026-09/owl.webp";
const getIndex = (id: string | null) =>
  Math.max(
    0,
    layouts.findIndex((layout) => layout.id === id),
  );

export const LayoutGallery = component$<{ initial: string; folio: string }>(
  ({ initial, folio }) => {
    const index = useSignal(getIndex(initial)),
      active = useSignal(0),
      applied = useSignal([false, false, false]),
      hidden = useSignal(false);
    const longProof = useSignal(true),
      longSelected = useSignal(0),
      longApplied = useSignal<AppliedCopy>({}),
      longRules = useSignal<RuleWording>({}),
      longDraft = useSignal<BatchDraft | null>(null),
      longBatches = useSignal<number[][]>([]),
      longQueue = useSignal<QueueView>({ by: "section" });
    const move = $((n: number) => {
      const next = (n + layouts.length) % layouts.length;
      if (index.value === next) return;
      index.value = next;
      const url = new URL(location.href);
      url.searchParams.set("__variant", layouts[next].id);
      history.pushState(history.state, "", url);
    });
    useOnWindow(
      "popstate",
      $(() => {
        index.value = getIndex(
          new URL(location.href).searchParams.get("__variant"),
        );
      }),
    );
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(
      ({ cleanup }) => {
        longRules.value = readSampleRules();
        const handleKey = (e: KeyboardEvent) => {
          if (
            e.defaultPrevented ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            e.shiftKey ||
            (e.target instanceof HTMLElement &&
              (e.target.isContentEditable ||
                e.target.closest("input,textarea,select,.hg-batch-workspace")))
          )
            return;
          if (e.key === "h" || e.key === "H") hidden.value = !hidden.value;
          if (
            ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.key)
          ) {
            e.preventDefault();
            void move(
              index.value +
                (["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : -1),
            );
          }
        };
        window.addEventListener("keydown", handleKey);
        cleanup(() => window.removeEventListener("keydown", handleKey));
      },
      { strategy: "document-ready" },
    );
    const setRule = $((i: number) => {
      active.value = i;
    });
    const apply = $(() => {
      const i = active.value;
      applied.value = applied.value.map((v, j) => (i === j ? !v : v));
    });
    const layout = layouts[index.value],
      mode = layout.id,
      i = active.value,
      rule = rules[i],
      fixed = applied.value[i],
      total = applied.value.filter(Boolean).length;
    const title = () => <h1 class="hg-title">The morning wire</h1>;
    const bird = () => (
      <img
        class="hg-bird"
        src={raven}
        alt="An engraved raven in profile"
        width="256"
        height="256"
      />
    );
    const sentence = (j: number, withFootnote = false) => {
      const r = rules[j];
      return (
        <>
          {r.a}
          <mark class={applied.value[j] ? "clean" : ""}>
            {applied.value[j] ? r.after : r.before}
          </mark>
          {withFootnote ? (
            <>
              {r.b.slice(0, r.b.lastIndexOf(" ") + 1)}
              <span class="hg-reference">
                {r.b.slice(r.b.lastIndexOf(" ") + 1)}{" "}
                <button
                  type="button"
                  data-rule={mode === "footnotes" ? j : undefined}
                  aria-controls="proof-footnote"
                  aria-label={`Footnote ${j + 1}, ${r.label}, ${applied.value[j] ? "applied" : "open"}`}
                  aria-pressed={i === j}
                  onClick$={() => setRule(j)}
                >
                  {j + 1}
                  {applied.value[j] && (
                    <span class="hg-reference-check">
                      <Icon name="check" size={11} />
                    </span>
                  )}
                </button>
              </span>
            </>
          ) : (
            r.b
          )}
        </>
      );
    };
    const passage = () => (
      <blockquote class="hg-quote">{sentence(i)}</blockquote>
    );
    const text = () => (
      <div class="hg-prose">
        {rules.map((_, j) => (
          <p class={{ current: j === i }} key={j}>
            {sentence(j)}
          </p>
        ))}
      </div>
    );
    const buttons = () => (
      <div class="hg-rules" aria-label="House rules">
        {rules.map((r, j) => (
          <button
            type="button"
            key={r.label}
            data-rule={j}
            aria-pressed={i === j}
            onClick$={() => setRule(j)}
          >
            <span>{roman[j]}</span>
            {r.label}
            {applied.value[j] && <b aria-label="Applied">✓</b>}
          </button>
        ))}
      </div>
    );
    const note = () => (
      <div class="hg-note">
        <span class="hg-label">
          Rule {roman[i]} · {rule.label}
        </span>
        <h2>{rule.title}</h2>
        <p>{rule.note}</p>
      </div>
    );
    const action = () => (
      <button
        type="button"
        class={["hg-apply", fixed ? "btn-paper" : "btn-press"]}
        data-apply
        onClick$={apply}
      >
        <Icon name={fixed ? "undo" : "check"} />
        {fixed ? "Undo change" : rule.verb}
      </button>
    );
    const result = () => (
      <span
        class={["hg-state", { "hg-applied": fixed }]}
        key={String(i) + String(fixed)}
        role="status"
      >
        {fixed ? "✓  Applied" : "Pencil mark"}
      </span>
    );
    const reading = () => (
      <div class="hg-reading">
        <span class="hg-label">Field letters</span>
        {title()}
        <p>
          {rules.map((r, j) => (
            <span key={r.label} class={{ "hg-selected-passage": i === j }}>
              {sentence(j, true)}{" "}
            </span>
          ))}
        </p>
      </div>
    );
    const footnote = () => (
      <footer class="hg-foot" id="proof-footnote">
        <strong>{i + 1}.</strong>
        {note()}
        {action()}
      </footer>
    );
    const sheet = () => (
      <div class="hg-sheet">
        <span class="hg-label">Manuscript · Field letters</span>
        {title()}
        {text()}
      </div>
    );
    return (
      <main class="hg" data-hide={hidden.value ? "yes" : "no"}>
        <header class="hg-top publication-bar">
          <PublicationTrail folio={folio} gallery />
          <button
            type="button"
            class="btn-paper"
            aria-controls="layout-index"
            aria-expanded={!hidden.value}
            onClick$={() => (hidden.value = !hidden.value)}
          >
            {hidden.value ? "Show layouts" : "Hide layouts"} <kbd>H</kbd>
          </button>
        </header>
        <div class="hg-shell">
          <nav class="hg-picker" id="layout-index" aria-label="Layout options">
            <h2>Layout index</h2>
            <p>House style · Sample manuscript</p>
            <label class="hg-mobile">
              Choose a layout
              <select
                value={layout.id}
                onChange$={(_, el) => move(getIndex(el.value))}
              >
                {groups.map((g) => (
                  <optgroup key={g} label={g}>
                    {layouts
                      .filter((l) => l.group === g)
                      .map((l) => (
                        <option value={l.id} key={l.id}>
                          {l.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <div class="hg-list">
              {groups.map((g) => (
                <div key={g} role="group" aria-label={g}>
                  <h3>{g}</h3>
                  {layouts.map(
                    (l, j) =>
                      l.group === g && (
                        <button
                          type="button"
                          data-layout={l.id}
                          key={l.id}
                          aria-pressed={j === index.value}
                          onClick$={() => move(j)}
                        >
                          <small>{String(j + 1).padStart(2, "0")}</small>
                          {l.name}
                        </button>
                      ),
                  )}
                </div>
              ))}
            </div>
          </nav>
          <div class="hg-stage">
            <header class="hg-caption">
              <div>
                <span>
                  Layout {String(index.value + 1).padStart(2, "0")} of{" "}
                  {layouts.length}
                </span>
                <h2>{layout.name}</h2>
              </div>
              <div class="hg-arrows">
                <button
                  type="button"
                  aria-label="Previous layout"
                  onClick$={() => move(index.value - 1)}
                >
                  <Icon name="arrow-left" />
                </button>
                <button
                  type="button"
                  aria-label="Next layout"
                  onClick$={() => move(index.value + 1)}
                >
                  <Icon name="arrow-right" />
                </button>
              </div>
              <p>{layout.detail}</p>
            </header>
            <article
              class={"folio hg-paper hg-" + mode}
              aria-label={layout.name}
            >
              {mode === "folio" && (
                <>
                  <div class="hg-leaf">
                    <span class="hg-label">Field letters · Working copy</span>
                    {title()}
                    {bird()}
                    {text()}
                  </div>
                  <div class="hg-leaf">
                    <span class="hg-label">House charter</span>
                    {buttons()}
                    {note()}
                    {result()}
                    {action()}
                  </div>
                </>
              )}
              {mode === "margin" && (
                <>
                  <span class="hg-label">Manuscript · Line edit</span>
                  {title()}
                  <div class="hg-lines">
                    {rules.map((r, j) => (
                      <div class="hg-line" key={r.label}>
                        <button
                          type="button"
                          data-rule={j}
                          aria-pressed={i === j}
                          onClick$={() => setRule(j)}
                        >
                          <small>{String(j + 1).padStart(2, "0")}</small>
                          <span>{sentence(j)}</span>
                        </button>
                        {j === i && (
                          <aside>
                            <i aria-hidden="true">↳</i>
                            <div>
                              {note()}
                              {action()}
                            </div>
                          </aside>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
              {mode === "footnotes" && (
                <>
                  {reading()}
                  {footnote()}
                </>
              )}
              {mode === "broadsheet" && (
                <>
                  <div class="hg-mast">
                    <span>The Field Letters</span>
                    <small>House proof · Morning edition</small>
                  </div>
                  <div class="hg-columns">
                    <div>
                      {title()}
                      {text()}
                    </div>
                    <figure>
                      {bird()}
                      <figcaption>Common raven / Corvus corax</figcaption>
                    </figure>
                    <div>
                      {buttons()}
                      {note()}
                      {action()}
                    </div>
                  </div>
                </>
              )}
              {mode === "catalogue" && (
                <>
                  <div class="hg-catalog-head">
                    <span class="hg-label">House rule file</span>
                    <h2>Charter cards</h2>
                  </div>
                  <div class="hg-index">
                    {buttons()}
                    <div class="hg-card" key={i}>
                      <span class="hg-label">
                        The morning wire · Card {i + 1} / 3
                      </span>
                      <h2>{rule.title}</h2>
                      {passage()}
                      <p>{rule.note}</p>
                      {action()}
                      {result()}
                    </div>
                  </div>
                </>
              )}
              {mode === "ledger" && (
                <>
                  <span class="hg-label">Copy desk · Style register</span>
                  {title()}
                  <div class="hg-rows">
                    {rules.map((r, j) => (
                      <div key={r.label}>
                        <button
                          type="button"
                          class="hg-row"
                          data-rule={j}
                          aria-expanded={i === j}
                          onClick$={() => setRule(j)}
                        >
                          <small>{roman[j]}</small>
                          <b>{r.label}</b>
                          <span>{applied.value[j] ? "Applied" : "Open"}</span>
                          <i>{i === j ? "−" : "+"}</i>
                        </button>
                        {i === j && (
                          <div class="hg-row-body">
                            {passage()}
                            <div>
                              {note()}
                              {action()}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
              {mode === "plate" && (
                <>
                  <div class="hg-plate-art">
                    {bird()}
                    <span>Corvus corax</span>
                  </div>
                  <div class="hg-legend">
                    <span class="hg-label">Field guide · Annotated plate</span>
                    {title()}
                    {buttons()}
                    {passage()}
                    {note()}
                    {action()}
                  </div>
                </>
              )}
              {mode === "letter" && (
                <>
                  <aside class="hg-mail">
                    <img
                      src={owl}
                      alt="An engraved owl on the editor’s letterhead"
                      width="100"
                      height="100"
                    />
                    <h2>Copy desk</h2>
                    {buttons()}
                  </aside>
                  <div class="hg-letterbody">
                    <span class="hg-label">Re · The morning wire</span>
                    <h2>Dear writer,</h2>
                    <p>{rule.note}</p>
                    {passage()}
                    <p class="hg-sign">Yours, the copy desk</p>
                    {action()}
                    {result()}
                  </div>
                </>
              )}
              {mode === "parallel" && (
                <>
                  <span class="hg-label">Revision proof</span>
                  {title()}
                  {buttons()}
                  <div class="hg-twins">
                    <div>
                      <span class="hg-label">Original</span>
                      <blockquote>
                        {rule.a}
                        <del>{rule.before}</del>
                        {rule.b}
                      </blockquote>
                    </div>
                    <div>
                      <span class="hg-label">
                        {fixed ? "Applied copy" : "Proposed copy"}
                      </span>
                      <blockquote>
                        {rule.a}
                        <ins>{rule.after}</ins>
                        {rule.b}
                      </blockquote>
                    </div>
                  </div>
                  <footer>
                    {note()}
                    {action()}
                  </footer>
                </>
              )}
              {mode === "annotated-galley" && (
                <div class="hg-sample-select">
                  <label>
                    Sample manuscript{" "}
                    <select
                      value={longProof.value ? "long" : "short"}
                      onChange$={(_, el) =>
                        (longProof.value = el.value === "long")
                      }
                    >
                      <option value="long">
                        {`River survey · ${longProofCount} corrections`}
                      </option>
                      <option value="short">
                        The morning wire · 3 corrections
                      </option>
                    </select>
                  </label>
                </div>
              )}
              {mode === "annotated-galley" && longProof.value && (
                <LongGalley
                  selected={longSelected}
                  applied={longApplied}
                  rules={longRules}
                  draft={longDraft}
                  batches={longBatches}
                  queue={longQueue}
                />
              )}
              {mode === "annotated-galley" && !longProof.value && (
                <div class="hg-annotated-spread">
                  <div class="hg-proof-leaf">
                    {reading()}
                    {footnote()}
                  </div>
                  <aside class="hg-proof-queue" aria-label="Proof queue">
                    <h2>Proof queue</h2>
                    <ProofProgress applied={total} total={rules.length} />
                    <ol aria-label="Section corrections">
                      {rules.map((r, j) => (
                        <ProofEntry
                          key={r.label}
                          number={j + 1}
                          ruleIndex={j}
                          title={r.label}
                          detail={r.before + " → " + r.after}
                          applied={applied.value[j]}
                          selected={i === j}
                          noteId="proof-footnote"
                          onSelect$={() => setRule(j)}
                        />
                      ))}
                    </ol>
                  </aside>
                </div>
              )}
              {mode === "galley" && (
                <>
                  <div class="hg-galley-head">
                    <div>
                      <span class="hg-label">
                        {total === 3 ? "✓ Proof complete" : "Release checks"}
                      </span>
                      <h2>Final galley</h2>
                    </div>
                    <strong>
                      {total}
                      <small> / 3</small>
                    </strong>
                  </div>
                  <progress
                    aria-label="House corrections applied"
                    value={total}
                    max={3}
                  />
                  <div class="hg-galley-body">
                    <div>
                      <h3>Proof queue</h3>
                      {buttons()}
                    </div>
                    <div>
                      {sheet()}
                      {action()}
                      {result()}
                    </div>
                  </div>
                </>
              )}
            </article>
            <footer class="hg-meta">
              <span>Sample manuscript · Local rule corrections</span>
              <span aria-live="polite">
                {mode === "annotated-galley" && longProof.value
                  ? Object.keys(longApplied.value).length +
                    " of " +
                    longProofCount
                  : total + " of 3"}{" "}
                applied
              </span>
            </footer>
            <a class="hg-return" href={layoutReturnHref(folio)}>
              ← Return to publication desk
            </a>
          </div>
        </div>
      </main>
    );
  },
);
