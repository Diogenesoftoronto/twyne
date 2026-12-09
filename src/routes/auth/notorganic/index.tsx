import { $, component$, useStore, useVisibleTask$ } from "@qwik.dev/core";
import { Link, type DocumentHead, useNavigate } from "@qwik.dev/router";
import {
  ConfirmEmailSheet,
  type ConfirmEmailNotice,
} from "../../../components/ui/confirm-email-sheet";
import {
  CONFIRM_EMAIL_RETURN_KEY,
  confirmationErrorMessage,
  confirmationPortalUrl,
  safeReturnPath,
  type ConfirmEmailStep,
} from "../../../utils/confirm-email";
import {
  completeNotOrganicSignIn,
  NOTORGANIC_SIGN_IN_ATTEMPT,
  readEmailConfirmationReturn,
  SignInRefusedError,
  startNotOrganicSignIn,
} from "../../../utils/notorganic-connect";

interface CallbackStore {
  status: "checking" | "error" | "confirm-email";
  message: string;
  upstreamCode?: string;
  /** Lines a writer can copy into a support message. */
  details: string[];
  /** The confirm sheet, when Not Organic wants the email confirmed. */
  sheet: {
    step: ConfirmEmailStep;
    emailHint: string | null;
    portalUrl: string | null;
    notice: ConfirmEmailNotice | null;
    busy: "continue" | null;
    signedIn: boolean;
  };
  /** Same-origin path to land on afterwards. */
  returnTo: string;
}

function savedReturnPath(): string {
  try {
    const confirm = safeReturnPath(
      sessionStorage.getItem(CONFIRM_EMAIL_RETURN_KEY),
    );
    if (confirm) return confirm;
    const attempt = JSON.parse(
      sessionStorage.getItem(NOTORGANIC_SIGN_IN_ATTEMPT) ?? "null",
    ) as { returnTo?: unknown } | null;
    return safeReturnPath(attempt?.returnTo) ?? "/library/";
  } catch {
    return "/library/";
  }
}

async function hasSession(): Promise<boolean> {
  try {
    const { authClient } = await import("../../../utils/auth-client");
    const session = await authClient.getSession({
      query: { disableCookieCache: true },
    });
    const data = session?.data as { session?: { id?: unknown } } | null;
    return typeof data?.session?.id === "string";
  } catch {
    return false;
  }
}

/**
 * Not Organic sends the writer back here with a one-time code — or, from the
 * hosted confirm page, with `?confirmed=1` or `?confirmation_error=…`.
 */
