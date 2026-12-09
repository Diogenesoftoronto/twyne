import {
  $,
  component$,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
  type PropFunction,
} from "@qwik.dev/core";
import styles from "./confirm-email-sheet.css?inline";
import {
  addressLabel,
  applyCodeBackspace,
  applyCodeInput,
  CODE_LENGTH,
  codeValue,
  emptyCode,
  formatCountdown,
  secondsUntil,
  type ConfirmEmailStep,
} from "../../utils/confirm-email";

export type ConfirmEmailBusy =
  | "confirm"
  | "resend"
  | "change"
  | "continue"
  | null;

export interface ConfirmEmailNotice {
  tone: "error" | "info";
  text: string;
  /** Matches the log line, for "contact support". */
  referenceId?: string;
}

export interface ConfirmEmailSheetProps {
  open: boolean;
  step: ConfirmEmailStep;
  /**
   * `account`: the writer is signed in, so codes and resends work in place.
   * `sign-in`: no Twyne session yet; offer the hosted page and a fresh
   * sign-in instead.
   */
  mode?: "account" | "sign-in";
  emailHint?: string | null;
  /** Hosted confirmation page with `return_to` already set. */
  portalUrl?: string | null;
  /** Epoch ms when "Resend" becomes available. */
  resendAvailableAt?: number | null;
  busy?: ConfirmEmailBusy;
  notice?: ConfirmEmailNotice | null;
  /** Shown on the success button, e.g. "Back to sharing". */
  resumeLabel?: string;
  /** Bumped by the host to clear the code boxes (e.g. after a wrong code). */
  resetKey?: number;
  /** Fixed clock for stories and screenshots. */
  now?: number;
  onSubmitCode$?: PropFunction<(code: string) => void>;
  onResend$?: PropFunction<() => void>;
  onShowChange$?: PropFunction<() => void>;
  onChangeEmail$?: PropFunction<(email: string) => void>;
  onBackToCode$?: PropFunction<() => void>;
  onOpenPortal$?: PropFunction<() => void>;
  /** "I've confirmed": re-check (account) or sign in again (sign-in). */
  onContinue$?: PropFunction<() => void>;
  onSwitchAccount$?: PropFunction<() => void>;
  onDone$?: PropFunction<() => void>;
  onClose$?: PropFunction<() => void>;
}

const TITLE_ID = "confirm-email-title";
const DESCRIPTION_ID = "confirm-email-description";

const STEP_TITLES: Record<ConfirmEmailStep, string> = {
  loading: "Confirm your email",
  code: "Confirm your email",
  change: "Use a different address",
  portal: "Confirm your email",
  success: "Email confirmed",
};

/**
 * The confirm-email sheet. Presentational: the host owns the network calls
 * and passes the step, busy state and notice down; the sheet owns only the
 * code boxes and the resend clock.
 */
