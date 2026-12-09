import { $, component$, useStore, useVisibleTask$ } from "@qwik.dev/core";
import { api } from "../../../convex/_generated/api";
import { reportApplicationDiagnostic } from "../../utils/application-diagnostics";
import {
  hasAuthenticatedConvexIdentity,
  useAuth,
} from "../../utils/auth-context";
import {
  CONFIRM_EMAIL_REQUEST_EVENT,
  CONFIRM_EMAIL_RETURN_KEY,
  confirmationPortalUrl,
  confirmOutcomeMessage,
  discardConfirmedCallback,
  formatCountdown,
  takeConfirmedCallback,
  type ConfirmEmailRequestDetail,
  type ConfirmEmailStep,
} from "../../utils/confirm-email";
import { useConvexClient } from "../../utils/convex-context";
import {
  ConfirmEmailSheet,
  type ConfirmEmailBusy,
  type ConfirmEmailNotice,
} from "./confirm-email-sheet";

interface HostState {
  open: boolean;
  requestId: number;
  step: ConfirmEmailStep;
  emailHint: string | null;
  portalUrl: string | null;
  resendAvailableAt: number | null;
  busy: ConfirmEmailBusy;
  notice: ConfirmEmailNotice | null;
  resumeLabel: string | undefined;
  resetKey: number;
}

const DEFAULT_COOLDOWN_MS = 60_000;

/**
 * Browser-only: the element that opened the sheet, refocused on close. A
 * mutable holder, not a reassigned `let`: Qwik's optimizer moves each task
 * into its own module, where a reassigned module binding becomes a read-only
 * import and the production build fails.
 */
const returnFocus: { target: HTMLElement | null } = { target: null };

/**
 * Mounted once inside the Convex and auth providers. Anything that meets
 * `email_not_verified` calls `requestEmailConfirmation(...)`; this host opens
 * the sheet, talks to `convex/emailVerification.ts`, and on success runs the
 * caller's resume callback (e.g. retries the share).
 */
