import {
  $,
  component$,
  useSignal,
  useVisibleTask$,
  type Signal,
} from "@qwik.dev/core";
import { Icon } from "../../../components/ui/icon";
import { ProofEntry, ProofProgress } from "./proof-queue";

import {
  findings,
  longProofCount,
  sections,
  standards,
  preferredWording,
  validWording,
  saveSampleRule,
  type AppliedCopy,
  type RuleWording,
  type BatchDraft,
  type QueueView,
  type Term,
} from "./galley-manuscript";
import { BatchReview } from "./galley-batch-review";

export const LongGalley = component$<{
  selected: Signal<number>;
  applied: Signal<AppliedCopy>;
  rules: Signal<RuleWording>;
  draft: Signal<BatchDraft | null>;
  queue: Signal<QueueView>;
  batches: Signal<number[][]>;
}>(({ selected, applied, queue, batches, rules, draft }) => {
  const focusTarget = useSignal("");
  // Move focus after Qwik has mounted the destination view.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track }) => {
      const id = track(() => focusTarget.value);
      if (id) document.getElementById(id)?.focus();
    },
    { strategy: "document-ready" },
  );
  const lastBatch = batches.value.at(-1);
  const lastRuleCount = new Set(lastBatch?.map((id) => findings[id].term)).size;
  const startBatch = $((active: Term, from: "note" | "queue") => {
    const ids = findings
      .filter(
        (item) => item.term === active && applied.value[item.id] === undefined,
      )
      .map((item) => item.id);
    draft.value = { active, from, ids, reviewed: [active], wording: {} };
    focusTarget.value = "batch-title";
  });
  const leaveBatch = $(() => {
    focusTarget.value =
      draft.value?.from === "note" ? "batch-from-note" : "batch-from-queue";
    draft.value = null;
  });
  const applyBatch = $(() => {
    if (!draft.value) return;
    const { wording, ids } = draft.value;
    const updated = { ...rules.value };
    for (const key of Object.keys(wording) as Term[]) {
      const value = wording[key]!.trim();
      if (!validWording(key, value)) return;
      updated[key] = value;
    }
    const changes = findings.filter(
      (item) => ids.includes(item.id) && applied.value[item.id] === undefined,
    );
    if (!changes.length) return;
    const copy = { ...applied.value };
    for (const item of changes)
      copy[item.id] = preferredWording(item.term, updated);
    for (const key of Object.keys(wording) as Term[]) {
      if (updated[key] !== preferredWording(key, rules.value))
        saveSampleRule(key, updated[key]!);
    }
    applied.value = copy;
    rules.value = updated;
    batches.value = [...batches.value, changes.map((item) => item.id)];
    draft.value = null;
    focusTarget.value = "long-proof-queue";
  });
  const scopeHeading = useSignal<HTMLElement>();
  const f = findings[selected.value],
    done = applied.value[f.id] !== undefined;
  const appliedCount = Object.keys(applied.value).length;
  const ruleOpen = findings.filter(
    (item) => item.term === f.term && applied.value[item.id] === undefined,
  ).length;
  const view = queue.value;
  const term = view.by === "rule" ? view.term : undefined;
  const register = view.by === "rule" && !term;
  const group = term ? findings.filter((item) => item.term === term) : findings;
  const open = group.filter((item) => applied.value[item.id] === undefined);
  const next =
    open.find((item) => item.id > f.id) ??
    open.find((item) => item.id !== f.id);
  const ruleRows = register
    ? (Object.keys(standards) as Term[])
        .map((key) => ({
          key,
          label: standards[key][1],
          count: open.filter((item) => item.term === key).length,
        }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    : [];
  const inspect = $((id: number) => {
    selected.value = id;
    if (window.matchMedia("(max-width: 700px)").matches)
      document.getElementById("long-proof-note")?.focus();
  });
  if (draft.value)
    return (
      <BatchReview
        draft={draft}
        rules={rules}
        applied={applied}
        onBack$={leaveBatch}
        onApply$={applyBatch}
      />
    );
  return (
    <div class="hg-annotated-spread hg-long">
      <div class="hg-proof-leaf">
        <div class="hg-reading">
          <span class="hg-label">
            Field letters · Section {f.page + 1} of {sections.length}
          </span>
          <h1 class="hg-title">{f.section}</h1>
          <label class="hg-jump">
            Jump to section{" "}
            <select
              value={f.page}
              onChange$={(_, el) => {
                queue.value = { by: "section" };
                selected.value = findings.find(
                  (item) => item.page === Number(el.value),
                )!.id;
              }}
            >
              {sections.map(([name], j) => (
                <option key={name} value={j} selected={j === f.page}>
                  {`${j + 1}. ${name}`}
                </option>
              ))}
            </select>
          </label>
          <a
            class="hg-mobile-queue"
            href="#long-proof-queue"
            preventdefault:click
            onClick$={() =>
              document.getElementById("long-proof-queue")?.focus()
            }
          >
            <Icon name="checklist" /> Jump to proof queue
          </a>
          {[0, 3].map((start) => (
            <p key={start}>
              {findings
                .filter((item) => item.page === f.page)
                .slice(start, start + 3)
                .map((item) => (
                  <span
                    key={item.id}
                    class={{ "hg-selected-passage": item.id === f.id }}
                  >
                    {item.lead}
                    <mark
                      class={
                        applied.value[item.id] !== undefined ? "clean" : ""
                      }
                    >
                      {applied.value[item.id] ?? item.term}
                    </mark>
                    {item.tail.slice(0, item.tail.lastIndexOf(" ") + 1)}
                    <span class="hg-reference">
                      {item.tail.slice(item.tail.lastIndexOf(" ") + 1)}
                      <button
                        type="button"
                        aria-label={`Footnote ${item.id + 1}, ${item.standard[1]}, ${applied.value[item.id] !== undefined ? "applied" : "open"}`}
                        aria-controls="long-proof-note"
                        aria-pressed={f.id === item.id}
                        onClick$={() => {
                          if (term && term !== item.term)
                            queue.value = { by: "rule", term: item.term };
                          selected.value = item.id;
                        }}
                      >
                        {item.id + 1}
                        {applied.value[item.id] !== undefined && (
                          <span class="hg-reference-check">
                            <Icon name="check" size={11} />
                          </span>
                        )}
                      </button>
                    </span>{" "}
                  </span>
                ))}
            </p>
          ))}
        </div>
        <footer
          class="hg-foot"
          id="long-proof-note"
          tabIndex={-1}
          aria-labelledby="long-note-title"
        >
          <strong>{f.id + 1}.</strong>
          <div class="hg-note">
            <div class="hg-note-meta">
              <span class="hg-label">{f.standard[1]}</span>
              <span class={["hg-note-state", { "hg-done": done }]}>
                <Icon name={done ? "check-circle" : "edit"} size={14} />
                {done ? "Applied" : "Open"}
              </span>
            </div>
            <h2 id="long-note-title">
              <del>{f.term}</del> →{" "}
              {applied.value[f.id] ?? preferredWording(f.term, rules.value)}
            </h2>
            <p>{f.standard[2]}</p>
            <div class="hg-proof-actions">
              <button
                class={done ? "btn-paper" : "btn-press"}
                onClick$={() => {
                  if (applied.value[f.id] !== undefined) {
                    const copy = { ...applied.value };
                    delete copy[f.id];
                    applied.value = copy;
                    // An individually reopened mark no longer belongs to its batch.
                    batches.value = batches.value
                      .map((batch) => batch.filter((id) => id !== f.id))
                      .filter((batch) => batch.length);
                  } else {
                    applied.value = {
                      ...applied.value,
                      [f.id]: preferredWording(f.term, rules.value),
                    };
                  }
                }}
              >
                <Icon name={done ? "undo" : "check"} />
                {done ? "Undo change" : "Apply correction"}
              </button>
              {next && (
                <button
                  class="btn-paper hg-next-open"
                  onClick$={() => (selected.value = next.id)}
                >
                  Next open <Icon name="arrow-right" />
                </button>
              )}
            </div>
            <button
              type="button"
              class="hg-batch-link"
              id="batch-from-note"
              onClick$={() => startBatch(f.term, "note")}
            >
              <Icon name="edit" />{" "}
              {ruleOpen > 1
                ? "Review " + ruleOpen + " matches for this rule"
                : "Edit rule wording"}
            </button>
          </div>
        </footer>
      </div>
      <aside class="hg-proof-queue" aria-label="Proof queue">
        <h2 id="long-proof-queue" tabIndex={-1}>
          Proof queue
        </h2>
        <ProofProgress applied={appliedCount} total={longProofCount} />
        {lastBatch && (
          <div class="hg-batch-receipt">
            <span>
              <Icon name="check-circle" />{" "}
              {lastRuleCount === 1
                ? findings[lastBatch[0]].standard[1]
                : lastRuleCount + " rules"}
            </span>
            <button
              type="button"
              class="hg-batch-link"
              onClick$={() => {
                const last = batches.value.at(-1);
                if (!last) return;
                const copy = { ...applied.value };
                for (const id of last) delete copy[id];
                applied.value = copy;
                batches.value = batches.value.slice(0, -1);
                document.getElementById("long-proof-queue")?.focus();
              }}
            >
              <Icon name="undo" size={14} /> Undo batch ({lastBatch.length})
            </button>
          </div>
        )}
        <button
          type="button"
          class="btn-paper hg-batch-launch"
          id="batch-from-queue"
          onClick$={() =>
            startBatch(
              term ??
                (open.find((item) => item.term === f.term) ?? open[0] ?? f)
                  .term,
              "queue",
            )
          }
        >
          <Icon name="checklist" />{" "}
          {!open.length
            ? "Edit House rules"
            : term
              ? "Review matches in bulk"
              : "Review rules in bulk"}
        </button>
        <div class="hg-queue-views" role="group" aria-label="Group corrections">
          <button
            type="button"
            aria-pressed={view.by === "section"}
            onClick$={() => (queue.value = { by: "section" })}
          >
            <Icon name="book-open" /> By section
          </button>
          <button
            type="button"
            aria-pressed={view.by === "rule"}
            onClick$={() => {
              if (queue.value.by !== "rule") queue.value = { by: "rule" };
            }}
          >
            <Icon name="ordered-list" /> By rule
          </button>
        </div>
        {term && (
          <button
            type="button"
            class="hg-index-back"
            onClick$={() => {
              queue.value = { by: "rule" };
              scopeHeading.value?.focus();
            }}
          >
            <Icon name="arrow-left" size={14} /> All rules
          </button>
        )}
        <h3 class="hg-queue-scope" ref={scopeHeading} tabIndex={-1}>
          {register ? "House rules" : term ? standards[term][1] : f.section}
          <small>
            {register
              ? "Open"
              : term
                ? open.length + " open"
                : "§ " + (f.page + 1)}
          </small>
        </h3>
        {register ? (
          <ol class="hg-rule-index" aria-label="Rules by open corrections">
            {ruleRows.map(({ key, label, count }) => (
              <li key={key}>
                <button
                  type="button"
                  onClick$={() => {
                    queue.value = { by: "rule", term: key };
                    const matches = findings.filter(
                      (item) => item.term === key,
                    );
                    selected.value = (
                      matches.find(
                        (item) => applied.value[item.id] === undefined,
                      ) ?? matches[0]
                    ).id;
                    scopeHeading.value?.focus();
                  }}
                >
                  <span>{label}</span>
                  <span class={["hg-rule-count", { "hg-done": count === 0 }]}>
                    {count === 0 && <Icon name="check-circle" size={14} />}
                    {count}
                    <span class="sr-only"> open</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <ol
            aria-label={
              term ? standards[term][1] + " corrections" : "Section corrections"
            }
          >
            {group
              .filter((item) => term || item.page === f.page)
              .map((item) => (
                <ProofEntry
                  key={item.id}
                  number={item.id + 1}
                  title={term ? item.section : item.standard[1]}
                  detail={
                    item.term +
                    " → " +
                    (applied.value[item.id] ??
                      preferredWording(item.term, rules.value))
                  }
                  applied={applied.value[item.id] !== undefined}
                  selected={f.id === item.id}
                  noteId="long-proof-note"
                  onSelect$={() => inspect(item.id)}
                />
              ))}
          </ol>
        )}
      </aside>
    </div>
  );
});
