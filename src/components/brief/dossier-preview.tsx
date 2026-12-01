import {
  component$,
  useSignal,
  useVisibleTask$,
  type PropFunction,
} from "@qwik.dev/core";
import type {
  DossierAttachment,
  DossierCheckResult,
  DossierProbe,
  ProjectInterviewAnswers,
} from "../../types";
import { isAnswered, probeAnswerText } from "../../utils/dossier-probes";
import type { BriefEdition } from "../../utils/brief-history";
import { countWords } from "../../utils/document";
import { particularForFocus } from "../../utils/form-probes";
import {
  BEARING_LABELS,
  FIELD_DEPARTMENTS,
  LOAD_BEARING,
} from "../../utils/brief-facets";
import {
  standingFromViews,
  type BriefStanding,
  type FirstQuestion,
  type StrengthView,
  type Tension,
} from "../../utils/brief-strength";
import { dossierIcon } from "./dossier-icons";
import { AnswerStrength } from "./answer-strength";

const FIELD_LABELS: Record<keyof ProjectInterviewAnswers, string> = {
  workingTitle: "Working title",
  format: "Format",
  audience: "Audience",
  goal: "Goal",
  tone: "Tone",
  constraints: "Non-negotiables",
  successSignal: "Success signal",
};

const FIELD_ORDER: Array<keyof ProjectInterviewAnswers> = [
  "workingTitle",
  "format",
  "audience",
  "goal",
  "tone",
  "constraints",
  "successSignal",
];

interface DossierPreviewProps {
  answers: ProjectInterviewAnswers;
  probes: DossierProbe[];
  attachments: DossierAttachment[];
  activeField?: keyof ProjectInterviewAnswers;
  existingMaterialWords?: number;
  existingProse?: string;
  mode: "first-run" | "refine";
  onReference$?: PropFunction<(kind: DossierAttachment["kind"]) => void>;
  onPaste$?: PropFunction<() => void>;
  onUpload$?: PropFunction<(event: Event) => void>;
  onParticulars$?: PropFunction<(id?: string) => void>;
  draftReview?: DossierCheckResult | null;
  draftReviewLoading?: boolean;
  draftReviewError?: string | null;
  /**
   * Optional per-field marker class. The conversation surface uses it to show
   * how confident the room is in a field it inferred from talk rather than
   * from a typed answer; the form leaves it unset, because a field the writer
   * typed themselves has nothing to be uncertain about.
   */
  fieldTone?: Partial<Record<keyof ProjectInterviewAnswers, string>>;
  /** Interview status on the current edition, above its working title. */
  caption?: string;
  editions?: BriefEdition[];
  /** Live answer strength per field; omitted, the working copy shows no meter. */
  strengths?: Partial<Record<keyof ProjectInterviewAnswers, StrengthView>>;
  /** Fields Jev is reading right now. */
  strengthReading?: Partial<Record<keyof ProjectInterviewAnswers, boolean>>;
  /** Probability that a stranger could write the piece from this brief. */
  briefSufficiency?: number | null;
  /** Reader, goal and landing; derived from `strengths` when omitted. */
  standing?: BriefStanding;
  /** What a stranger handed this brief would ask first. */
  firstQuestion?: FirstQuestion | null;
  /** Two answers that pull against each other. */
  tension?: Tension | null;
  /** The Particular the writer just answered; its row stamps and scrolls into view. */
  recentProbeId?: string | null;
  /** Bumped per answer so repeated answers to one Particular replay the stamp. */
  recentProbeRevision?: number;
  onJumpToField$?: PropFunction<(field: keyof ProjectInterviewAnswers) => void>;
  onReadDraft$?: PropFunction<() => void>;
  onApplyObservation$?: PropFunction<(index: number) => void>;
  onDismissObservation$?: PropFunction<(index: number) => void>;
}

