import { describe, expect, mock, test } from "bun:test";

const captured: Array<{
  event: string;
  properties: Record<string, unknown>;
}> = [];

mock.module("./posthog-context", () => ({
  maybeDisplayProgressSurvey: async () => {},
  capturePostHogEvent: async (
    event: string,
    properties: Record<string, unknown>,
  ) => {
    captured.push({ event, properties });
  },
}));

const { reportApplicationDiagnostic } = await import(
  "./application-diagnostics"
);

describe("application diagnostics", () => {
  test("captures sanitized production diagnostics without using the console", async () => {
    captured.length = 0;
    const warn = mock(() => {});
    const originalWarn = console.warn;
    console.warn = warn;
    try {
      reportApplicationDiagnostic(
        "twyne:ai:test",
        Object.assign(
          new Error(
            "Provider failed at https://private.example with api_key=secret",
          ),
          {
            provider: "openai",
            transcript: "private conversation",
          },
        ),
        { feature: "interview-turn" },
      );
      await Promise.resolve();
    } finally {
      console.warn = originalWarn;
    }

    expect(warn).not.toHaveBeenCalled();
    expect(captured).toHaveLength(1);
    const serialized = JSON.stringify(captured[0]);
    expect(serialized).toContain("PROVIDER_ERROR");
    expect(serialized).not.toContain("private.example");
    expect(serialized).not.toContain("api_key");
    expect(serialized).not.toContain("private conversation");
  });
});

describe("reference ids", () => {
  test("the reference returned is the reference logged", async () => {
    captured.length = 0;
    const shown = reportApplicationDiagnostic(
      "twyne:collaboration:share",
      new Error("plain failure with no server reference"),
      { operation: "share-folio" },
      { source: "convex" },
    );
    await Promise.resolve();
    expect(captured).toHaveLength(1);
    expect(captured[0]!.properties.twyne_error_reference_id).toBe(
      shown.referenceId,
    );
    expect(shown.source).toBe("convex");
    expect(shown.metadata?.operation).toBe("share-folio");
  });

  test("share dialog shows the reported error instead of normalizing twice", async () => {
    const source = await Bun.file(
      "src/components/collaboration/share-dialog.tsx",
    ).text();
    // Every handler that reports must assign the reported error.
    const reports = source.match(/reportApplicationDiagnostic\(/g) ?? [];
    const assigned = source.match(/=\s*reportApplicationDiagnostic\(/g) ?? [];
    expect(reports.length).toBeGreaterThan(0);
    expect(assigned.length).toBe(reports.length);
  });
});