export const ConfirmEmailHost = component$(() => {
  const clientSig = useConvexClient();
  const auth = useAuth();
  const state = useStore<HostState>({
    open: false,
    requestId: 0,
    step: "loading",
    emailHint: null,
    portalUrl: null,
    resendAvailableAt: null,
    busy: null,
    notice: null,
    resumeLabel: undefined,
    resetKey: 0,
  });

  const failure = $((operation: string, error: unknown): ConfirmEmailNotice => {
    const appError = reportApplicationDiagnostic(
      `twyne:confirm-email:${operation}`,
      error,
      { operation: `confirm-email:${operation}` },
      { source: "convex" },
    );
    return {
      tone: "error",
      text: appError.message,
      referenceId: appError.referenceId,
    };
  });

  const portalFrom = $((url: string | null | undefined) =>
    confirmationPortalUrl(url ?? state.portalUrl, location.origin),
  );

  const loadStatus = $(async (fromContinue = false) => {
    const client = clientSig.value;
    if (!client || !hasAuthenticatedConvexIdentity(auth.value)) {
      state.step = "portal";
      return;
    }
    const requestId = state.requestId;
    try {
      const status = await client.action(api.emailVerification.status, {});
      if (state.requestId !== requestId || !state.open) return;
      if (!status.supported) {
        state.portalUrl = await portalFrom(status.portalUrl);
        if (fromContinue) {
          // Twyne cannot check from here: retry what was interrupted and
          // let the provider decide. A still-unconfirmed account reopens us.
          state.open = false;
          const resume = takeConfirmedCallback(requestId);
          await resume?.();
          return;
        }
        state.step = "portal";
        return;
      }
      if (status.confirmed) {
        state.step = "success";
        state.notice = null;
        return;
      }
      state.emailHint = status.emailHint ?? state.emailHint;
      state.portalUrl = await portalFrom(status.portalUrl);
      state.resendAvailableAt =
        status.resendAvailableAt ?? state.resendAvailableAt;
      state.step = "code";
      if (fromContinue)
        state.notice = {
          tone: "info",
          text: "Not confirmed yet. Enter the code from the email, or send a new one.",
        };
    } catch (error) {
      if (state.requestId !== requestId) return;
      state.notice = await failure("status", error);
      state.step = state.step === "loading" ? "portal" : state.step;
    }
  });

  const close = $(() => {
    if (state.step === "success") {
      // Closing a confirmed sheet still resumes the interrupted action.
      const resume = takeConfirmedCallback(state.requestId);
      state.open = false;
      void resume?.();
      return;
    }
    discardConfirmedCallback(state.requestId);
    state.open = false;
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup }) => {
      const onRequest = (event: Event) => {
        const detail = (event as CustomEvent<ConfirmEmailRequestDetail>).detail;
        if (!detail) return;
        if (state.open && state.requestId !== detail.id)
          discardConfirmedCallback(state.requestId);
        returnFocus.target =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        state.requestId = detail.id;
        state.emailHint = detail.verification?.emailHint ?? null;
        state.portalUrl = confirmationPortalUrl(
          detail.verification?.url,
          location.origin,
        );
        state.resendAvailableAt =
          detail.verification?.resendAvailableAt ?? null;
        state.resumeLabel = detail.resumeLabel;
        state.notice = null;
        state.busy = null;
        state.step = "loading";
        state.open = true;
        void loadStatus();
      };
      window.addEventListener(CONFIRM_EMAIL_REQUEST_EVENT, onRequest);
      cleanup(() =>
        window.removeEventListener(CONFIRM_EMAIL_REQUEST_EVENT, onRequest),
      );
    },
    { strategy: "document-ready" },
  );

  // Return focus to whatever opened the sheet once it closes.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const open = track(() => state.open);
    if (open || !returnFocus.target) return;
    const target = returnFocus.target;
    returnFocus.target = null;
    if (target.isConnected) target.focus();
  });

  const submitCode = $(async (code: string) => {
    const client = clientSig.value;
    if (!client || state.busy) return;
    state.busy = "confirm";
    state.notice = null;
    try {
      const result = await client.action(api.emailVerification.confirm, {
        code,
      });
      if (result.ok) {
        state.step = "success";
        return;
      }
      if (result.reason === "unsupported") {
        state.portalUrl = await portalFrom(result.portalUrl);
        state.step = "portal";
        return;
      }
      state.notice = { tone: "error", text: confirmOutcomeMessage(result)! };
      state.resetKey += 1;
    } catch (error) {
      state.notice = await failure("confirm", error);
      state.resetKey += 1;
    } finally {
      state.busy = null;
    }
  });

  const resend = $(async () => {
    const client = clientSig.value;
    if (!client || state.busy) return;
    state.busy = "resend";
    state.notice = null;
    try {
      const result = await client.action(api.emailVerification.resend, {});
      if (result.ok) {
        state.resendAvailableAt =
          result.resendAvailableAt ?? Date.now() + DEFAULT_COOLDOWN_MS;
        state.notice = {
          tone: "info",
          text: `A new code is on its way to ${state.emailHint ?? "your inbox"}.`,
        };
        state.resetKey += 1;
        return;
      }
      if (result.reason === "rate_limited") {
        state.resendAvailableAt = Date.now() + result.retryAfterMs;
        state.notice = {
          tone: "info",
          text: `A code was sent recently. You can ask for another in ${formatCountdown(result.retryAfterMs / 1000)}.`,
        };
        return;
      }
      state.portalUrl = await portalFrom(result.portalUrl);
      state.step = "portal";
    } catch (error) {
      state.notice = await failure("resend", error);
    } finally {
      state.busy = null;
    }
  });

  const changeEmail = $(async (email: string) => {
    const client = clientSig.value;
    if (!client || state.busy) return;
    state.busy = "change";
    state.notice = null;
    try {
      const result = await client.action(api.emailVerification.changeEmail, {
        email,
      });
      if (result.ok) {
        // The writer typed this address themselves; it is shown only here.
        state.emailHint = email;
        state.resendAvailableAt = Date.now() + DEFAULT_COOLDOWN_MS;
        state.step = "code";
        state.notice = {
          tone: "info",
          text: "A new code is on its way. The old address can no longer confirm this account.",
        };
        return;
      }
      if (result.reason === "invalid_email") {
        state.notice = {
          tone: "error",
          text: "Enter a complete email address, like name@example.com.",
        };
        return;
      }
      if (result.reason === "rate_limited") {
        state.notice = {
          tone: "error",
          text: `Too many changes at once. Try again in ${formatCountdown(result.retryAfterMs / 1000)}.`,
        };
        return;
      }
      state.portalUrl = await portalFrom(result.portalUrl);
      state.step = "portal";
    } catch (error) {
      state.notice = await failure("change-email", error);
    } finally {
      state.busy = null;
    }
  });

  const done = $(async () => {
    const resume = takeConfirmedCallback(state.requestId);
    state.open = false;
    await resume?.();
  });

  return (
    <ConfirmEmailSheet
      open={state.open}
      step={state.step}
      mode="account"
      emailHint={state.emailHint}
      portalUrl={state.portalUrl}
      resendAvailableAt={state.resendAvailableAt}
      busy={state.busy}
      notice={state.notice}
      resumeLabel={state.resumeLabel}
      resetKey={state.resetKey}
      onSubmitCode$={submitCode}
      onResend$={resend}
      onShowChange$={() => {
        state.notice = null;
        state.step = "change";
      }}
      onBackToCode$={() => {
        state.notice = null;
        state.step = "code";
      }}
      onChangeEmail$={changeEmail}
      onOpenPortal$={() => {
        // The hosted page returns to /auth/notorganic/; come back here.
        try {
          sessionStorage.setItem(
            CONFIRM_EMAIL_RETURN_KEY,
            location.pathname + location.search,
          );
        } catch {
          // Storage blocked: the callback falls back to the library.
        }
      }}
      onContinue$={async () => {
        state.busy = "continue";
        state.notice = null;
        try {
          await loadStatus(true);
        } finally {
          state.busy = null;
        }
      }}
      onDone$={done}
      onClose$={close}
    />
  );
});