export default component$(() => {
  const nav = useNavigate();
  const store = useStore<CallbackStore>({
    status: "checking",
    message: "",
    upstreamCode: undefined,
    details: [],
    sheet: {
      step: "portal",
      emailHint: null,
      portalUrl: null,
      notice: null,
      busy: null,
      signedIn: false,
    },
    returnTo: "/library/",
  });

  const continueAfterConfirm = $(async () => {
    store.sheet.busy = "continue";
    try {
      sessionStorage.removeItem(CONFIRM_EMAIL_RETURN_KEY);
    } catch {
      // Storage blocked; nothing to clear.
    }
    if (store.sheet.signedIn || (await hasSession())) {
      await nav(store.returnTo);
      return;
    }
    // No `select_account`: the writer continues as the account they just
    // confirmed rather than being bounced to the portal's chooser.
    await startNotOrganicSignIn(store.returnTo);
    store.sheet.busy = null;
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    async ({ cleanup }) => {
      const url = new URL(location.href);
      history.replaceState(null, "", url.pathname);
      store.returnTo = savedReturnPath();

      const confirmation = readEmailConfirmationReturn(url);
      if (confirmation) {
        store.status = "confirm-email";
        store.sheet.signedIn = await hasSession();
        if (confirmation.kind === "confirmed") {
          store.sheet.step = "success";
          // Carry on by itself; the button is there for anyone faster.
          const timer = setTimeout(() => void continueAfterConfirm(), 1600);
          cleanup(() => clearTimeout(timer));
          return;
        }
        store.sheet.step = "portal";
        store.sheet.notice = {
          tone: "error",
          text: confirmationErrorMessage(confirmation.errorCode),
          ...(confirmation.supportId
            ? { referenceId: confirmation.supportId }
            : {}),
        };
        return;
      }

      try {
        const destination = await completeNotOrganicSignIn(url);
        await nav(destination);
      } catch (error) {
        if (
          error instanceof SignInRefusedError &&
          error.needsEmailConfirmation
        ) {
          store.status = "confirm-email";
          store.sheet.step = "portal";
          store.sheet.emailHint = error.verification?.emailHint ?? null;
          store.sheet.portalUrl = confirmationPortalUrl(
            error.verification?.url,
            location.origin,
          );
          store.details = [
            error.stage && `Step: ${error.stage}`,
            `Not Organic answered: ${[error.upstreamStatus, "email_not_verified"].filter(Boolean).join(" ")}`,
            error.referenceId && `Reference: ${error.referenceId}`,
          ].filter((line): line is string => Boolean(line));
          return;
        }
        store.status = "error";
        store.message =
          error instanceof Error
            ? error.message
            : "Not Organic could not verify this sign-in.";
        if (error instanceof SignInRefusedError) {
          store.upstreamCode = error.upstreamCode;
          store.details = [
            error.stage && `Step: ${error.stage}`,
            error.upstreamStatus !== undefined &&
              `Not Organic answered: ${error.upstreamStatus}${error.upstreamCode ? ` ${error.upstreamCode}` : ""}`,
            `Address: ${location.origin}`,
            error.referenceId && `Reference: ${error.referenceId}`,
          ].filter((line): line is string => Boolean(line));
        }
      }
    },
    { strategy: "document-ready" },
  );

  const needsEmailVerification =
    store.upstreamCode === "email_not_verified" ||
    store.upstreamCode === "verification_unknown";

  return (
    <main
      class="min-h-screen bg-[var(--color-paper)] px-5 py-10 text-[var(--color-ink)]"
      style={{ fontFamily: "var(--font-serif)" }}
    >
      <section class="mx-auto flex min-h-[calc(100vh-5rem)] w-full max-w-xl items-center">
        <div class="folio w-full p-6 sm:p-8">
          <p class="dept-label">Editor's Office</p>
          {store.status === "checking" ? (
            <>
              <h1
                class="mt-3 text-2xl text-[var(--color-ink)]"
                style={{ fontFamily: "var(--font-display)", fontWeight: 700 }}
              >
                Confirming your sign-in
              </h1>
              <p class="mt-3 text-[0.95rem] leading-6 text-[var(--color-ink-light)]">
                Twyne is checking your Not Organic account.
              </p>
            </>
          ) : store.status === "confirm-email" ? (
            <>
              <h1
                class="mt-3 text-2xl text-[var(--color-ink)]"
                style={{ fontFamily: "var(--font-display)", fontWeight: 700 }}
              >
                {store.sheet.step === "success"
                  ? "Email confirmed"
                  : "One more step"}
              </h1>
              <p class="mt-3 text-[0.95rem] leading-6 text-[var(--color-ink-light)]">
                {store.sheet.step === "success"
                  ? "Taking you back to Twyne…"
                  : "Your Not Organic account needs a confirmed email address."}
              </p>
            </>
          ) : (
            <>
              <p class="error-slip mt-4" role="alert">
                {store.message}
              </p>
              <h1
                class="mt-5 text-2xl text-[var(--color-ink)]"
                style={{ fontFamily: "var(--font-display)", fontWeight: 700 }}
              >
                {store.upstreamCode === "email_not_verified"
                  ? "Confirm your email address first."
                  : store.upstreamCode === "verification_unknown"
                    ? "Email confirmation could not be checked."
                    : "Try signing in again."}
              </h1>
              {needsEmailVerification && (
                <p class="mt-3 text-[0.95rem] leading-6 text-[var(--color-ink-light)]">
                  Twyne requires a verified email address on your Not Organic
                  account before sign-in completes. Check your inbox (and spam
                  folder) for the confirmation email, or open Not Organic to
                  resend it, then return here to sign in.
                </p>
              )}
              <div class="mt-6 flex flex-wrap gap-3">
                {needsEmailVerification && (
                  <a
                    href="https://id.notorganic.info/api/account/verification/start?from=home"
                    class="btn-press inline-flex"
                  >
                    Verify email on Not Organic
                  </a>
                )}
                <Link
                  href="/signin/"
                  class={
                    needsEmailVerification
                      ? "btn-paper inline-flex"
                      : "btn-press inline-flex"
                  }
                >
                  Return to sign in
                </Link>
              </div>
            </>
          )}
          {store.status !== "checking" && store.details.length > 0 && (
            <details class="mt-6 text-sm text-[var(--color-ink-muted)]">
              <summary class="cursor-pointer">What happened</summary>
              <pre
                class="mt-2 whitespace-pre-wrap text-xs"
                style={{ fontFamily: "var(--font-typewriter)" }}
                data-testid="signin-diagnostics"
              >
                {store.details.join("\n")}
              </pre>
              <button
                type="button"
                class="mt-2 text-xs underline"
                onClick$={() =>
                  navigator.clipboard?.writeText(store.details.join("\n"))
                }
              >
                Copy for support
              </button>
            </details>
          )}
        </div>
      </section>

      <ConfirmEmailSheet
        open={store.status === "confirm-email"}
        step={store.sheet.step}
        mode={store.sheet.signedIn ? "account" : "sign-in"}
        emailHint={store.sheet.emailHint}
        portalUrl={store.sheet.portalUrl}
        notice={store.sheet.notice}
        busy={store.sheet.busy}
        resumeLabel={
          store.sheet.signedIn ? "Back to Twyne" : "Sign in to continue"
        }
        onOpenPortal$={() => {
          try {
            sessionStorage.setItem(CONFIRM_EMAIL_RETURN_KEY, store.returnTo);
          } catch {
            // Storage blocked: the library is the fallback destination.
          }
        }}
        onContinue$={continueAfterConfirm}
        onSwitchAccount$={async () => {
          store.sheet.busy = "continue";
          await startNotOrganicSignIn(store.returnTo, { switchAccount: true });
          store.sheet.busy = null;
        }}
        onDone$={continueAfterConfirm}
        onClose$={async () => {
          await nav(store.sheet.signedIn ? store.returnTo : "/signin/");
        }}
      />
    </main>
  );
});

export const head: DocumentHead = {
  title: "Completing Sign In · Twyne",
  meta: [
    {
      name: "description",
      content: "Completes Not Organic sign-in and returns you to Twyne.",
    },
  ],
};
