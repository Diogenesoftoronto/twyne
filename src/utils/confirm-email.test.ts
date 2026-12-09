import { describe, expect, test } from "bun:test";
import { ConvexError } from "convex/values";
import {
  createAppError,
  normalizeApplicationError,
  statusToCode,
} from "./application-errors";
import {
  addressLabel,
  applyCodeBackspace,
  applyCodeInput,
  codeValue,
  CONFIRM_EMAIL_REQUEST_EVENT,
  confirmationErrorMessage,
  confirmationPortalUrl,
  confirmOutcomeMessage,
  emptyCode,
  formatCountdown,
  needsEmailConfirmation,
  requestEmailConfirmation,
  safeReturnPath,
  secondsUntil,
  takeConfirmedCallback,
  type ConfirmEmailRequestDetail,
} from "./confirm-email";

describe("code entry", () => {
  test("a typed digit fills its box and moves to the next", () => {
    const entry = applyCodeInput(emptyCode(), 0, "4");
    expect(entry).toEqual({
      digits: ["4", "", "", "", "", ""],
      focusIndex: 1,
      complete: false,
    });
  });

  test("a pasted code fills every box and completes", () => {
    for (const pasted of ["123456", " 123 456 ", "123-456", "code: 123456"]) {
      const entry = applyCodeInput(emptyCode(), 3, pasted);
      expect(codeValue(entry.digits)).toBe("123456");
      expect(entry.complete).toBe(true);
      expect(entry.focusIndex).toBe(5);
    }
  });

  test("a partial paste spreads from the box it landed in", () => {
    const entry = applyCodeInput(["1", "", "", "", "", ""], 1, "23");
    expect(entry.digits).toEqual(["1", "2", "3", "", "", ""]);
    expect(entry.focusIndex).toBe(3);
    expect(entry.complete).toBe(false);
  });

  test("the last digit auto-submits", () => {
    const entry = applyCodeInput(["1", "2", "3", "4", "5", ""], 5, "6");
    expect(entry.complete).toBe(true);
    expect(codeValue(entry.digits)).toBe("123456");
  });

  test("letters are ignored and clear nothing else", () => {
    const entry = applyCodeInput(["1", "2", "", "", "", ""], 2, "x");
    expect(entry.digits).toEqual(["1", "2", "", "", "", ""]);
    expect(entry.focusIndex).toBe(2);
  });

  test("backspace on an empty box steps back", () => {
    expect(applyCodeBackspace(["1", "2", "", "", "", ""], 2)).toEqual({
      digits: ["1", "", "", "", "", ""],
      focusIndex: 1,
      complete: false,
    });
    expect(applyCodeBackspace(["1", "2", "", "", "", ""], 1).focusIndex).toBe(
      1,
    );
  });
});

describe("resend countdown", () => {
  test("counts whole seconds down to zero", () => {
    expect(secondsUntil(10_500, 0)).toBe(11);
    expect(secondsUntil(0, 10)).toBe(0);
    expect(secondsUntil(null, 10)).toBe(0);
    expect(formatCountdown(62)).toBe("1:02");
    expect(formatCountdown(0)).toBe("0:00");
  });
});

describe("copy", () => {
  test("names the address, or says 'your email address'", () => {
    expect(addressLabel("w•••@example.test")).toBe("w•••@example.test");
    expect(addressLabel(undefined)).toBe("your email address");
  });

  test("each confirm outcome has its own words", () => {
    expect(confirmOutcomeMessage({ ok: true })).toBeNull();
    expect(confirmOutcomeMessage({ ok: false, reason: "invalid" })).toContain(
      "doesn't match",
    );
    expect(confirmOutcomeMessage({ ok: false, reason: "expired" })).toContain(
      "expired",
    );
    expect(
      confirmOutcomeMessage({
        ok: false,
        reason: "rate_limited",
        retryAfterMs: 90_000,
      }),
    ).toContain("1:30");
  });

  test("hosted-page errors are specific, and unknown codes still read", () => {
    expect(confirmationErrorMessage("verification_code_expired")).toContain(
      "expired",
    );
    expect(confirmationErrorMessage("invalid_link")).toContain("isn't valid");
    expect(confirmationErrorMessage("email_taken")).toContain(
      "another Not Organic account",
    );
    expect(confirmationErrorMessage(null)).toContain("couldn't confirm");
  });
});

describe("hosted confirmation page", () => {
  test("returns to Twyne's allow-listed callback", () => {
    const url = new URL(
      confirmationPortalUrl(
        "https://id.notorganic.info/confirm?flow=abc&return_to=https://evil.example/",
        "https://twyne.love",
      )!,
    );
    expect(url.searchParams.get("flow")).toBe("abc");
    expect(url.searchParams.get("return_to")).toBe(
      "https://twyne.love/auth/notorganic/",
    );
  });

  test("only https portal links are opened", () => {
    for (const bad of [
      "javascript:alert(1)",
      "http://id.notorganic.info/confirm",
      "https://user:pass@id.notorganic.info/",
      "not a url",
      undefined,
    ]) {
      expect(confirmationPortalUrl(bad, "https://twyne.love")).toBeNull();
    }
  });

  test("return paths stay on this origin and never loop to the callback", () => {
    expect(safeReturnPath("/editor?folio=1")).toBe("/editor?folio=1");
    for (const bad of [
      "//evil.example/",
      "https://evil.example/",
      "/\\evil",
      "/auth/notorganic/?confirmed=1",
      null,
    ]) {
      expect(safeReturnPath(bad)).toBeNull();
    }
  });
});

