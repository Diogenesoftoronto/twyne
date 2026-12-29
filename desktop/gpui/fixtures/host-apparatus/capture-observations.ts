/**
 * Records `browser-observations.json`: the original pure Apparatus functions,
 * run over `probe-input.json` in a real headless Chromium. The page is blank;
 * no application origin, storage, provider or network is involved.
 *
 *   bun desktop/gpui/fixtures/host-apparatus/capture-observations.ts
 */
import { chromium } from "playwright";

const directory = import.meta.dir;
const input = await Bun.file(`${directory}/probe-input.json`).json();
const bundled = await Bun.build({
  entrypoints: [`${directory}/browser-functions.ts`],
  target: "browser",
});
if (!bundled.success) throw new AggregateError(bundled.logs);
const script = await bundled.outputs[0].text();
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    locale: "en-US",
    timezoneId: "America/Toronto",
    offline: true,
  });
  const page = await context.newPage();
  await page.goto("about:blank");
  const observed = await page.evaluate(
    async ({ probe, script }: any) => {
      const original = await import(
        URL.createObjectURL(new Blob([script], { type: "text/javascript" }))
      );
      const portable = <T>(value: T): T => JSON.parse(JSON.stringify(value));
      const local = new Intl.DateTimeFormat().resolvedOptions();
      return {
        browser: navigator.userAgent,
        locale: portable({
          locale: local.locale,
          calendar: local.calendar,
          numberingSystem: local.numberingSystem,
          timeZone: local.timeZone,
          year: local.year,
          month: local.month,
          day: local.day,
        }),
        detection: probe.detect.map((row: any) => ({
          ...row,
          expected: portable({
            citations: original.detectCitations(row.text, row.baseOffset),
          }),
        })),
        formatting: probe.format.flatMap((row: any) =>
          ["mla", "apa", "chicago"].map((style) => ({
            name: row.name,
            entry: row.entry,
            style,
            expected: portable({
              index: 0,
              id: row.entry.id,
              folioId: row.entry.folioId,
              citation: original.formatCitation(row.entry, style),
              footnote: original.footnoteCite(row.entry, style),
              normalizedUrl: original.normalizeUrl(row.entry.url),
            }),
          })),
        ),
        build: probe.build.map((row: any) => {
          const incoming = original.buildBibEntryFromFormattedCitation(
            row.citation,
            { title: row.citation.text, url: row.citation.lookupUrl },
            row.folioId,
            row.now,
          );
          const existing = original.findBibliographyEntryByUrl(
            row.bibliography,
            incoming.url,
            row.folioId,
          );
          return {
            ...row,
            expected: portable(
              existing
                ? {
                    entry: { ...existing, ...incoming, id: existing.id },
                    mergeTarget: {
                      index: row.bibliography.indexOf(existing),
                      expectedRawRow: existing,
                    },
                  }
                : { entry: incoming, mergeTarget: null },
            ),
          };
        }),
      };
    },
    { probe: input, script },
  );
  const { browser: agent, locale, ...rows } = observed;
  await Bun.write(
    `${directory}/browser-observations.json`,
    JSON.stringify(
      {
        observedAt: new Date().toISOString(),
        browser: agent,
        locale,
        origin: page.url(),
        ...rows,
        originalEditorHtmlUnchanged: true,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `${rows.detection.length} scans, ${rows.formatting.length} citations and ${rows.build.length} source candidates in ${agent}`,
  );
} finally {
  await browser.close();
}
