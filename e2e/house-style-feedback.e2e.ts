import { expect, test } from "@playwright/test";

test("a writer can review an inherited House standard against a quoted passage", async ({
  page,
}) => {
  const passage = "The night heron nests in reeds.";
  await page.route("**/__style_fixture", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>House style fixture</title>",
    }),
  );
  await page.goto("/__style_fixture");
  await page.evaluate(async (passage) => {
    const path = "/src/utils/idb.ts";
    const idb = await import(/* @vite-ignore */ path);
    await idb.saveFoliosToIdb([
      {
        id: "herons",
        name: "The night heron",
        type: "draft",
        createdAt: 1,
        updatedAt: 1,
      },
    ]);
    await idb.saveFolioContentToIdb(
      "herons",
      "<p>" + passage.replace("heron", "<em>heron</em>") + "</p>",
    );
    await idb.saveMetaToIdb("house-state", {
      charter: [
        {
          id: "voice",
          scope: "house",
          ownerRef: "house",
          kind: "voice",
          severity: "prefer",
          order: 0,
          text: "Name the species.",
          updatedAt: 1,
        },
      ],
    });
    await idb.saveAiSettingsToIdb({
      advancedMode: true,
      localExtraction: true,
      defaultProviderId: null,
      perFeature: {},
      showProviderTags: false,
      providers: [
        {
          id: "lfm",
          name: "Local extraction",
          type: "openai-compatible",
          apiKey: "",
          defaultModel: "LFM3",
          baseUrl: location.origin + "/v1",
        },
      ],
      judgement: { source: "endpoint", endpointUrl: location.origin },
    });
  }, passage);
  let extractionCalls = 0,
    judgementCalls = 0;
  await page.route("**/v1/chat/completions", async (route) => {
    const request = route.request().postDataJSON();
    expect(request.messages[1].content).toBe(passage);
    const reviewing = request.messages[0].content.includes("Name the species.");
    const example = reviewing ? passage : "night heron";
    extractionCalls++;
    await route.fulfill({
      json: {
        choices: [
          {
            finish_reason: "stop",
            message: { content: JSON.stringify({ example }) },
          },
        ],
      },
    });
  });
  await page.route("**/v1/systemone", async (route) => {
    const request = route.request().postDataJSON();
    if (request.questions.term) {
      expect(request.state.quotation).toBe("night heron");
    } else {
      expect(request.state.rule).toContain("Name the species.");
      expect(request.state.quotation).toBe(passage);
    }
    judgementCalls++;
    const answers = Object.fromEntries(
      Object.entries(
        request.questions as Record<string, { criteria: Record<string, null> }>,
      ).map(([key, question]) => {
        const options = Object.keys(question.criteria);
        return [
          key,
          {
            type: "choice",
            choice: options[key === "term" ? 2 : 0],
            confidence: 1,
            probabilities: Object.fromEntries(
              options.map((s, i) => [
                s,
                i === (key === "term" ? 2 : 0) ? 1 : 0,
              ]),
            ),
          },
        ];
      }),
    );
    await route.fulfill({
      json: {
        model: "test",
        usage: { input_tokens: 10, output_tokens: 0 },
        answers,
      },
    });
  });
  await page.goto("/house/publication/?folio=herons#style-feedback");
  const select = page.getByLabel("Rule to review");
  await select.selectOption({
    label: "Name the species.",
  });
  await page.getByRole("button", { name: "Check selected rule" }).click();
  await expect(
    page.locator("blockquote").filter({ hasText: passage }),
  ).toBeVisible();
  await expect(page.getByText("This passage follows the rule.")).toBeVisible();
  await expect(
    page.getByText("The rule is clear enough to use as written."),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Explore terminology" })
    .click();
  await expect(page.getByText("This passage follows the rule.")).toHaveCount(0);
  await page.getByRole("button", { name: "Look for a reusable term" }).click();
  await expect(
    page.getByText("Leave this wording specific to the manuscript."),
  ).toBeVisible();
  await expect(page.locator("blockquote")).toHaveText("night heron");
  expect([extractionCalls, judgementCalls]).toEqual([2, 2]);
});
