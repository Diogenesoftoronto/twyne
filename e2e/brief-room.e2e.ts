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

type WireQuestion = {
  type: "noul" | "choice" | "score";
  criteria?: Record<string, null> | string[];
};

/**
 * A stand-in for System One. It reads the brief the way the test needs it
 * read: an entry with "mostly" in it is thin, a line ending in a question
 * mark is an ask, and the target reader is always the best fit to respond.
 * The strength meter and the floor ask about the same entries, so they agree.
 */
function judge(body: {
  state: Record<string, string>;
  questions: Record<string, WireQuestion>;
}) {
  const line = body.state.floor_line ?? "";
  const entry = (id: string) => {
    const field = Object.keys(body.state).find((key) =>
      id.startsWith(`f_${key}_`),
    );
    return field ? body.state[field] : "";
  };
  const answers: Record<string, unknown> = {};
  for (const [id, question] of Object.entries(body.questions)) {
    if (question.type === "noul") {
      const noul =
        id === "floor_asking"
          ? line.trim().endsWith("?")
            ? 0.92
            : 0.04
          : id.startsWith("f_")
            ? entry(id).includes("mostly")
              ? 0.05
              : 0.95
            : 0.1;
      answers[id] = { type: "noul", noul };
      continue;
    }
    const options = Array.isArray(question.criteria)
      ? question.criteria
      : Object.keys(question.criteria ?? {});
    if (question.type === "choice") {
      const pick =
        options.find((option) => option.startsWith("Le Lecteur")) ?? options[0];
      answers[id] = {
        type: "choice",
        choice: pick,
        probabilities: Object.fromEntries(
          options.map((option) => [option, option === pick ? 0.7 : 0.05]),
        ),
        confidence: 0.6,
      };
      continue;
    }
    answers[id] = {
      type: "score",
      score: 1,
      legend: Object.fromEntries(options.map((option, i) => [i, option])),
      probabilities: { "1": 1 },
      confidence: 0.5,
    };
  }
  return {
    model: "fixture-judgement",
    answers,
    usage: { input_tokens: 1, output_tokens: 1 },
  };
}

