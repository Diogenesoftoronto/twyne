import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === origin)
      return route.continue();
    return route.abort();
  });
});

/** A one-page PDF with selectable text. */
function pdfWithText(line: string): Buffer {
  return pdfPage(`BT /F1 18 Tf 72 720 Td (${line}) Tj ET`);
}

/** A one-page PDF from one content stream, offsets computed rather than typed. */
function pdfPage(stream: string): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets)
    body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

/** A one-page PDF with a drawn box and no text layer, as a scanner makes. */
function pdfWithoutText(): Buffer {
  return pdfPage("72 600 240 120 re f");
}

/** A real one-pixel PNG, so the browser can decode it. */
const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function seedConversation(page: Page) {
  await page.route("**/__insert-seed", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("/__insert-seed");
  await page.evaluate(async () => {
    const path = "/src/utils/idb.ts";
    const idb = await import(/* @vite-ignore */ path);
    await idb.saveWriterSettingsToIdb(
      {
        ...(await idb.loadWriterSettingsFromIdb()),
        interviewStyle: "conversational",
      },
      false,
    );
    await idb.saveAiSettingsToIdb(
      {
        advancedMode: true,
        providers: [
          {
            id: "interview-fixture",
            name: "Interview fixture",
            type: "openai-compatible",
            baseUrl: location.origin + "/__interview-fixture",
            apiKey: "fixture",
            defaultModel: "interview-fixture",
          },
        ],
        defaultProviderId: "interview-fixture",
        perFeature: {},
        showProviderTags: false,
      },
      false,
    );
  });
}

test("a PDF handed over in the brief conversation is read and reaches the interviewer", async ({
  page,
}) => {
  const pdfLine = "Awards are capped at five thousand dollars";
  const question = "Who decides which applications are funded?";
  const prompts: string[] = [];
  const pictures: string[] = [];
  await page.route("**/__interview-fixture/chat/completions", async (route) => {
    const sent = JSON.stringify(route.request().postDataJSON());
    // A request carrying a picture is the reader, not the interviewer.
    if (sent.includes("data:image/")) {
      pictures.push(sent);
      const content = sent.includes("blank.png")
        ? "[nothing legible]"
        : sent.includes("scan.pdf")
          ? "Scanned: applications close on the first of March."
          : "Posted notice: awards are announced in June.";
      await route.fulfill({
        json: {
          id: "picture-fixture",
          object: "chat.completion",
          created: 1,
          model: "interview-fixture",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        },
      });
      return;
    }
    prompts.push(sent);
    const chunk = {
      id: "interview-fixture",
      object: "chat.completion.chunk",
      created: 1,
      model: "interview-fixture",
      choices: [
        {
          index: 0,
          delta: { role: "assistant", content: question },
          finish_reason: "stop",
        },
      ],
    };
    await route.fulfill({
      contentType: "text/event-stream",
      body: `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`,
    });
  });
  await seedConversation(page);
  await page.goto("/dossier/create/");

  const composer = page.getByRole("textbox", {
    name: "Your answer",
    exact: true,
  });
  await expect(composer).toBeVisible();
  const insert = page.getByRole("button", {
    name: "Insert reference material",
  });
  await expect(insert).toBeEnabled();
  await insert.click();
  // Each kind is an icon and a word; where it is read is on hover.
  const sheet = page.getByRole("group", { name: "Insert reference material" });
  await expect(sheet.getByRole("button", { name: "File" })).toHaveAttribute(
    "title",
    /Read on this device\. Pictures and scans are read by your model provider\./,
  );
  await expect(sheet.getByRole("button", { name: "Web page" })).toHaveAttribute(
    "title",
    /Fetched by Twyne's server/,
  );

  // A file that is not really a picture is refused in terms the writer can
  // act on, files nothing, and is never sent anywhere.
  const picker = page.locator('.insert-material input[type="file"]');
  await picker.setInputFiles({
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  });
  await expect(page.getByRole("alert")).toContainText(
    "broken.png could not be opened as a picture",
  );
  expect(pictures).toHaveLength(0);
  const filed = page.getByRole("list", {
    name: "Reference material on file",
  });
  await expect(filed).toHaveCount(0);

  await picker.setInputFiles({
    name: "grant-call.pdf",
    mimeType: "application/pdf",
    buffer: pdfWithText(pdfLine),
  });
  await expect(filed.getByText("grant-call", { exact: true })).toBeVisible();
  await expect(page.locator(".insert-material__status")).toContainText(
    "Filed grant-call.pdf (1 page)",
  );

  // Filing the same file again does not duplicate it.
  await picker.setInputFiles({
    name: "grant-call.pdf",
    mimeType: "application/pdf",
    buffer: pdfWithText(pdfLine),
  });
  await expect(page.locator(".insert-material__status")).toContainText(
    "already on file",
  );
  await expect(filed.getByRole("listitem")).toHaveCount(1);

  const before = prompts.length;
  await composer.fill("I am writing for small arts funders.");
  await composer.press("Enter");
  await expect(page.getByText(question, { exact: true }).last()).toBeVisible();
  expect(prompts.length).toBeGreaterThan(before);
  expect(prompts.at(-1)).toContain(pdfLine);
  // The reference travels with the turn; it is not shown as something said.
  await expect(page.getByText(pdfLine, { exact: false })).toHaveCount(0);

  await filed.getByRole("button", { name: "Remove grant-call" }).click();
  await expect(filed).toHaveCount(0);
  await composer.fill("And for the boards that oversee them.");
  await composer.press("Enter");
  await expect.poll(() => prompts.length).toBeGreaterThan(before + 1);
  expect(prompts.at(-1)).not.toContain(pdfLine);

  // A picture is read by the writer's model and filed as what it says.
  const status = page.locator(".insert-material__status");
  await insert.click();
  await picker.setInputFiles({
    name: "notice.png",
    mimeType: "image/png",
    buffer: ONE_PIXEL_PNG,
  });
  await expect(status).toContainText("Filed notice.png (read by a model)");
  await expect(filed.getByText("notice", { exact: true })).toBeVisible();
  expect(pictures).toHaveLength(1);
  expect(pictures[0]).toContain("Transcribe the words in it exactly");
  expect(pictures[0]).toContain("data:image/jpeg;base64,");
  expect(pictures[0]).toContain("notice.png");

  // A PDF with no text layer is a scan: its pages are read as pictures.
  await picker.setInputFiles({
    name: "scan.pdf",
    mimeType: "application/pdf",
    buffer: pdfWithoutText(),
  });
  await expect(status).toContainText(
    "Filed scan.pdf (1 page, read by a model)",
  );
  expect(pictures).toHaveLength(2);
  expect(pictures[1]).toContain("page 1 of 1");

  // A picture with nothing on it files nothing.
  await picker.setInputFiles({
    name: "blank.png",
    mimeType: "image/png",
    buffer: ONE_PIXEL_PNG,
  });
  await expect(page.getByRole("alert")).toContainText(
    "No words could be read from blank.png",
  );
  await expect(filed.getByRole("listitem")).toHaveCount(2);

  // What was read off the pictures reaches the interviewer like any reference.
  await page.keyboard.press("Escape");
  await composer.fill("When do they announce?");
  await composer.press("Enter");
  await expect
    .poll(() => prompts.at(-1) ?? "")
    .toContain("awards are announced in June");
  expect(prompts.at(-1)).toContain("applications close on the first of March");
  expect(prompts.at(-1)).toContain("Words read off the picture by a model");
});