export const ConfirmEmailSheet = component$((props: ConfirmEmailSheetProps) => {
  useStyles$(styles);
  const code = useStore<{ digits: string[] }>({ digits: emptyCode() });
  const email = useSignal("");
  const clock = useSignal(props.now ?? 0);
  const panel = useSignal<HTMLElement>();

  // Clear the boxes when the host asks (a wrong or expired code).
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => props.resetKey);
    track(() => props.step);
    code.digits = emptyCode();
  });

  // The resend countdown ticks once a second while it matters.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const at = track(() => props.resendAvailableAt);
    const fixed = track(() => props.now);
    if (fixed !== undefined) {
      clock.value = fixed;
      return;
    }
    clock.value = Date.now();
    if (!at || at <= Date.now()) return;
    const timer = setInterval(() => {
      clock.value = Date.now();
      if (clock.value >= at) clearInterval(timer);
    }, 1000);
    cleanup(() => clearInterval(timer));
  });

  // Move focus into the sheet on open and on each step change.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const open = track(() => props.open);
    track(() => props.step);
    if (!open) return;
    requestAnimationFrame(() => {
      const root = panel.value;
      if (!root || root.contains(document.activeElement)) return;
      const target =
        root.querySelector<HTMLElement>("[data-autofocus]") ??
        root.querySelector<HTMLElement>(
          "input, button:not([disabled]), a[href]",
        );
      target?.focus();
    });
  });

  const focusDigit = $((index: number) => {
    requestAnimationFrame(() => {
      const input = panel.value?.querySelector<HTMLInputElement>(
        `input[data-digit="${index}"]`,
      );
      input?.focus();
      input?.select();
    });
  });

  const acceptInput = $(async (index: number, raw: string) => {
    const entry = applyCodeInput(code.digits, index, raw);
    code.digits = entry.digits;
    await focusDigit(entry.focusIndex);
    if (entry.complete && props.busy !== "confirm") {
      await props.onSubmitCode$?.(codeValue(entry.digits));
    }
  });

  if (!props.open) return null;

  const busy = props.busy ?? null;
  const mode = props.mode ?? "account";
  const resendIn = secondsUntil(props.resendAvailableAt, clock.value);
  const address = addressLabel(props.emailHint);
  const codeComplete = code.digits.every((digit) => digit !== "");

  return (
    <div
      class="confirm-email-scrim fixed inset-0 flex items-end justify-center sm:items-center sm:p-4"
      style={{ zIndex: "var(--z-modal)" }}
      onClick$={(event, scrim) => {
        if (event.target === scrim && busy === null) props.onClose$?.();
      }}
    >
      <section
        ref={panel}
        class="confirm-email-sheet folio w-full max-w-md p-5 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        aria-describedby={DESCRIPTION_ID}
        aria-busy={busy !== null || props.step === "loading"}
        data-step={props.step}
        data-mode={mode}
        onKeyDown$={(event) => {
          if (event.key === "Escape" && busy === null) props.onClose$?.();
        }}
      >
        <div class="flex items-start justify-between gap-3">
          <p class="dept-label">Correspondence</p>
          {props.step !== "success" && (
            <button
              type="button"
              class="focus-ring -mr-1 -mt-1 px-1 text-xs text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
              onClick$={() => props.onClose$?.()}
              aria-label="Close and confirm later"
              disabled={busy !== null}
            >
              ✕
            </button>
          )}
        </div>

        {props.step === "success" ? (
          <div class="confirm-email-stamp mt-3" aria-hidden="true">
            Confirmed
          </div>
        ) : null}

        <h2
          id={TITLE_ID}
          class="mt-2 text-xl font-semibold text-[var(--color-ink)]"
          style={{ fontFamily: "var(--font-display)" }}
        >
          {STEP_TITLES[props.step]}
        </h2>

        <div
          id={DESCRIPTION_ID}
          class="mt-2 text-[0.92rem] leading-relaxed text-[var(--color-ink-light)]"
          style={{ fontFamily: "var(--font-serif)" }}
        >
          {props.step === "loading" && (
            <p>Checking your Not Organic account…</p>
          )}
          {props.step === "code" && (
            <p>
              Not Organic sent a six-digit code to{" "}
              <span
                class="confirm-email-address"
                data-testid="confirm-email-address"
              >
                {address}
              </span>
              . Enter it here and Twyne picks up where you left off.
            </p>
          )}
          {props.step === "change" && (
            <p>
              Not Organic will send a new code to the address you enter. The old
              address stops working for confirmation.
            </p>
          )}
          {props.step === "portal" && (
            <p>
              {mode === "sign-in"
                ? "Before Twyne can sign you in, Not Organic needs you to confirm "
                : "Not Organic needs you to confirm "}
              <span
                class="confirm-email-address"
                data-testid="confirm-email-address"
              >
                {address}
              </span>
              . Open the confirmation page, follow the email, then come back
              here.
            </p>
          )}
          {props.step === "success" && (
            <p>
              Thank you. Your Not Organic account is confirmed, and nothing you
              were working on was lost.
            </p>
          )}
        </div>

        {props.notice && (
          <div
            class={
              props.notice.tone === "error"
                ? "error-slip mt-4"
                : "confirm-email-note mt-4"
            }
            role={props.notice.tone === "error" ? "alert" : "status"}
            aria-live={props.notice.tone === "error" ? "assertive" : "polite"}
          >
            <p>{props.notice.text}</p>
            {props.notice.referenceId && (
              <p
                class="mt-1 break-all text-[0.6rem] tracking-[0.08em] text-[var(--color-ink-muted)]"
                style={{ fontFamily: "var(--font-typewriter)" }}
              >
                Reference {props.notice.referenceId}
              </p>
            )}
          </div>
        )}

        {props.step === "loading" && (
          <div class="confirm-email-loading mt-5" aria-hidden="true">
            {Array.from({ length: CODE_LENGTH }, (_, index) => (
              <span key={index} class="confirm-email-digit is-placeholder" />
            ))}
          </div>
        )}

        {props.step === "code" && (
          <form
            class="mt-5"
            preventdefault:submit
            onSubmit$={() => {
              if (codeComplete && busy === null)
                return props.onSubmitCode$?.(codeValue(code.digits));
            }}
          >
            <fieldset disabled={busy === "confirm"}>
              <legend class="sr-only">Six-digit confirmation code</legend>
              <div class="confirm-email-code" data-testid="confirm-email-code">
                {code.digits.map((digit, index) => (
                  <input
                    key={index}
                    data-digit={index}
                    {...(index === 0 ? { "data-autofocus": "" } : {})}
                    class="confirm-email-digit"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={index === 0 ? CODE_LENGTH : 1}
                    autoComplete={index === 0 ? "one-time-code" : "off"}
                    aria-label={`Digit ${index + 1} of ${CODE_LENGTH}`}
                    aria-invalid={props.notice?.tone === "error"}
                    value={digit}
                    onInput$={(event) =>
                      acceptInput(
                        index,
                        (event.target as HTMLInputElement).value,
                      )
                    }
                    // Qwik handlers may run after the default action, so the
                    // paste is always taken over and spread across the boxes.
                    preventdefault:paste
                    onPaste$={(event) => {
                      const text = event.clipboardData?.getData("text") ?? "";
                      if (/\d/.test(text)) void acceptInput(index, text);
                    }}
                    onKeyDown$={(event) => {
                      if (event.key === "Backspace" && !code.digits[index]) {
                        const entry = applyCodeBackspace(code.digits, index);
                        code.digits = entry.digits;
                        void focusDigit(entry.focusIndex);
                      } else if (event.key === "ArrowLeft" && index > 0) {
                        void focusDigit(index - 1);
                      } else if (
                        event.key === "ArrowRight" &&
                        index < CODE_LENGTH - 1
                      ) {
                        void focusDigit(index + 1);
                      }
                    }}
                    onFocus$={(event) =>
                      (event.target as HTMLInputElement).select()
                    }
                  />
                ))}
              </div>
            </fieldset>
            <button
              type="submit"
              class="btn-press mt-5 w-full"
              disabled={!codeComplete || busy !== null}
            >
              {busy === "confirm" ? "Checking…" : "Confirm email"}
            </button>
          </form>
        )}

        {props.step === "code" && (
          <div
            class="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs"
            style={{ fontFamily: "var(--font-typewriter)" }}
          >
            {resendIn > 0 ? (
              <span
                class="text-[var(--color-ink-muted)]"
                data-testid="confirm-email-countdown"
                aria-live="off"
              >
                Resend in {formatCountdown(resendIn)}
              </span>
            ) : (
              <button
                type="button"
                class="confirm-email-link"
                onClick$={() => props.onResend$?.()}
                disabled={busy !== null}
              >
                {busy === "resend" ? "Sending…" : "Send a new code"}
              </button>
            )}
            <button
              type="button"
              class="confirm-email-link"
              onClick$={() => props.onShowChange$?.()}
              disabled={busy !== null}
            >
              Use a different address
            </button>
          </div>
        )}

        {props.step === "change" && (
          <form
            class="mt-5"
            preventdefault:submit
            onSubmit$={() => {
              if (busy === null && email.value.trim())
                return props.onChangeEmail$?.(email.value.trim());
            }}
          >
            <label
              class="mb-1 block text-[0.65rem] uppercase tracking-[0.18em] text-[var(--color-ink-muted)]"
              style={{ fontFamily: "var(--font-typewriter)" }}
              for="confirm-email-new-address"
            >
              New email address
            </label>
            <input
              id="confirm-email-new-address"
              data-autofocus
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              class="field-input"
              style={{ fontFamily: "var(--font-typewriter)" }}
              value={email.value}
              onInput$={(event) => {
                email.value = (event.target as HTMLInputElement).value;
              }}
            />
            <div class="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                class="btn-paper"
                onClick$={() => props.onBackToCode$?.()}
                disabled={busy !== null}
              >
                Back
              </button>
              <button
                type="submit"
                class="btn-press"
                disabled={busy !== null || !email.value.trim()}
              >
                {busy === "change" ? "Sending…" : "Send code"}
              </button>
            </div>
          </form>
        )}

        {props.step === "portal" && (
          <div class="mt-5 flex flex-col gap-2">
            {props.portalUrl && (
              <a
                class="btn-press text-center"
                href={props.portalUrl}
                data-autofocus
                onClick$={() => props.onOpenPortal$?.()}
              >
                Open the confirmation page
              </a>
            )}
            <button
              type="button"
              class={props.portalUrl ? "btn-paper" : "btn-press"}
              onClick$={() => props.onContinue$?.()}
              disabled={busy !== null}
            >
              {busy === "continue"
                ? "Checking…"
                : mode === "sign-in"
                  ? props.portalUrl
                    ? "I've confirmed — sign in"
                    : "Continue to Not Organic"
                  : "I've confirmed — continue"}
            </button>
            {mode === "sign-in" && (
              <button
                type="button"
                class="confirm-email-link mt-2 self-center text-xs"
                style={{ fontFamily: "var(--font-typewriter)" }}
                onClick$={() => props.onSwitchAccount$?.()}
                disabled={busy !== null}
              >
                Use a different Not Organic account
              </button>
            )}
          </div>
        )}

        {props.step === "code" && props.portalUrl && (
          <p
            class="mt-5 border-t border-[var(--color-paper-3)] pt-3 text-[0.72rem] text-[var(--color-ink-muted)]"
            style={{ fontFamily: "var(--font-serif)" }}
          >
            No email?{" "}
            <a
              class="confirm-email-link"
              href={props.portalUrl}
              onClick$={() => props.onOpenPortal$?.()}
            >
              Open the confirmation page
            </a>{" "}
            on Not Organic instead.
          </p>
        )}

        {props.step === "success" && (
          <button
            type="button"
            class="btn-press mt-5 w-full"
            data-autofocus
            onClick$={() => props.onDone$?.()}
          >
            {props.resumeLabel ?? "Continue"}
          </button>
        )}
      </section>
    </div>
  );
});
