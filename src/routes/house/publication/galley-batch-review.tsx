import {
  $,
  component$,
  useSignal,
  useTask$,
  type QRL,
  type Signal,
} from "@qwik.dev/core";
import { Icon } from "../../../components/ui/icon";
import {
  findings,
  sections,
  standards,
  preferredWording,
  validWording,
  saveSampleRule,
  type AppliedCopy,
  type BatchDraft,
  type RuleWording,
  type Term,
} from "./galley-manuscript";

const RuleCheckbox = component$<{
  label: string;
  count: number;
  total: number;
  onChoose$: QRL<(checked: boolean) => void>;
}>((props) => {
  const input = useSignal<HTMLInputElement>();
  useTask$(({ track }) => {
    const el = track(() => input.value);
    const mixed = track(() => props.count > 0 && props.count < props.total);
    // The mixed state is a DOM property, unlike the checked attribute.
    if (el) el.indeterminate = mixed;
  });
  return (
    <input
      ref={input}
      type="checkbox"
      aria-label={props.label}
      checked={props.count === props.total}
      onChange$={(_, el) => props.onChoose$(el.checked)}
    />
  );
});

export const BatchReview = component$<{
  draft: Signal<BatchDraft | null>;
  rules: Signal<RuleWording>;
  applied: Signal<AppliedCopy>;
  onApply$: QRL<() => void>;
  onBack$: QRL<() => void>;
}>(({ draft, rules, applied, onApply$, onBack$ }) => {
  const clean = useSignal(false);
  const saved = useSignal("");
  const current = draft.value;
  if (!current) return null;
  const { active, wording, ids, reviewed } = current;
  const available = findings.filter(
    (item) => applied.value[item.id] === undefined,
  );
  const terms = [...new Set(available.map((item) => item.term))].sort((a, b) =>
    standards[a][1].localeCompare(standards[b][1]),
  );
  const selected = available.filter((item) => ids.includes(item.id));
  const proofCopy = { ...applied.value };
  for (const item of selected) {
    const replacement = (
      wording[item.term] ?? preferredWording(item.term, rules.value)
    ).trim();
    if (validWording(item.term, replacement)) proofCopy[item.id] = replacement;
  }
  const ruleCount = new Set(selected.map((item) => item.term)).size;
  const preview = available.filter((item) => reviewed.includes(item.term));
  const matches = available.filter((item) => item.term === active);
  const included = matches.filter((item) => ids.includes(item.id)).length;
  const example = findings.find((item) => item.term === active)!;
  const stored = preferredWording(active, rules.value);
  const value = wording[active] ?? stored;
  const dirty = (Object.keys(wording) as Term[]).filter(
    (key) => wording[key]!.trim() !== preferredWording(key, rules.value),
  );
  const invalid = dirty.find((key) => !validWording(key, wording[key]!));
  const choose = $((matches: number[], checked: boolean) => {
    const state = draft.value;
    if (!state) return;
    const remaining = state.ids.filter((id) => !matches.includes(id));
    draft.value = {
      ...state,
      ids: checked ? [...remaining, ...matches] : remaining,
      reviewed: checked
        ? [
            ...new Set([
              ...state.reviewed,
              ...matches.map((id) => findings[id].term),
            ]),
          ]
        : state.reviewed,
    };
  });
  return (
    <section class="hg-batch-workspace" aria-labelledby="batch-title">
      <div class="hg-work-heading">
        <button type="button" class="hg-index-back" onClick$={onBack$}>
          <Icon name="arrow-left" size={15} /> Back to proof
        </button>
        <h1 class="hg-title" id="batch-title" tabIndex={-1}>
          Bulk proof
        </h1>
        <div class="hg-work-commit">
          <span class="hg-batch-total" role="status" aria-atomic="true">
            {selected.length} selected · {ruleCount}{" "}
            {ruleCount === 1 ? "rule" : "rules"}
          </span>
          <button
            type="button"
            class="btn-press"
            onClick$={onApply$}
            disabled={!selected.length || !!invalid}
          >
            <Icon name="checklist" /> {dirty.length ? "Save & apply" : "Apply"}{" "}
            {selected.length}{" "}
            {selected.length === 1 ? "correction" : "corrections"}
          </button>
        </div>
      </div>
      <div class="hg-work-spread">
        <aside class="hg-rule-desk" aria-label="Rule editor">
          <h2>House rule</h2>
          <label class="hg-work-field">
            Edit rule
            <select
              value={active}
              onChange$={(_, el) => {
                const state = draft.value;
                if (!state) return;
                const key = el.value as Term;
                draft.value = {
                  ...state,
                  active: key,
                  reviewed: [...new Set([...state.reviewed, key])],
                };
                saved.value = "";
              }}
            >
              {(Object.keys(standards) as Term[])
                .sort((a, b) => standards[a][1].localeCompare(standards[b][1]))
                .map((key) => (
                  <option key={key} selected={key === active} value={key}>
                    {standards[key][1]}
                  </option>
                ))}
            </select>
          </label>
          <label class="hg-work-field">
            Replace “{active}” with
            <input
              type="text"
              value={value}
              aria-invalid={!validWording(active, value)}
              aria-describedby="batch-wording-help"
              onInput$={(_, el) => {
                const state = draft.value;
                if (state)
                  draft.value = {
                    ...state,
                    wording: { ...state.wording, [state.active]: el.value },
                  };
                saved.value = "";
              }}
            />
          </label>
          <p id="batch-wording-help" class="hg-work-help">
            {!validWording(active, value)
              ? "Enter wording different from the original."
              : standards[active][2]}
          </p>
          <button
            type="button"
            class="hg-batch-link"
            disabled={!validWording(active, value) || value.trim() === stored}
            onClick$={() => {
              const state = draft.value;
              if (!state) return;
              const key = state.active,
                text = state.wording[key]?.trim();
              if (!text || !validWording(key, text)) return;
              rules.value = { ...rules.value, [key]: text };
              saved.value = saveSampleRule(key, text)
                ? "Wording saved"
                : "Saved for this visit";
            }}
          >
            <Icon name={saved.value ? "check" : "save"} size={15} />
            {saved.value || "Save wording only"}
          </button>
          {matches.length > 0 && (
            <label class="hg-batch-rule hg-active-matches">
              <RuleCheckbox
                label={"Include open matches for " + standards[active][1]}
                count={included}
                total={matches.length}
                onChoose$={(checked) =>
                  choose(
                    matches.map((item) => item.id),
                    checked,
                  )
                }
              />
              Include open matches{" "}
              <small>
                {included}/{matches.length}
              </small>
            </label>
          )}
          {!included && (
            <div class="hg-rule-example">
              <small>Rule preview</small>
              <p>
                {example.lead}
                <ins>{validWording(active, value) ? value.trim() : active}</ins>
                {example.tail}
              </p>
              {!matches.length && (
                <p>
                  All matches have been applied. Reopen a footnote to change its
                  wording.
                </p>
              )}
            </div>
          )}
          {invalid && invalid !== active && (
            <p class="hg-work-help">
              Check the replacement for {standards[invalid][1]} before applying.
            </p>
          )}
          {available.length > 0 && (
            <details class="hg-batch-rules">
              <summary>Choose rules for this batch</summary>
              <button
                type="button"
                class="hg-batch-link"
                onClick$={() =>
                  choose(
                    available.map((item) => item.id),
                    selected.length !== available.length,
                  )
                }
              >
                {selected.length === available.length
                  ? "Clear selection"
                  : "Select all"}
              </button>
              {terms.map((key) => {
                const group = available.filter((item) => item.term === key);
                const count = group.filter((item) =>
                  ids.includes(item.id),
                ).length;
                return (
                  <label class="hg-batch-rule" key={key}>
                    <RuleCheckbox
                      label={"Select all " + standards[key][1] + " passages"}
                      count={count}
                      total={group.length}
                      onChoose$={(checked) =>
                        choose(
                          group.map((item) => item.id),
                          checked,
                        )
                      }
                    />
                    <span>{standards[key][1]}</span>
                    <small>
                      {count}/{group.length}
                    </small>
                  </label>
                );
              })}
            </details>
          )}
        </aside>
        <section class="hg-live-proof" aria-label="Manuscript preview">
          <header>
            <h2>Manuscript preview</h2>
            <div
              class="hg-preview-views"
              role="group"
              aria-label="Preview display"
            >
              <button
                type="button"
                aria-pressed={!clean.value}
                onClick$={() => (clean.value = false)}
              >
                <Icon name="edit" size={14} /> Show edits
              </button>
              <button
                type="button"
                aria-pressed={clean.value}
                onClick$={() => (clean.value = true)}
              >
                <Icon name="book-open" size={14} /> Clean copy
              </button>
            </div>
          </header>
          {!preview.length && (
            <p class="hg-work-help">No open passages for this rule.</p>
          )}
          {sections.map(([section], page) => {
            const lines = preview.filter((item) => item.page === page);
            if (!lines.length) return null;
            return (
              <section
                key={section}
                class="hg-preview-section"
                aria-label={section}
              >
                <h3>{section}</h3>
                {clean.value
                  ? [0, 3].map((start) => (
                      <p class="hg-clean-paragraph" key={start}>
                        {findings
                          .filter((item) => item.page === page)
                          .slice(start, start + 3)
                          .map(
                            (item) =>
                              item.lead +
                              (proofCopy[item.id] ?? item.term) +
                              item.tail,
                          )
                          .join(" ")}
                      </p>
                    ))
                  : lines.map((item) => {
                      const checked = ids.includes(item.id);
                      const proposed = proofCopy[item.id];
                      return (
                        <label class="hg-batch-line" key={item.id}>
                          <input
                            type="checkbox"
                            checked={checked}
                            aria-label={
                              section + " · Footnote " + (item.id + 1)
                            }
                            onChange$={(_, el) => choose([item.id], el.checked)}
                          />
                          <span>
                            {item.lead}
                            {proposed === undefined ? (
                              item.term
                            ) : (
                              <>
                                <del>{item.term}</del> <ins>{proposed}</ins>
                              </>
                            )}
                            {item.tail}
                            <sup aria-hidden="true">{item.id + 1}</sup>
                          </span>
                        </label>
                      );
                    })}
              </section>
            );
          })}
        </section>
      </div>
    </section>
  );
});
