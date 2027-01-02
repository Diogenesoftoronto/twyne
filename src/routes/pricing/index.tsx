import "./pricing.css";
import {
  component$,
  useComputed$,
  useSignal,
  useVisibleTask$,
  $,
} from "@qwik.dev/core";
import { Link, useLocation, type DocumentHead } from "@qwik.dev/router";
import { useConvexClient } from "../../utils/convex-context";
import { NumericStepper } from "../../components/ui/numeric-stepper";
import {
  hasAuthenticatedConvexIdentity,
  useAuth,
} from "../../utils/auth-context";
import type { AppError } from "../../types/application-errors";
import {
  createAppError,
  normalizeApplicationError,
} from "../../utils/application-errors";
import { reportApplicationDiagnostic } from "../../utils/application-diagnostics";
import { ApplicationNotice } from "../../components/ui/application-notice";

import {
  createNotOrganicCheckout,
  getNotOrganicWallet,
} from "../../utils/notorganic-provider";
import {
  hasCurrentTwynePlan,
  availableCreditPacks,
  TWYNE_PRO_PLAN,
} from "../../utils/subscription-plan";
import {
  isCheckoutReturn,
  refreshCheckoutReturnWallet,
  type CheckoutReturnStatus,
} from "../../utils/checkout-return";

// Must accompany a mapped provider price and verified hosted billing deployment.
const CHECKOUT_ENABLED =
  import.meta.env.PUBLIC_NOTORGANIC_TWYNE_PRO_V2_ENABLED === "true";

import { TWYNE_CREDIT_PACKS } from "../../../convex/lib/providerCheckout";
import {
  creditPurchaseAction,
  purchaseWaitlistUrl,
  type PurchaseWalletStatus,
} from "../../utils/purchase-waitlist";

const PUBLISHING_PLANS = [
  {
    name: "Studio",
    monthlyUsd: 49,
    audience: "Give every editor the same house style to work from.",
    scope: [
      "Work with us to turn your style guide into checks for required terms and banned phrases.",
      "Review rules against real passages with extraction and System One.",
      "Set up handoffs between authors, editors and publishers.",
    ],
    inquiry:
      "We would like help setting up our house style and review workflow.",
  },
  {
    name: "Press",
    monthlyUsd: 99,
    audience: "Take an approved manuscript onto the web and into print.",
    scope: [
      "Includes Studio support.",
      "Prepare publication themes, KDP files and agent submission kits with our help.",
      "Request custom domain setup or VoxQ reader testing separately.",
    ],
    inquiry:
      "We would like to discuss our publication, upcoming titles and launch requirements.",
  },
] as const;

function validSeatCount(raw: string): number | null {
  const count = Number(raw);
  return /^\d+$/.test(raw) &&
    count > 0 &&
    PUBLISHING_PLANS.every((plan) =>
      Number.isSafeInteger(count * plan.monthlyUsd),
    )
    ? count
    : null;
}

function accessRequestUrl(
  plan: (typeof PUBLISHING_PLANS)[number],
  seats: number | null,
) {
  const lines = [plan.inquiry, "", `Number of seats: ${seats ?? ""}`];
  if (seats !== null) {
    const total = (plan.monthlyUsd * seats).toLocaleString("en-US");
    lines.push(
      `Estimated monthly total: US$${total} before tax (US$${plan.monthlyUsd} per seat).`,
      "Hosted AI is billed separately.",
    );
  }
  const subject = encodeURIComponent(`Twyne ${plan.name} access`);
  return `mailto:support@twyne.love?subject=${subject}&body=${encodeURIComponent(lines.join("\r\n"))}`;
}

const WALLET_URL = "https://id.notorganic.info/?product=twyne";