async function seedRoom(page: Page) {
  await page.route("**/__room-seed", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("/__room-seed");
  await page.evaluate(async () => {
    const path = "/src/utils/idb.ts";
    const idb = await import(/* @vite-ignore */ path);
    await idb.saveAiSettingsToIdb(
      {
        advancedMode: true,
        providers: [
          {
            id: "room-fixture",
            name: "Room fixture",
            type: "openai-compatible",
            baseUrl: location.origin + "/__room-fixture",
            apiKey: "fixture",
            defaultModel: "room-fixture",
          },
        ],
        defaultProviderId: "room-fixture",
        perFeature: {},
        showProviderTags: false,
        judgement: {
          source: "endpoint",
          endpointUrl: location.origin + "/__judgement-fixture",
        },
      },
      false,
    );
  });
}

test("the brief files strong answers, has an editor press thin ones, and answers what is asked", async ({
  page,
}) => {
  const press = "**Unclear.** Which funder do you picture reading this?";
  const reply = "One reader in the room, one over their shoulder.";
  const roomPrompts: Array<{ system: string; user: string }> = [];
  await page.route("**/__judgement-fixture/v1/systemone", async (route) => {
    await route.fulfill({ json: judge(route.request().postDataJSON()) });
  });
  await page.route("**/__room-fixture/chat/completions", async (route) => {
    const body = route.request().postDataJSON() as {
      stream?: boolean;
      messages: Array<{ role: string; content: unknown }>;
    };
    const text = (role: string) =>
      body.messages
        .filter((message) => message.role === role)
        .map((message) =>
          typeof message.content === "string"
            ? message.content
            : JSON.stringify(message.content),
        )
        .join("\n");
    const system = text("system");
    const user = text("user");
    const inRoom = system.includes("## The brief room");
    if (inRoom) roomPrompts.push({ system, user });
    const content = !inRoom
      ? "What else should the room know?"
      : system.includes("put something to the room")
        ? reply
        : press;
    if (body.stream) {
      const chunk = {
        id: "room-fixture",
        object: "chat.completion.chunk",
        created: 1,
        model: "room-fixture",
        choices: [
          {
            index: 0,
            delta: { role: "assistant", content },
            finish_reason: "stop",
          },
        ],
      };
      await route.fulfill({
        contentType: "text/event-stream",
        body: `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`,
      });
      return;
    }
    await route.fulfill({
      json: {
        id: "room-fixture",
        object: "chat.completion",
        created: 1,
        model: "room-fixture",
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
  });
  // The Room's cut-out portraits live in the media bucket; a checkout that has
  // not pulled them still has the same drawings on their paper.
  await page.route(
    "**/assets/manual/editors/*-transparent-480.webp",
    async (route) => {
      const id = new URL(route.request().url()).pathname
        .split("/")
        .pop()!
        .replace("-transparent-480.webp", "");
      await route.fulfill({
        path: `public/assets/manual/editors/${id}.webp`,
        contentType: "image/webp",
      });
    },
  );
  await seedRoom(page);
  await page.goto("/dossier/create/");

  // The toggle is an icon now; its name is on hover and for assistive tech.
  const tools = page.locator(".brief-folder-tools");
  await expect(tools).toHaveAttribute("data-mode", "form");
  await expect(
    tools.getByRole("button", { name: "Use conversation" }),
  ).toHaveAttribute("title", "Talk the whole brief through with the room");
  await expect(tools).not.toContainText(/\S/);

  const thread = page.getByLabel("The room on this question");
  const progress = page.getByRole("progressbar");

  // A strong answer behaves like the form: filed, and the next question.
  const title = page.locator('[data-dossier-step="0"]');
  await title.fill("Small money");
  await title.press("Enter");
  await expect(progress).toHaveAttribute("aria-valuenow", "2");
  expect(roomPrompts).toHaveLength(0);

  // A thin answer draws one editor, in place, and files nothing.
  await page.getByRole("button", { name: /^Audience\b/ }).click();
  const reader = page.locator('[data-dossier-step="2"]');
  await reader.fill("Funders, mostly.");
  await reader.evaluate((field: HTMLTextAreaElement) =>
    Object.assign(window, { readerField: field }),
  );
  await reader.press("Control+Enter");
  await expect(
    thread.getByText("Which funder do you picture reading this?"),
  ).toBeVisible();
  await expect(thread.locator("strong")).toHaveText("Unclear.");
  await expect(
    thread.getByRole("img", { name: "Le Lecteur, The Target Reader" }),
  ).toBeVisible();
  await expect(thread.locator(".room-line").first()).toHaveAttribute(
    "title",
    /Best fit of the room, 70%/,
  );
  // The face is the one the Room at the Desk shows, drawn, not initials.
  const face = thread
    .locator('.room-line [data-persona-portrait="reader"]')
    .first();
  await expect(face.locator("img")).toHaveAttribute(
    "src",
    "/assets/manual/editors/reader-transparent-480.webp",
  );
  await expect
    .poll(() =>
      face
        .locator("img")
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(face).not.toHaveAttribute("data-portrait-fallback", "true");
  await expect(progress).toHaveAttribute("aria-valuenow", "3");
  await expect(reader).toHaveValue("Funders, mostly.");
  expect(
    await reader.evaluate((field) => ({
      sameNode: Reflect.get(window, "readerField") === field,
      focused: document.activeElement === field,
    })),
  ).toEqual({ sameNode: true, focused: true });
  expect(roomPrompts).toHaveLength(1);
  expect(roomPrompts[0].system).toContain("You are Le Lecteur");
  expect(roomPrompts[0].system).toContain("Press on the one thing");
  expect(roomPrompts[0].user).toContain("QUESTION AT HAND (Reader)");
  expect(roomPrompts[0].user).toContain("Funders, mostly.");
  expect(roomPrompts[0].user).toContain("- Working title: Small money");
  expect(roomPrompts[0].user).toContain("WHAT IS MISSING");

  // Sharpening the answer in place files it, with no second note.
  await reader.fill("Program officers at arts funders under $2M a year");
  await reader.press("Control+Enter");
  await expect(progress).toHaveAttribute("aria-valuenow", "4");
  expect(roomPrompts).toHaveLength(1);

  // A question is answered, kept in the thread, and never filed as the entry.
  const intent = page.locator('[data-dossier-step="3"]');
  await intent.fill("Can it do two things at once?");
  await intent.press("Control+Enter");
  await expect(thread.getByText(reply)).toBeVisible();
  await expect(thread.getByText("Can it do two things at once?")).toBeVisible();
  await expect(intent).toHaveValue("");
  await expect(progress).toHaveAttribute("aria-valuenow", "4");
  expect(roomPrompts).toHaveLength(2);
  expect(roomPrompts[1].system).toContain("put something to the room");

  // Material can be handed over from the same sheet.
  await page.getByRole("button", { name: "Insert reference material" }).click();
  const sheet = page.getByRole("group", { name: "Insert reference material" });
  await expect(sheet.getByRole("button", { name: "File" })).toBeVisible();
  await sheet
    .locator('input[type="file"]')
    .or(page.locator('.insert-material input[type="file"]'))
    .first()
    .setInputFiles({
      name: "call.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Awards are capped at five thousand dollars."),
    });
  await expect(page.locator(".insert-material__status")).toContainText(
    "Filed call.txt",
  );
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  // The thread stays with its question.
  await page.getByRole("button", { name: /^Audience\b/ }).click();
  await expect(
    thread.getByText("Which funder do you picture reading this?"),
  ).toBeVisible();

  // "File as is" keeps a thin answer and moves on.
  await page.getByRole("button", { name: /^Success signal\b/ }).click();
  const landing = page.locator('[data-dossier-step="6"]');
  await landing.fill("People like it, mostly.");
  await landing.press("Control+Enter");
  const fileAsIs = thread.getByRole("button", { name: "File as is" });
  await expect(fileAsIs).toHaveAttribute(
    "title",
    "File this answer as it is and move on",
  );
  await fileAsIs.click();
  await expect(progress).toHaveAttribute("aria-valuenow", "8");
  await page.getByRole("button", { name: /^Success signal\b/ }).click();
  await expect(landing).toHaveValue("People like it, mostly.");

  // What was said under a question is kept with the rest of the draft.
  await page.reload();
  await page.getByRole("button", { name: /^Audience\b/ }).click();
  await expect(
    thread.getByText("Which funder do you picture reading this?"),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Goal\b/ }).click();
  await expect(thread.getByText(reply)).toBeVisible();
  await expect(thread.getByText("Can it do two things at once?")).toBeVisible();
});