/** Mark an actual count change, keeping initial and historical views still. */
const DossierCount = component$<{
  count: number;
  text: string;
  stamp?: boolean;
}>((props) => {
  const element = useSignal<HTMLSpanElement>();
  const previous = useSignal(props.count);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const count = track(() => props.count);
    if (previous.value === count) return;
    previous.value = count;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = element.value?.animate(
      [
        { opacity: 0.55, translate: "0 -2px" },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: 220, easing: "ease-out" },
    );
    cleanup(() => animation?.cancel());
  });
  return (
    <span
      ref={element}
      aria-live={props.stamp ? "polite" : undefined}
      aria-atomic={props.stamp ? "true" : undefined}
      class={
        props.stamp
          ? "stamp shrink-0 !px-2 !py-[0.15rem] !text-[0.55rem]"
          : "dossier-count"
      }
    >
      {props.text}
    </span>
  );
});

export const DossierPreview = component$((props: DossierPreviewProps) => {
  const selectedEditionId = useSignal<string | null>(null);
  const selectedEdition = props.editions?.find(
    (edition) => edition.id === selectedEditionId.value,
  );
  const answers = selectedEdition?.brief.answers ?? props.answers;
  const probes = selectedEdition
    ? (selectedEdition.brief.probes ?? [])
    : props.probes;
  const attachments = selectedEdition
    ? (selectedEdition.brief.attachments ?? [])
    : props.attachments;
  const answeredProbes = probes.filter(isAnswered);
  const strengths = selectedEdition ? undefined : props.strengths;
  const filled = FIELD_ORDER.filter((field) => answers[field].trim());
  const reviewed = filled.filter(
    (field) => strengths?.[field]?.source === "jev",
  );
  const proseText = selectedEdition
    ? (selectedEdition.brief.existingProse?.text ?? "")
    : props.existingProse;
  const proseWords =
    proseText === undefined
      ? props.existingMaterialWords
      : countWords(proseText);
  const standing =
    props.standing ??
    standingFromViews(strengths ?? {}, {
      sufficiency: props.briefSufficiency ?? null,
      contradiction: null,
    });
  const firstQuestion = selectedEdition ? null : props.firstQuestion;
  const matched =
    firstQuestion && props.onParticulars$
      ? particularForFocus(probes, firstQuestion)
      : undefined;
  const openProbe =
    matched && isAnswered(matched)
      ? probes.find((probe) => !isAnswered(probe))
      : matched;
  const prompt = matched ? openProbe?.prompt : firstQuestion?.question;
  const tension = selectedEdition ? null : props.tension;
  const clip = (text: string) =>
    text.length > 64 ? `${text.slice(0, 63).trimEnd()}…` : text;
  const department = (field: keyof ProjectInterviewAnswers) =>
    `${FIELD_DEPARTMENTS[field].numeral}. ${FIELD_DEPARTMENTS[field].name}`;
  const hasReview =
    !selectedEdition &&
    (props.draftReview !== undefined || !!props.onReadDraft$);
  const observations = props.draftReview?.observations ?? [];

  return (
    <section class="dossier-overview" aria-labelledby="atr-title">
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="dept-label">
            {selectedEdition
              ? "Earlier edition"
              : (props.caption ??
                (props.mode === "refine"
                  ? "Edition · Revised"
                  : "Working copy"))}
          </p>
          <h1
            id="atr-title"
            class="dossier-heading mt-0.5 text-[1.15rem] leading-tight text-[var(--color-ink)]"
            style={{
              fontFamily: "var(--font-display)",
              fontWeight: 700,
              letterSpacing: "-0.015em",
            }}
          >
            {answers.workingTitle.trim() || "Untitled dossier"}
          </h1>
        </div>
        <DossierCount
          key={selectedEdition?.id ?? "working"}
          stamp
          count={filled.length}
          text={`${filled.length} / ${FIELD_ORDER.length} filled`}
        />
      </div>

      {props.editions && props.editions.length > 0 && (
        <details class="mt-2 border-y border-[var(--color-paper-3)] py-1.5">
          <summary class="cursor-pointer text-[0.65rem] tracking-[0.12em] text-[var(--color-ink-muted)]">
            Earlier editions · {props.editions.length}
          </summary>
          <p class="mt-1 text-[0.6rem] text-[var(--color-ink-muted)]">
            Saved on this device.
          </p>
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              class={`border px-2 py-1 text-left text-[0.65rem] ${
                selectedEdition ? "border-[var(--color-paper-3)]" : "field-live"
              }`}
              aria-pressed={!selectedEdition}
              onClick$={() => (selectedEditionId.value = null)}
            >
              Current brief
            </button>
            {props.editions.map((edition) => (
              <button
                key={edition.id}
                type="button"
                class={`border px-2 py-1 text-left text-[0.65rem] ${
                  selectedEdition?.id === edition.id
                    ? "field-live"
                    : "border-[var(--color-paper-3)]"
                }`}
                aria-pressed={selectedEdition?.id === edition.id}
                onClick$={() => (selectedEditionId.value = edition.id)}
                title={new Date(edition.savedAt).toLocaleString()}
              >
                {edition.brief.answers.workingTitle.trim() || "Untitled"} ·{" "}
                {new Date(edition.savedAt).toLocaleDateString()}
              </button>
            ))}
          </div>
          {selectedEdition && (
            <p class="mt-1 text-[0.6rem] text-[var(--color-ink-muted)]">
              Read-only edition saved{" "}
              {new Date(selectedEdition.savedAt).toLocaleString()}.
            </p>
          )}
        </details>
      )}

      {firstQuestion && prompt && (
        <div class="dossier-question">
          <em>{prompt}</em>
          {openProbe ? (
            <button
              type="button"
              class="dossier-action"
              onClick$={() => props.onParticulars$?.(openProbe.id)}
            >
              {dossierIcon("View answers")} Answer question
            </button>
          ) : (
            props.onJumpToField$ && (
              <button
                class="dossier-action"
                type="button"
                onClick$={() => props.onJumpToField$?.(firstQuestion.field)}
              >
                {dossierIcon("Edit success signal")} Edit{" "}
                {FIELD_LABELS[firstQuestion.field].toLowerCase()}
              </button>
            )
          )}
        </div>
      )}
      {strengths && filled.length > 0 && (
        <details class="dossier-diagnostics">
          <summary>
            {reviewed.length
              ? `${reviewed.length} of ${filled.length} reviewed`
              : "First estimates"}
          </summary>
          <p>
            {reviewed.length === filled.length
              ? "Each bar reflects a review of the current answer."
              : "Bars estimate specificity as you write. A review updates the bar for that answer."}
          </p>
          <div class="brief-standing__row" role="status">
            <span
              class="brief-standing__bearing"
              aria-label="The three answers the draft is measured against"
            >
              {LOAD_BEARING.map((field) => (
                <span
                  key={field}
                  title={
                    standing.held[field]
                      ? `${BEARING_LABELS[field]} holds`
                      : `${BEARING_LABELS[field]} is ${(strengths[field]?.label ?? "Missing").toLowerCase()}`
                  }
                >
                  <i
                    class="brief-standing__dot"
                    data-held={standing.held[field] ? "true" : undefined}
                    aria-hidden="true"
                  />
                  {BEARING_LABELS[field]}
                  <span class="sr-only">
                    {standing.held[field]
                      ? " holds"
                      : ` is ${(strengths[field]?.label ?? "Missing").toLowerCase()}`}
                  </span>
                </span>
              ))}
            </span>
            {props.briefSufficiency != null && (
              <span title="How likely a writer who has never met you could write this piece from the brief alone">
                Stranger could write it ·{" "}
                <b>
                  {props.briefSufficiency >= 0.7
                    ? "likely"
                    : props.briefSufficiency >= 0.4
                      ? "maybe"
                      : "not yet"}
                </b>
              </span>
            )}
          </div>
          {tension && (
            <p class="brief-standing__say">
              <span class="brief-standing__kicker">These two pull apart</span>
              {([tension.a, tension.b] as const).map((field, index) => (
                <>
                  {index === 1 && " against "}
                  {props.onJumpToField$ ? (
                    <button
                      type="button"
                      class="brief-standing__link"
                      onClick$={() => props.onJumpToField$?.(field)}
                    >
                      {department(field)}
                    </button>
                  ) : (
                    department(field)
                  )}{" "}
                  <q>{clip(tension.values[index])}</q>
                </>
              ))}
              . {tension.reason}
            </p>
          )}
        </details>
      )}

      <div class="dossier-fields">
        {FIELD_ORDER.map((field) => {
          const active = !selectedEdition && props.activeField === field;
          const value = answers[field].trim();
          const editable = !selectedEdition && !!props.onJumpToField$;
          const previewValue =
            field !== "workingTitle" &&
            (active ||
              field ===
                (matched ? openProbe?.relatesTo : firstQuestion?.field));

          const contents = (
            <>
              {dossierIcon(field)}
              <span class="dossier-field-name">
                {FIELD_LABELS[field]}
                {!selectedEdition && props.fieldTone?.[field] && (
                  <i
                    class={`inline-block ml-1 h-1.5 w-1.5 rounded-full ${props.fieldTone[field]}`}
                  />
                )}
                {previewValue && value && <em>{value}</em>}
                {!value && <em>Not decided yet</em>}
              </span>
              {value && strengths?.[field] && (
                <AnswerStrength
                  strength={strengths[field]!}
                  reading={props.strengthReading?.[field]}
                  variant="compact"
                />
              )}
            </>
          );
          const style = `dossier-field ${tension && (field === tension.a || field === tension.b) ? "brief-field--tension" : ""}`;
          return editable ? (
            <button
              key={field}
              type="button"
              class={style}
              aria-current={active ? "step" : undefined}
              title={value || undefined}
              onClick$={() => props.onJumpToField$?.(field)}
            >
              {contents}
            </button>
          ) : value ? (
            <details key={field} class="dossier-readonly">
              <summary class={style}>{contents}</summary>
              <p>{value}</p>
            </details>
          ) : (
            <div key={field} class={style}>
              {contents}
            </div>
          );
        })}
      </div>
      <h2 class="dossier-support-title">Supporting material</h2>
      <div class="dossier-material">
        <span>
          {dossierIcon("References")} References{" "}
          <DossierCount
            key={selectedEdition?.id ?? "working"}
            count={attachments.length}
            text={`${attachments.length} ${attachments.length === 1 ? "source" : "sources"}`}
          />
        </span>
        {!selectedEdition && props.onReference$ && (
          <div class="dossier-actions">
            {(["link", "document"] as const).map((kind) => {
              const label = kind === "link" ? "Link" : "Document";
              return (
                <button
                  key={kind}
                  class="dossier-action"
                  type="button"
                  aria-label={`Add ${kind} reference`}
                  onClick$={() => props.onReference$?.(kind)}
                >
                  {dossierIcon(label)} {label}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {attachments.length > 0 && (
        <details class="dossier-diagnostics">
          <summary>Filed references</summary>
          <ul>
            {attachments.map((item) => (
              <li key={item.id}>
                {item.title} · {item.why}
              </li>
            ))}
          </ul>
        </details>
      )}
      {proseWords !== undefined && (
        <div class="dossier-material">
          <span>
            {dossierIcon("Existing prose")} Existing prose{" "}
            <small>
              {proseWords} {proseWords === 1 ? "word" : "words"}
            </small>
          </span>
          <div class="dossier-actions">
            {!selectedEdition && props.onPaste$ && (
              <button
                type="button"
                class="dossier-action"
                onClick$={props.onPaste$}
              >
                {dossierIcon("Paste")} {proseWords ? "Edit prose" : "Paste"}
              </button>
            )}
            {!selectedEdition && props.onUpload$ && (
              <label class="dossier-action dossier-upload">
                {dossierIcon("Upload")} Upload
                <input
                  aria-label="Upload existing prose"
                  type="file"
                  accept=".txt,.md,.markdown,.html,.htm,text/plain,text/markdown,text/html"
                  onChange$={props.onUpload$}
                />
              </label>
            )}
          </div>
        </div>
      )}
      {proseWords && (selectedEdition || !props.onPaste$) && proseText ? (
        <details class="dossier-diagnostics">
          <summary>Read prose</summary>
          <p class="whitespace-pre-wrap break-words py-2 text-sm text-[var(--color-ink)]">
            {proseText}
          </p>
        </details>
      ) : null}
      <div class="dossier-material">
        <span>
          {dossierIcon("Particulars")} Particulars{" "}
          <small
            data-probe-row={
              selectedEdition ? undefined : (props.recentProbeId ?? undefined)
            }
            key={props.recentProbeRevision}
            class={
              !selectedEdition && props.recentProbeId
                ? "probe-filed-flash"
                : undefined
            }
          >
            {probes.length
              ? `${answeredProbes.length}/${probes.length} answered`
              : "Optional"}
          </small>
        </span>
        {!selectedEdition && props.onParticulars$ && (
          <button
            class="dossier-action"
            type="button"
            onClick$={() => props.onParticulars$?.()}
          >
            {dossierIcon("View answers")}{" "}
            {probes.length && answeredProbes.length === probes.length
              ? "View answers"
              : "Open questions"}
          </button>
        )}
      </div>
      {probes.length > 0 &&
        (selectedEdition ||
          !props.onParticulars$ ||
          answeredProbes.length > 0) && (
          <details class="dossier-diagnostics">
            <summary>
              {!selectedEdition && props.onParticulars$
                ? "Your answers"
                : "View particulars"}
            </summary>
            <ol class="mt-1 space-y-0.5">
              {probes.map((probe, index) => {
                if (
                  !selectedEdition &&
                  props.onParticulars$ &&
                  !isAnswered(probe)
                )
                  return null;
                const recent =
                  !props.onParticulars$ &&
                  !selectedEdition &&
                  props.recentProbeId === probe.id;
                return (
                  <li
                    key={
                      recent
                        ? `${probe.id}:${props.recentProbeRevision ?? 0}`
                        : probe.id
                    }
                    data-probe-row={props.onParticulars$ ? undefined : probe.id}
                    class={[
                      "flex gap-1.5 py-1 text-sm leading-normal text-[var(--color-ink-light)]",
                      recent && "probe-filed-flash",
                    ]}
                    style={{ fontFamily: "var(--font-serif)" }}
                  >
                    <span
                      class="shrink-0 text-[var(--color-vermilion)]"
                      style={{ fontFamily: "var(--font-typewriter)" }}
                    >
                      {isAnswered(probe) ? "✓" : `${index + 1}.`}
                    </span>
                    <span class="min-w-0">
                      {isAnswered(probe) ? (
                        <>
                          {!selectedEdition && props.onParticulars$ ? (
                            <button
                              type="button"
                              class="particular-answer-link"
                              onClick$={() => props.onParticulars$?.(probe.id)}
                            >
                              {probe.prompt}
                            </button>
                          ) : (
                            <span class="block text-[var(--color-ink-muted)]">
                              {probe.prompt}
                            </span>
                          )}
                          <span class="block text-[var(--color-ink)]">
                            {probeAnswerText(probe)}
                          </span>
                        </>
                      ) : (
                        <>
                          <span class="text-[var(--color-ink-muted)]">
                            {probe.prompt}
                          </span>{" "}
                          <span class="italic text-[var(--color-ink-muted)]">
                            Awaiting an answer.
                          </span>
                        </>
                      )}
                    </span>
                  </li>
                );
              })}
            </ol>
          </details>
        )}

      {hasReview && (
        <section class="mt-2.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] px-2.5 py-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0">
              <p class="dept-label !text-[0.55rem]">Draft alignment</p>
            </div>
            {props.onReadDraft$ && (
              <button
                type="button"
                onClick$={props.onReadDraft$}
                disabled={props.draftReviewLoading}
                class="dossier-action dossier-action-dark disabled:opacity-40"
              >
                {dossierIcon("Read my draft")}{" "}
                {props.draftReviewLoading ? "Reading draft…" : "Read my draft"}
              </button>
            )}
          </div>

          {props.draftReviewLoading && (
            <p
              class="mt-2 flex items-center gap-2 text-[0.7rem] text-[var(--color-ink-muted)]"
              style={{ fontFamily: "var(--font-typewriter)" }}
              role="status"
            >
              <span
                class="h-2 w-2 rounded-full bg-[var(--color-mustard)] interview-stream-pulse"
                aria-hidden="true"
              />
              Comparing the manuscript with all seven dossier fields.
            </p>
          )}

          {props.draftReviewError && (
            <p
              class="mt-2 border border-[var(--color-vermilion)] bg-[color-mix(in_srgb,var(--color-vermilion)_7%,var(--color-paper))] px-2.5 py-1.5 text-[0.72rem] leading-[1.45] text-[var(--color-ink)]"
              style={{ fontFamily: "var(--font-serif)" }}
              role="alert"
            >
              {props.draftReviewError}
            </p>
          )}

          {!props.draftReviewLoading &&
            props.draftReview &&
            observations.length === 0 && (
              <p
                class="mt-2 border border-[var(--color-accent-green)] bg-[color-mix(in_srgb,var(--color-accent-green)_8%,var(--color-paper))] px-2.5 py-1.5 text-[0.72rem] leading-[1.45] text-[var(--color-ink-light)]"
                style={{ fontFamily: "var(--font-serif)" }}
                role="status"
              >
                No drift found. The current manuscript still matches the
                dossier.
              </p>
            )}

          {observations.map((observation, index) => (
            <article
              key={`${observation.field}-${observation.suggested}-${index}`}
              class="mt-2 border border-[var(--color-paper-3)] bg-[var(--color-paper-soft)] px-2.5 py-2 folio-shift"
            >
              <p class="dept-label !text-[0.55rem]">
                {FIELD_LABELS[observation.field]}
              </p>
              <p
                class="mt-1 text-[0.74rem] leading-[1.45] text-[var(--color-ink)]"
                style={{ fontFamily: "var(--font-serif)" }}
              >
                {observation.reason}
              </p>
              <dl class="mt-1.5 grid gap-1.5 text-[0.7rem] sm:grid-cols-2">
                <div class="border border-[var(--color-paper-3)] bg-[var(--color-paper)] px-2 py-1.5">
                  <dt class="dept-label !text-[0.55rem]">Filed now</dt>
                  <dd class="mt-0.5 leading-[1.4] text-[var(--color-ink-light)]">
                    {observation.current ||
                      props.answers[observation.field] ||
                      "Not filed"}
                  </dd>
                </div>
                <div class="border border-[var(--color-mustard)] bg-[var(--color-paper)] px-2 py-1.5">
                  <dt class="dept-label !text-[0.55rem]">Suggested</dt>
                  <dd class="mt-0.5 leading-[1.4] text-[var(--color-ink)]">
                    {observation.suggested}
                  </dd>
                </div>
              </dl>
              <div class="mt-1.5 flex flex-wrap items-center gap-2">
                {observation.suggested && props.onApplyObservation$ && (
                  <button
                    type="button"
                    onClick$={() => props.onApplyObservation$?.(index)}
                    class="btn-press !px-2.5 !py-1 !text-[0.65rem]"
                  >
                    Apply to dossier
                  </button>
                )}
                {props.onDismissObservation$ && (
                  <button
                    type="button"
                    onClick$={() => props.onDismissObservation$?.(index)}
                    class="btn-paper !px-2.5 !py-1 !text-[0.65rem]"
                  >
                    Dismiss suggestion
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
      )}
    </section>
  );
});