export default component$(() => {
  const clientSig = useConvexClient();
  const auth = useAuth();
  const location = useLocation();
  const walletAccount = useComputed$(() =>
    hasAuthenticatedConvexIdentity(auth.value)
      ? (auth.value.user?.id ?? null)
      : null,
  );
  const editedSample = useSignal(false);
  const initialSeats = validSeatCount(
    location.url.searchParams.get("seats") ?? "",
  );
  const seatsInput = useSignal(String(initialSeats ?? 1));
  const seats = validSeatCount(seatsInput.value);
  const estimateLink =
    seats === null
      ? ""
      : new URL(
          `/pricing/?seats=${seats}#publishing-plans`,
          location.url.origin,
        ).href;
  const shareResult = useSignal<"idle" | "copied" | "manual">("idle");
  const copyEstimate = $(async () => {
    const requestedSeats = seatsInput.value;
    const requestedCount = validSeatCount(requestedSeats);
    if (requestedCount === null) return;
    const link = new URL("/pricing/", window.location.origin);
    link.searchParams.set("seats", String(requestedCount));
    link.hash = "publishing-plans";
    try {
      await navigator.clipboard.writeText(link.href);
      if (seatsInput.value === requestedSeats) shareResult.value = "copied";
    } catch {
      if (seatsInput.value === requestedSeats) shareResult.value = "manual";
    }
  });
  const busy = useSignal(false);
  const error = useSignal<AppError | null>(null);
  const availablePacks = useSignal<string[]>([]);
  const walletStatus = useSignal<PurchaseWalletStatus>("idle");
  const creditAvailability = useComputed$(() =>
    creditPurchaseAction(
      auth.value.loading,
      !!auth.value.user,
      walletStatus.value,
      availablePacks.value.length > 0,
    ),
  );
  const creditError = useSignal<string | null>(null);
  const providerPlanActive = useSignal(false);
  const checkoutReturnStatus = useSignal<CheckoutReturnStatus | null>(null);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const client = track(clientSig);
    const userId = track(walletAccount);
    const search = track(() => location.url.search);
    providerPlanActive.value = false;
    availablePacks.value = [];
    walletStatus.value = "idle";
    checkoutReturnStatus.value = null;
    if (!client || !userId) return;
    walletStatus.value = "loading";

    let disposed = false;
    const isCurrent = () =>
      !disposed && clientSig.value === client && walletAccount.value === userId;
    cleanup(() => {
      disposed = true;
    });
    const updateWallet = (wallet: unknown) => {
      providerPlanActive.value = hasCurrentTwynePlan(wallet);
      availablePacks.value = availableCreditPacks(wallet);
      walletStatus.value = "ready";
    };

    if (isCheckoutReturn(search)) {
      const stop = refreshCheckoutReturnWallet({
        readWallet: () => getNotOrganicWallet(client),
        isCurrent,
        onWallet: updateWallet,
        onStatus: (status) => {
          checkoutReturnStatus.value = status;
          if (status === "unavailable") walletStatus.value = "error";
        },
      });
      cleanup(stop);
      return;
    }
    void getNotOrganicWallet(client)
      .then((wallet) => {
        if (isCurrent()) updateWallet(wallet);
      })
      .catch(() => {
        if (isCurrent()) {
          providerPlanActive.value = false;
          availablePacks.value = [];
          walletStatus.value = "error";
        }
      });
  });

  const subscribe = $(async () => {
    error.value = null;
    if (!auth.value.user) {
      error.value = createAppError("AUTHENTICATION_REQUIRED", {
        source: "auth",
        recovery: { action: "sign-in", canRetry: false },
        metadata: { operation: "start-checkout" },
      });
      return;
    }
    if (!CHECKOUT_ENABLED) {
      error.value = createAppError("CONFIGURATION_ERROR", {
        recovery: { action: "contact-support", canRetry: false },
        metadata: { operation: "start-checkout" },
      });
      return;
    }
    const client = clientSig.value;
    if (!client) {
      error.value = createAppError("NETWORK_UNAVAILABLE", {
        source: "convex",
        metadata: { operation: "start-checkout" },
      });
      return;
    }
    busy.value = true;
    try {
      const { checkoutUrl } = await createNotOrganicCheckout(client, {
        planId: TWYNE_PRO_PLAN.id,
      });
      window.location.href = checkoutUrl;
    } catch (err) {
      reportApplicationDiagnostic("twyne:pricing:start-checkout", err, {
        operation: "start-checkout",
      });
      error.value = normalizeApplicationError(err, {
        source: "convex",
        metadata: { operation: "start-checkout" },
      });
      busy.value = false;
    }
  });

  const buyCredits = $(async (packId: string) => {
    creditError.value = null;
    if (!auth.value.user) {
      creditError.value =
        "Sign in and link your Not Organic account to add credits.";
      return;
    }
    if (!availablePacks.value.includes(packId) || !clientSig.value) {
      creditError.value =
        "Credit checkout is not available yet. No payment was taken.";
      return;
    }
    busy.value = true;
    try {
      const { checkoutUrl } = await createNotOrganicCheckout(clientSig.value, {
        packId,
      });
      window.location.href = checkoutUrl;
    } catch {
      creditError.value =
        "We couldn’t open credit checkout. Check your linked Not Organic account and try again. No credit has been added.";
      busy.value = false;
    }
  });

  const creditNote =
    creditAvailability.value === "loading"
      ? "Checking your wallet before showing purchase options."
      : creditAvailability.value === "unavailable"
        ? "We couldn’t check your wallet. Open your wallet or reload to try again."
        : availablePacks.value.length > 0
          ? "Requires a linked Not Organic account. Credit appears after payment is confirmed."
          : "Credit purchases aren’t open yet. Choosing a pack opens the Not Organic waitlist; no payment is taken.";
  const creditsBlocked =
    creditAvailability.value === "loading" ||
    creditAvailability.value === "unavailable";
  const packClass =
    "btn-paper flex min-h-12 w-full items-center justify-center px-4 py-3 text-center text-sm disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <main class="pricing-page">
      <nav class="pricing-mast" aria-label="Site navigation">
        <Link href="/" class="pricing-brand">
          <img src="/assets/griffin-mark.svg" width="32" height="32" alt="" />
          Twyne
        </Link>
        <span class="pricing-location">Pricing</span>
        <Link href="/editor/">
          Back to writing <span aria-hidden="true">→</span>
        </Link>
      </nav>
      <header class="pricing-intro">
        <div class="pricing-invitation">
          <h1>
            Your draft, meet
            <br />
            <em>your editors.</em>
          </h1>
          <p>
            Five AI editors read your work, from the scholar checking a source
            to the copy chief cutting a word. Start a draft for free. Bring your
            own AI keys or a local model when you want a second opinion.
          </p>
          <div class="pricing-intro-actions">
            <Link class="btn-press" href="/editor/">
              Start writing for free <span aria-hidden="true">→</span>
            </Link>
            <a href="#individual-plans">
              Compare plans <span aria-hidden="true">↓</span>
            </a>
          </div>
        </div>
        <figure class="pricing-proof">
          <figcaption>Sample line edit</figcaption>
          {editedSample.value && (
            <span class="pricing-proof-stamp">3 words cut</span>
          )}
          <div class="pricing-proof-body">
            <div class="pricing-proof-copy">
              <p class="pricing-proof-line" aria-live="polite">
                {editedSample.value ? (
                  <span class="pricing-pencil-line">
                    The last ferry left at dawn.
                  </span>
                ) : (
                  "It was at dawn that the last ferry left."
                )}
              </p>
              <button
                type="button"
                class="pricing-proof-toggle"
                onClick$={() => {
                  editedSample.value = !editedSample.value;
                }}
              >
                {editedSample.value ? "Show original" : "Try the shorter line"}{" "}
                <span aria-hidden="true">{editedSample.value ? "↶" : "→"}</span>
              </button>
            </div>
            <img
              src="/assets/manual/editors/editor.webp"
              width="480"
              height="600"
              alt=""
            />
          </div>
          <div class="pricing-marginalia">
            <p>
              {editedSample.value
                ? "“Six words. Same ferry. Still on time.”"
                : "“Let the ferry lead. It’s the one going somewhere.”"}
            </p>
            <cite>M. Le Stylo · Copy chief</cite>
          </div>
        </figure>
      </header>
      {isCheckoutReturn(location.url.search) && (
        <section
          class="mb-10 rounded border border-[var(--color-rule)] bg-[var(--color-paper-soft)] p-5"
          aria-live="polite"
          aria-atomic="true"
        >
          <p class="font-semibold text-[var(--color-ink)]">
            {!hasAuthenticatedConvexIdentity(auth.value)
              ? auth.value.loading || auth.value.user
                ? "Waiting for your wallet connection…"
                : "Sign in to check your wallet"
              : checkoutReturnStatus.value === "pro-active"
                ? "Pro is active"
                : checkoutReturnStatus.value === "pending"
                  ? "Check payment status in Not Organic"
                  : checkoutReturnStatus.value === "unavailable"
                    ? "We couldn’t refresh your wallet"
                    : "Checking your Not Organic wallet…"}
          </p>
          <p class="mt-2 text-sm text-[var(--color-ink-light)]">
            {!hasAuthenticatedConvexIdentity(auth.value)
              ? auth.value.loading || auth.value.user
                ? "Your authenticated wallet connection is not ready yet."
                : "Sign in to refresh your wallet and check your current Pro plan."
              : checkoutReturnStatus.value === "pro-active"
                ? "Your Not Organic wallet confirms your current Pro billing period."
                : checkoutReturnStatus.value === "pending"
                  ? "Your wallet has not confirmed an active Pro plan here yet. Payment processing can take a little longer."
                  : checkoutReturnStatus.value === "unavailable"
                    ? "Open your wallet to check payment status, or reload this page to check Pro again."
                    : "We’re refreshing your wallet to check your current Pro plan."}{" "}
            Payment receipts and credit pack status are available in your Not
            Organic wallet.
          </p>
          <div class="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <a href={WALLET_URL} class="underline">
              View wallet and payment status
            </a>
            {!auth.value.user && (
              <Link href="/signin/" class="underline">
                Sign in
              </Link>
            )}
          </div>
        </section>
      )}

      <div class="pricing-spread">
        <section id="individual-plans" aria-labelledby="plans-title">
          <header class="pricing-group">
            <h2 id="plans-title">Individual plans</h2>
          </header>
          <div class="pricing-pair">
            <article class="pricing-card" aria-labelledby="plan-free-title">
              <h3 id="plan-free-title">Free</h3>
              <p class="pricing-rate">
                <strong>$0</strong>
                <span>per month</span>
              </p>
              <p class="pricing-audience">
                Draft an essay today. Take it all the way to print.
              </p>
              <ul>
                <li>
                  Keep drafts on your device. Bring your own keys or a local
                  model for editorial feedback.
                </li>
                <li>
                  Print and ebook files for KDP, plus agent submission kits.
                </li>
                <li>
                  Sign in for House rules, editorial approvals and publication
                  themes.
                </li>
              </ul>
              <div class="pricing-action">
                <Link class="btn-paper" href="/editor/">
                  Start writing
                </Link>
                <p>Start locally without an account.</p>
              </div>
            </article>
            <article
              class="pricing-card pricing-pro"
              aria-labelledby="plan-pro-title"
            >
              <div class="pricing-plan-heading">
                <h3 id="plan-pro-title">Pro</h3>
                {providerPlanActive.value && <span>Current plan</span>}
              </div>
              <p class="pricing-rate">
                <strong>${TWYNE_PRO_PLAN.monthlyUsd}</strong>
                <span>per month</span>
              </p>
              <p class="pricing-audience">
                Talk a stubborn paragraph through with your editors.
              </p>
              <ul>
                <li>
                  Everything in Free, plus ${TWYNE_PRO_PLAN.monthlyCreditUsd} in
                  monthly AI credit.
                </li>
                <li>
                  Use credit for editorial feedback and live voice
                  conversations.
                </li>
                <li>
                  Unused included credit rolls over for one billing cycle. Add
                  more with{" "}
                  <a href="#credit-packs" class="underline">
                    credit packs
                  </a>
                  .
                </li>
              </ul>
              <div class="pricing-action">
                {!CHECKOUT_ENABLED && !providerPlanActive.value ? (
                  <a
                    href={purchaseWaitlistUrl(
                      "subscription",
                      TWYNE_PRO_PLAN.id,
                    )}
                    aria-describedby="pro-note"
                    class="btn-press"
                  >
                    Join the Pro waitlist
                  </a>
                ) : CHECKOUT_ENABLED &&
                  !auth.value.loading &&
                  !auth.value.user ? (
                  <Link
                    href="/signin/?returnTo=%2Fpricing%2F"
                    class="btn-press"
                    aria-describedby="pro-note"
                  >
                    Sign in for Pro
                  </Link>
                ) : (
                  <button
                    onClick$={subscribe}
                    aria-describedby="pro-note"
                    disabled={
                      busy.value ||
                      checkoutReturnStatus.value === "checking" ||
                      providerPlanActive.value ||
                      !CHECKOUT_ENABLED
                    }
                    class="btn-press"
                  >
                    {providerPlanActive.value
                      ? "Pro is active"
                      : !CHECKOUT_ENABLED
                        ? "New subscriptions available soon"
                        : busy.value
                          ? "Starting checkout…"
                          : "Subscribe to Pro"}
                  </button>
                )}
                <p id="pro-note">
                  {providerPlanActive.value
                    ? "Not Organic confirms your current Pro billing period."
                    : CHECKOUT_ENABLED
                      ? "Uses your Not Organic account. Your wallet confirms payment and credit availability."
                      : "Join through Not Organic. No payment is taken."}
                </p>
                {error.value && (
                  <div class="mt-3">
                    <ApplicationNotice
                      error={error.value}
                      compact
                      recoveryLabel={
                        error.value.code === "AUTHENTICATION_REQUIRED"
                          ? "Sign in"
                          : undefined
                      }
                      recoveryHref={
                        error.value.code === "AUTHENTICATION_REQUIRED"
                          ? "/signin/"
                          : undefined
                      }
                      onRetry$={
                        error.value.recovery.canRetry ? subscribe : undefined
                      }
                      onDismiss$={() => {
                        error.value = null;
                      }}
                    />
                  </div>
                )}
              </div>
            </article>
          </div>
        </section>

        <section id="publishing-plans" aria-labelledby="publishing-plans-title">
          <header class="pricing-group">
            <h2 id="publishing-plans-title">Publishing teams</h2>
            <div class="pricing-seats">
              <span aria-hidden="true">Seats</span>
              <NumericStepper
                ariaLabel="Seats"
                min={1}
                value={seatsInput.value === "" ? "" : Number(seatsInput.value)}
                invalid={seats === null}
                describedBy={seats === null ? "seat-error" : undefined}
                onValue$={(value) => {
                  seatsInput.value = value === null ? "" : String(value);
                  shareResult.value = "idle";
                }}
              />
            </div>
          </header>
          {seats === null && (
            <p class="pricing-seat-error" id="seat-error" role="status">
              Enter a positive whole number to see monthly totals.
            </p>
          )}
          <div class="pricing-pair">
            {PUBLISHING_PLANS.map((plan) => (
              <article
                key={plan.name}
                aria-labelledby={`plan-${plan.name.toLowerCase()}-title`}
                class="pricing-card"
              >
                <h3 id={`plan-${plan.name.toLowerCase()}-title`}>
                  {plan.name}
                </h3>
                <p class="pricing-rate">
                  <strong>${plan.monthlyUsd}</strong>
                  <span>per seat / month</span>
                </p>
                <p class="pricing-audience">{plan.audience}</p>
                <ul>
                  {plan.scope.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <div class="pricing-action">
                  <a class="btn-paper" href={accessRequestUrl(plan, seats)}>
                    Request {plan.name} access
                  </a>
                  <p aria-live="polite">
                    {seats === null
                      ? "Email us to arrange seats."
                      : `$${(plan.monthlyUsd * seats).toLocaleString("en-US")}/month for ${seats.toLocaleString("en-US")} ${seats === 1 ? "seat" : "seats"}.`}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
      <div class="pricing-colophon">
        <p>
          Free and Pro include the{" "}
          <Link class="underline" href="/docs/#publication-desk">
            publication desk
          </Link>
          . Email Twyne to arrange Studio or Press support. Hosted AI is billed
          separately for each team member.
        </p>
        <div class="pricing-share">
          <p>All prices in USD, before tax.</p>
          <button
            type="button"
            disabled={!estimateLink}
            onClick$={copyEstimate}
            aria-live="polite"
          >
            {shareResult.value === "copied"
              ? "Estimate link copied ✓"
              : "Copy link to this seat estimate"}
          </button>
          {shareResult.value === "manual" && (
            <label>
              Copy this estimate link
              <input
                type="url"
                readOnly
                value={estimateLink}
                onFocus$={(_, el) => el.select()}
              />
            </label>
          )}
        </div>
      </div>
      <section
        id="credit-packs"
        aria-labelledby="credits-title"
        class="mt-12 grid gap-6 border-t border-[var(--color-rule)] pt-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] md:gap-10"
      >
        <div>
          <h2
            id="credits-title"
            class="text-xl font-bold text-[var(--color-ink)]"
            style="font-family: var(--font-serif);"
          >
            Credit packs
          </h2>
          <p class="mt-2 max-w-prose text-[0.95rem] leading-relaxed text-[var(--color-ink-light)]">
            Hosted editorial AI without a subscription. A one-time pack is spent
            at the selected model’s rate, with no monthly charge or automatic
            refill.
          </p>
        </div>
        <div>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {TWYNE_CREDIT_PACKS.map((pack) =>
              creditsBlocked ? (
                <button
                  key={pack.id}
                  disabled
                  aria-describedby="credit-note"
                  class={packClass}
                >
                  Add ${pack.usd} credit
                </button>
              ) : availablePacks.value.includes(pack.id) ? (
                <button
                  key={pack.id}
                  onClick$={() => buyCredits(pack.id)}
                  disabled={busy.value}
                  aria-describedby="credit-note"
                  class={packClass}
                >
                  Add ${pack.usd} credit
                </button>
              ) : (
                <a
                  key={pack.id}
                  href={purchaseWaitlistUrl("credits", pack.id)}
                  aria-describedby="credit-note"
                  class={packClass}
                >
                  ${pack.usd} pack · Join waitlist
                </a>
              ),
            )}
          </div>
          <p
            id="credit-note"
            class="mt-3 text-sm text-[var(--color-ink-light)]"
            role="status"
          >
            {creditNote}
          </p>
          {busy.value && (
            <p class="mt-2 text-sm text-[var(--color-ink)]" role="status">
              Opening checkout…
            </p>
          )}
          {creditError.value && (
            <p class="mt-2 text-sm text-[var(--color-ink)]" role="alert">
              {creditError.value}{" "}
              <Link href="/signin/" class="underline">
                Sign in
              </Link>
            </p>
          )}
        </div>
      </section>

      <footer class="mt-12 border-t border-[var(--color-rule)] pt-8 text-sm text-[var(--color-ink-light)]">
        <div class="-my-3 flex flex-wrap gap-x-5">
          <a
            href={WALLET_URL}
            class="inline-flex min-h-11 items-center underline text-[var(--color-ink)]"
          >
            Open Not Organic wallet
          </a>
          {!auth.value.user && (
            <Link
              href="/signin/"
              class="inline-flex min-h-11 items-center underline text-[var(--color-ink)]"
            >
              Sign in to buy credits
            </Link>
          )}
        </div>
        <ul class="mt-5 max-w-3xl list-disc space-y-1.5 pl-5 leading-relaxed">
          <li>Cancel future subscription renewals anytime.</li>
          <li>
            Included and purchased credit is service credit, not cash. Model
            choice and manuscript length affect usage.
          </li>
          <li>
            Extra AI use and live voice draw on wallet credit, including
            eligible first-time members’ welcome credit.
          </li>
          <li>
            Credit packs do not add Pro features. Custom model training is not
            included.
          </li>
        </ul>
      </footer>
    </main>
  );
});

export const head: DocumentHead = {
  title: "Pricing | Twyne",
  meta: [
    {
      name: "description",
      content:
        "Compare Free, Pro, Studio and Press for writers and publishing teams. See monthly prices for hosted AI and publishing support, plus one-time credit packs.",
    },
  ],
};