describe("request bus", () => {
  test("opens the sheet with hints and runs the resume callback once", () => {
    // A plain target: other suites swap the global Event classes for jsdom's.
    const seen: ConfirmEmailRequestDetail[] = [];
    const target = {
      dispatchEvent(event: Event) {
        expect(event.type).toBe(CONFIRM_EMAIL_REQUEST_EVENT);
        seen.push((event as CustomEvent<ConfirmEmailRequestDetail>).detail);
        return true;
      },
    };
    let resumed = 0;
    const id = requestEmailConfirmation(
      {
        verification: { emailHint: "w•••@example.test" },
        resumeLabel: "Back to sharing",
        onConfirmed: () => {
          resumed++;
        },
      },
      target,
    );
    expect(seen).toEqual([
      {
        id,
        verification: { emailHint: "w•••@example.test" },
        resumeLabel: "Back to sharing",
      },
    ]);
    takeConfirmedCallback(id)?.();
    expect(takeConfirmedCallback(id)).toBeUndefined();
    expect(resumed).toBe(1);
  });
});

describe("recovery mapping", () => {
  test("a Convex email_not_verified error becomes EMAIL_NOT_VERIFIED / confirm-email", () => {
    const error = normalizeApplicationError(
      new ConvexError({
        code: "email_not_verified",
        title: "Confirm your email",
        message: "Confirm your email to get started.",
        retryable: false,
        recovery: "confirm_email",
        referenceId: "4c1f6c7e-0000-4000-8000-000000000001",
        upstreamStatus: 403,
        upstreamCode: "email_not_verified",
        operation: "share-folio",
        verification: {
          url: "https://id.notorganic.info/confirm",
          emailHint: "w•••@example.test",
          resendAvailableAt: 1_900_000_000_000,
          ticket: "vt_must_not_survive_0123456789",
        },
      }),
      { source: "convex" },
    );
    expect(error.code).toBe("EMAIL_NOT_VERIFIED");
    expect(error.recovery).toEqual({
      action: "confirm-email",
      canRetry: false,
    });
    expect(error.referenceId).toBe("4c1f6c7e-0000-4000-8000-000000000001");
    expect(error.verification).toEqual({
      url: "https://id.notorganic.info/confirm",
      emailHint: "w•••@example.test",
      resendAvailableAt: 1_900_000_000_000,
    });
    expect(error.metadata).toMatchObject({
      operation: "share-folio",
      upstreamStatus: 403,
      upstreamCode: "email_not_verified",
    });
    expect(JSON.stringify(error)).not.toContain("vt_must_not_survive");
    expect(needsEmailConfirmation(error)).toBe(true);
  });

  test("a bare 403 is still permission denied; with the upstream code it is not", () => {
    expect(statusToCode(403, "convex")).toBe("PERMISSION_DENIED");
    expect(statusToCode(403, "convex", "email_not_verified")).toBe(
      "EMAIL_NOT_VERIFIED",
    );
    expect(statusToCode(403, "auth", "integration_not_approved")).toBe(
      "PERMISSION_DENIED",
    );
  });

  test("a provider 403 email_not_verified is not mistaken for configuration", () => {
    const error = normalizeApplicationError(
      { provider: "notorganic", status: 403, code: "email_not_verified" },
      { source: "provider" },
    );
    expect(error.code).toBe("EMAIL_NOT_VERIFIED");
  });

  test("an auth refusal body carrying upstreamCode maps to confirm-email", () => {
    const error = normalizeApplicationError(
      {
        name: "BetterAuthError",
        status: 403,
        body: {
          code: "email_not_verified",
          upstreamCode: "email_not_verified",
          verification: { emailHint: "w•••@example.test" },
        },
      },
      { source: "auth" },
    );
    expect(error.code).toBe("EMAIL_NOT_VERIFIED");
    expect(error.verification?.emailHint).toBe("w•••@example.test");
  });

  test("verification hints are dropped from other codes and sanitized", () => {
    expect(
      createAppError("PERMISSION_DENIED", {
        verification: { emailHint: "x" },
      }).verification,
    ).toBeUndefined();
    expect(
      createAppError("EMAIL_NOT_VERIFIED", {
        verification: { url: "javascript:alert(1)", emailHint: "<b>x</b>" },
      }).verification,
    ).toBeUndefined();
  });

  test("pro_required gets its reviewed sentence and the upgrade recovery", () => {
    const error = normalizeApplicationError(
      new ConvexError({
        code: "permission_denied",
        title: "Sharing is a Pro feature",
        message: "server prose is never shown",
        retryable: false,
        kind: "pro_required",
        recovery: "upgrade",
      }),
      { source: "convex" },
    );
    expect(error.code).toBe("PERMISSION_DENIED");
    expect(error.recovery.action).toBe("upgrade");
    expect(error.metadata?.kind).toBe("pro_required");
    expect(error.message).toContain("Twyne Pro");
    expect(error.message).not.toContain("server prose");
  });
});
