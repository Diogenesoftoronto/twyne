/** What a job costs, where it goes, and what to do when it goes wrong. */
import type { AtlasFault } from "./contract";
import type { Job, JobKind } from "./prints";

/** World Labs changes its prices without us, so ours are always dated. */
export const PRICED_ON = "29 December 2026";
export const RATE_CARD =
  "https://atlas.worldlabs.ai/settings/credits/developer";
export const KEYS_PAGE = "https://atlas.worldlabs.ai/developers";
export const PRIVACY_PAGE = "https://atlas.worldlabs.ai/settings/general";

export type Priced = Exclude<JobKind, "world"> | "draft" | "fine";

/** In dollars, where World Labs' public documents give a price at all. */
const PRICES: Partial<Record<Priced, string>> = { draft: "$0.50", fine: "$5" };

/** What a press of the key will cost, as far as anybody outside can know. */
export function priceSaid(what: Priced): { short: string; long: string } {
  const price = PRICES[what];
  return price
    ? {
        short: price,
        long: `World Labs charges your account. Its documents gave ${price} for this on ${PRICED_ON}, and nothing for a run that fails. Your rate card there has today’s price.`,
      }
    : {
        short: "see your rate card",
        long: "World Labs charges your account. It does not publish a price for this: your rate card there has it.",
      };
}

/** Whole minutes, where World Labs says how long a thing takes. */
export const TAKES: Partial<Record<Priced, string>> = {
  draft: "about half a minute",
  fine: "about a quarter of an hour, sometimes twice that",
};

/** What the writer can do next. */
export type Next = "again" | "anew" | "key" | "words" | "sign-in" | "account";

/**
 * "again" goes on with the same job, which is only ever charged once. "anew"
 * is another job.
 */
export const FAULTS: Record<AtlasFault, { says: string; next: Next | null }> = {
  "signed-out": {
    says: "Your World Labs key is kept with your Twyne account. Sign in, and this goes on.",
    next: "sign-in",
  },
  "not-set-up": {
    says: "This copy of Twyne has nowhere safe to keep a World Labs key, so nothing can be sent from it.",
    next: null,
  },
  "no-key": {
    says: "There is no World Labs key on your account.",
    next: "key",
  },
  "too-big": { says: "That picture is too large to send.", next: null },
  "too-fast": {
    says: "That was a lot in one minute. Wait a little, then go on.",
    next: "again",
  },
  key: {
    says: "World Labs does not accept this key. Put in another, then go on.",
    next: "key",
  },
  scope: {
    says: "This key is not allowed to do that. It has to be able to create tasks and assets, and to read operations and assets.",
    next: "key",
  },
  region: {
    says: "World Labs first wants to know where your account is based. Say so in its settings, then go on.",
    next: "account",
  },
  "not-offered": {
    says: "World Labs does not offer this where your account is based.",
    next: null,
  },
  credit: {
    says: "Your World Labs account has no credit for this. Add some there, then go on. It stays the same job and is charged once.",
    next: "account",
  },
  limit: {
    says: "Your World Labs account has reached its spending limit for this month. Raise it there, or go on next month.",
    next: "account",
  },
  seat: {
    says: "World Labs wants a paid seat on your account for this.",
    next: "account",
  },
  content: {
    says: "World Labs would not take this under its content policy. Change the words and send it again.",
    next: "words",
  },
  refused: {
    says: "World Labs could not read the request. It may have changed since this part of Twyne was made.",
    next: "anew",
  },
  conflict: {
    says: "World Labs already has another job under this number. Send it as a new one.",
    next: "anew",
  },
  gone: {
    says: "World Labs no longer has this job, or something it needs. It keeps them for thirty days.",
    next: "anew",
  },
  busy: {
    says: "World Labs is taking no more jobs from your account just now.",
    next: "again",
  },
  down: { says: "World Labs is not answering properly.", next: "again" },
  unreachable: {
    says: "World Labs cannot be reached from here.",
    next: "again",
  },
  throttled: {
    says: "World Labs had no machine free and let the job go.",
    next: "anew",
  },
  slow: { says: "World Labs ran out of time on this one.", next: "anew" },
  failed: {
    says: "World Labs tried, and could not finish this one.",
    next: "anew",
  },
  stopped: { says: "World Labs stopped this one.", next: "anew" },
  empty: {
    says: "World Labs said it was done, and sent nothing back.",
    next: "anew",
  },
  lost: {
    says: "It is done at World Labs, but could not be fetched. Try again.",
    next: "again",
  },
  full: {
    says: "This device has no room for it. World Labs still has it: make some room here, then go on.",
    next: "again",
  },
};

const NAMES: Record<JobKind, [string, string]> = {
  view: ["Painting the view", "The view is painted"],
  round: ["Painting the room from all sides", "The room is painted"],
  world: ["Building the room", "The room can be walked into"],
  lens: ["Measuring the photograph", "The photograph is measured"],
  beyond: ["Looking past the photograph", "The view past it is there"],
};
export const jobSaid = (job: Pick<Job, "kind">): string => NAMES[job.kind][0];
export const doneSaid = (job: Pick<Job, "kind">): string => NAMES[job.kind][1];

/** How far along it is, in the order things happen. */
export function stepSaid(job: Job, strain: AtlasFault | undefined): string {
  if (strain)
    return job.operationId
      ? `${FAULTS[strain].says} The job goes on there; Twyne asks again.`
      : `${FAULTS[strain].says} Trying again.`;
  if (job.stopKey) return "Asking World Labs to stop";
  if (job.result) return "Bringing it home";
  if (job.operationId) return "World Labs is at work on it";
  return job.sentAt ? "Sending" : "Getting it ready to send";
}
