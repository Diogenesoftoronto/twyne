import {
  component$,
  useSignal,
  useVisibleTask$,
  type Signal,
} from "@qwik.dev/core";
import { useConvexClient } from "../../../utils/convex-context";
import { askExtraction } from "../../../utils/extraction-client";
import {
  askLocalExtraction,
  localExtractionModel,
} from "../../../utils/local-extraction";
import { askJudgement } from "../../../utils/judgement-client";
import {
  loadAiSettingsFromIdb,
  loadFolioContentFromIdb,
} from "../../../utils/idb";
import { assembleContextStack } from "../../../utils/house-model";
import {
  HOUSE_CHANGED_EVENT,
  loadHouseState,
} from "../../../utils/house-store";
import { manuscriptText } from "../../../../convex/lib/publicationStyle";
import {
  reviewHouseStyle,
  type StyleRule,
} from "../../../utils/house-style-feedback";

export const StyleFeedback = component$<{
  folioId: string;
  manuscript: string;
  required: Signal<string>;
  banned: Signal<string>;
  canEdit: boolean;
}>(({ folioId, manuscript, required, banned, canEdit }) => {
  const client = useConvexClient();
  const charter = useSignal<StyleRule[]>([]);
  const exploring = useSignal(false);
  const selected = useSignal("");
  const busy = useSignal(false),
    error = useSignal("");
  const report = useSignal<{
    selection: string;
    result: Awaited<ReturnType<typeof reviewHouseStyle>>;
  } | null>(null);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup }) => {
      let active = true;
      const read = async () => {
        const house = await loadHouseState();
        if (active)
          charter.value = assembleContextStack(house, folioId, null)
            .charter.filter((item) => !item.occurrenceException)
            .map((item) => ({
              kind: "Charter standard",
              text: item.severity + " · " + item.text,
            }));
      };
      void read();
      window.addEventListener(HOUSE_CHANGED_EVENT, read);
      cleanup(() => {
        active = false;
        window.removeEventListener(HOUSE_CHANGED_EVENT, read);
      });
    },
    { strategy: "document-ready" },
  );
  const rules: StyleRule[] = [...charter.value];
  if (canEdit) {
    for (const [kind, value] of [
      ["Required term", required.value],
      ["Banned phrase", banned.value],
    ] as const) {
      for (const term of new Set(
        value
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
      ))
        rules.push({ kind, text: term });
    }
  }
  const rule = exploring.value
    ? null
    : (rules.find((item) => JSON.stringify(item) === selected.value) ??
      rules[0] ??
      null);
  const selection = rule
    ? JSON.stringify(rule)
    : exploring.value
      ? "explore"
      : "";
  const feedback =
    report.value?.selection === selection ? report.value.result : null;
  const target = feedback?.suggestedList === "required" ? required : banned;
  const alreadyListed =
    !!feedback?.quote &&
    [required.value, banned.value].some((s) =>
      s
        .split("\n")
        .some(
          (line) => line.trim().toLowerCase() === feedback.quote!.toLowerCase(),
        ),
    );
  return (
    <section id="style-feedback">
      <header class="style-mast">
        <span class="style-label">House style</span>
        <h2>{manuscript}</h2>
      </header>
      <div class="style-modes" role="group" aria-label="House style tools">
        <button
          type="button"
          aria-pressed={!exploring.value}
          onClick$={() => {
            exploring.value = false;
            error.value = "";
          }}
        >
          Review a rule
        </button>
        <button
          type="button"
          aria-pressed={exploring.value}
          onClick$={() => {
            exploring.value = true;
            error.value = "";
          }}
        >
          Explore terminology
        </button>
      </div>
      <div class="style-controls">
        {exploring.value ? (
          <p>
            Find wording worth standardizing across future releases. You decide
            which suggestions to save.
          </p>
        ) : rules.length ? (
          <label>
            <span class="style-label">Rule to review</span>
            <select
              value={selection}
              onChange$={(_, el) => {
                selected.value = el.value;
                error.value = "";
              }}
            >
              {rules.map((item, i) => (
                <option key={i} value={JSON.stringify(item)}>
                  {item.kind === "Charter standard"
                    ? item.text.replace(/^(must|prefer) · /, "")
                    : item.kind + " · " + item.text}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p>
            Add a standard to your{" "}
            <a class="underline" href="/house/">
              House charter
            </a>{" "}
            to check it against this manuscript.
          </p>
        )}
        <button
          type="button"
          class="style-run"
          disabled={busy.value || (!exploring.value && !rule)}
          onClick$={async () => {
            if (busy.value) return;
            busy.value = true;
            error.value = "";
            report.value = null;
            try {
              const [html, settings] = await Promise.all([
                loadFolioContentFromIdb(folioId),
                loadAiSettingsFromIdb(),
              ]);
              const local = settings && localExtractionModel(settings);
              const result = await reviewHouseStyle(
                manuscriptText(html),
                rule,
                (request) =>
                  local
                    ? askLocalExtraction(request, local)
                    : settings?.localExtraction
                      ? Promise.resolve({ ok: false })
                      : askExtraction(client.value, request),
                (request) =>
                  askJudgement(
                    client.value,
                    request,
                    settings?.judgement ?? null,
                  ),
              );
              report.value = { selection, result };
            } catch (e) {
              error.value =
                e instanceof Error ? e.message : "Feedback is unavailable.";
            } finally {
              busy.value = false;
            }
          }}
        >
          {busy.value
            ? "Reading manuscript…"
            : exploring.value
              ? "Look for a reusable term"
              : "Check selected rule"}
        </button>
      </div>
      <details class="style-method">
        <summary>How this review works</summary>
        <p>
          Extraction finds a passage from this manuscript. System One reads the
          excerpt and rule and returns an editorial assessment.
        </p>
      </details>
      <div aria-live="polite" class="style-result">
        {error.value && <p>{error.value}</p>}
        {feedback && (
          <>
            {feedback.partial && (
              <p>Feedback covers a sample of this manuscript.</p>
            )}
            <div class="style-spread">
              <div>
                <h3 class="style-label">
                  {rule ? "Manuscript excerpt" : "Candidate term"}
                </h3>
                {feedback.quote ? (
                  <blockquote>{feedback.quote}</blockquote>
                ) : (
                  <p>
                    {feedback.extractionUnavailable
                      ? "Extraction is unavailable."
                      : "No supporting passage found."}
                  </p>
                )}
              </div>
              <aside>
                <h3 class="style-label">Editorial note</h3>
                {feedback.passage && (
                  <p class="style-verdict">{feedback.passage}</p>
                )}
                {feedback.advice && <p>{feedback.advice}</p>}
                {feedback.judgementUnavailable && (
                  <p>System One feedback is unavailable.</p>
                )}
                {canEdit && feedback.suggestedList && !alreadyListed && (
                  <button
                    type="button"
                    class="btn-paper"
                    onClick$={() => {
                      target.value = [target.value.trimEnd(), feedback.quote]
                        .filter(Boolean)
                        .join("\n");
                    }}
                  >
                    Add to{" "}
                    {feedback.suggestedList === "required"
                      ? "required terms"
                      : "banned phrases"}{" "}
                    for review
                  </button>
                )}
                {canEdit && feedback.suggestedList && alreadyListed && (
                  <p>
                    This phrase is in your House style form. Use Save house
                    style to keep edits.
                  </p>
                )}
              </aside>
            </div>
          </>
        )}
      </div>
    </section>
  );
});
