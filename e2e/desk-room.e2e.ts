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

const FOLIO = "e2e-desk-room";
const DRAFT =
  "Small grants are not charity. The orchard on Mill Road was bought with nine hundred dollars.";

type WireQuestion = {
  type: "noul" | "choice" | "score";
  criteria?: Record<string, null> | string[];
};

/**
 * A stand-in for System One at the desk: asked who fits, it always picks the
 * sceptic, so the test can tell a judged floor from an @mention.
 */
function judge(body: { questions: Record<string, WireQuestion> }) {
  const answers: Record<string, unknown> = {};
  for (const [id, question] of Object.entries(body.questions)) {
    const options = Array.isArray(question.criteria)
      ? question.criteria
      : Object.keys(question.criteria ?? {});
    if (question.type !== "choice") {
      answers[id] = { type: "noul", noul: 0.5 };
      continue;
    }
    const pick =
      options.find((option) => option.startsWith("Mlle. Sceptique")) ??
      options[0];
    answers[id] = {
      type: "choice",
      choice: pick,
      probabilities: Object.fromEntries(
        options.map((option) => [option, option === pick ? 0.8 : 0.05]),
      ),
      confidence: 0.7,
    };
  }
  return {
    model: "fixture-judgement",
    answers,
    usage: { input_tokens: 1, output_tokens: 1 },
  };
}

async function seedDesk(page: Page) {
  await page.route("**/__desk-seed", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("/__desk-seed");
  await page.evaluate(
    async ({ folio, draft }) => {
      localStorage.setItem(
        "twyne:editor:view:v1",
        JSON.stringify({ zenMode: false, compositorOpen: false }),
      );
      const path = "/src/utils/idb.ts";
      const idb = await import(/* @vite-ignore */ path);
      const now = Date.now();
      await idb.saveFoliosToIdb([
        {
          id: folio,
          name: "Small money",
          type: "draft",
          createdAt: now,
          updatedAt: now,
        },
      ]);
      await idb.saveFolioContentToIdb(folio, `<p>${draft}</p>`);
      await idb.saveActiveFolioIdToIdb(folio);
      await idb.saveBriefToIdb(folio, {
        answers: {
          workingTitle: "Small money",
          format: "Essay",
          audience: "Program officers at arts funders under $2M a year",
          goal: "",
          tone: "",
          constraints: "",
          successSignal: "",
        },
        attachments: [],
        createdAt: now,
        updatedAt: now,
      });
      // What an editor pressed on while the brief was written.
      await idb.saveMetaToIdb(`room-log:${folio}`, [
        {
          id: "audience-earlier",
          speakerId: "reader",
          text: "**Unclear.** Which funder do you picture reading this?",
          why: "This answer reads as vague.",
          at: now - 60_000,
          field: "audience",
        },
      ]);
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
    },
    { folio: FOLIO, draft: DRAFT },
  );
}

test("the room at the desk shares the brief's thread, picks who answers, and hands on once", async ({
  page,
}) => {
  const first =
    "Unproven. Nine hundred dollars is asserted, not shown. Lecteur?";
  const second = "I kept reading for the orchard, not the sum.";
  const direct = "Too long by a clause.";
  const prompts: Array<{ system: string; user: string }> = [];
  let judged = 0;
  await page.route("**/__judgement-fixture/v1/systemone", async (route) => {
    const body = route.request().postDataJSON() as {
      state: Record<string, string>;
      questions: Record<string, WireQuestion>;
    };
    if ("floor_speaker" in body.questions) judged++;
    await route.fulfill({ json: judge(body) });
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
    const atDesk = system.includes("## The room at the desk");
    if (atDesk) prompts.push({ system, user });
    const content = !atDesk
      ? "Noted."
      : system.includes("handed the rest to you")
        ? second
        : system.includes("You are M. Le Stylo")
          ? direct
          : first;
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
  await seedDesk(page);
  await page.goto("/editor/");
  await expect(page.locator(".ProseMirror")).toHaveAttribute(
    "contenteditable",
    "true",
    { timeout: 60_000 },
  );
  const notNow = page.getByRole("button", { name: "Not now", exact: true });
  if (await notNow.isVisible()) await notNow.click();

  await page
    .getByRole("button", { name: "Toggle the editorial board panel" })
    .click();
  const board = page.getByRole("complementary", {
    name: "The Editorial Board",
  });
  await expect(board.getByRole("button", { name: /^Room/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(board.getByRole("heading", { name: "The Room" })).toBeVisible();

  const room = board.getByRole("region", { name: "Talk with the room" });
  const thread = room.getByRole("log", { name: "The room" });
  const line = room.getByRole("textbox", { name: "Say something to the room" });

  // What was said while the brief was written is already here.
  const earlier = thread.locator(".room-line").first();
  await expect(earlier).toContainText("Which funder do you picture reading");
  await expect(earlier).toHaveAttribute(
    "title",
    "This answer reads as vague. · On Reader, in the brief",
  );
  await expect(
    earlier.locator('[data-persona-portrait="reader"] img'),
  ).toHaveAttribute(
    "src",
    "/assets/manual/editors/reader-transparent-480.webp",
  );

  // An ask with nobody named goes to whoever the judgement picks, and that
  // editor may hand the rest to one colleague.
  await line.fill("Does the opening earn its place?");
  await line.press("Enter");
  await expect(thread.getByText(first)).toBeVisible();
  await expect(thread.getByText(second)).toBeVisible();
  await expect(line).toHaveValue("");
  await expect(thread.locator(".room-line")).toHaveCount(4);
  await expect(thread.locator(".room-line").nth(1)).toHaveText(
    "Does the opening earn its place?",
  );
  await expect(thread.locator(".room-line").nth(2)).toHaveAttribute(
    "title",
    "Best fit of the room, 80%.",
  );
  await expect(
    thread
      .locator(".room-line")
      .nth(2)
      .getByRole("img", { name: "Mlle. Sceptique, The Devil's Advocate" }),
  ).toBeVisible();
  await expect(thread.locator(".room-line").nth(3)).toHaveAttribute(
    "title",
    "Mlle. Sceptique handed this on.",
  );
  await expect(
    thread
      .locator(".room-line")
      .nth(3)
      .getByRole("img", { name: "Le Lecteur, The Target Reader" }),
  ).toBeVisible();
  expect(judged).toBe(1);
  expect(prompts).toHaveLength(2);
  expect(prompts[0].system).toContain("You are Mlle. Sceptique");
  expect(prompts[0].system).toContain("Colleagues in the room:");
  expect(prompts[0].system).toContain("Le Lecteur, The Target Reader");
  expect(prompts[0].user).toContain("MANUSCRIPT");
  expect(prompts[0].user).toContain("The orchard on Mill Road");
  expect(prompts[0].user).toContain("- Working title: Small money");
  expect(prompts[0].user).toContain("EARLIER IN THE ROOM");
  expect(prompts[0].user).toContain("Le Lecteur: **Unclear.**");
  expect(prompts[0].user).toContain(
    'THE WRITER SAID\n"""\nDoes the opening earn its place?\n"""',
  );
  expect(prompts[1].system).toContain("You are Le Lecteur");
  expect(prompts[1].system).toContain("handed the rest to you");
  expect(prompts[1].system).not.toContain("Colleagues in the room:");
  expect(prompts[1].user).toContain(`Mlle. Sceptique: ${first}`);

  // An @mention needs no judgement, and its addressing is not sent as content.
  await line.fill("@stylo is the first sentence too long?");
  await line.press("Enter");
  await expect(thread.getByText(direct)).toBeVisible();
  await expect(thread.locator(".room-line").last()).toHaveAttribute(
    "title",
    "You asked M. Le Stylo.",
  );
  expect(judged).toBe(1);
  expect(prompts).toHaveLength(3);
  expect(prompts[2].user).toContain(
    'THE WRITER SAID\n"""\nis the first sentence too long?\n"""',
  );

  // One stream: everything, the notes, or the talk. Each key says what it is
  // on hover and shows no words.
  const stream = board.getByRole("group", { name: "Show in the room" });
  await expect(stream).not.toContainText(/\S/);
  await expect(stream.getByRole("button", { name: "Talk" })).toHaveAttribute(
    "title",
    "Only what you and the editors have said to each other",
  );
  await stream.getByRole("button", { name: "Notes" }).click();
  await expect(thread).toHaveCount(0);
  await expect(line).toBeVisible();
  // Speaking while the talk is filtered out brings it back.
  await line.fill("@lecteur and the ending?");
  await line.press("Enter");
  await expect(
    stream.getByRole("button", { name: "Everything" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(thread.locator(".room-line")).toHaveCount(8);
  await stream.getByRole("button", { name: "Talk" }).click();
  await expect(board.getByText(/No notes yet/)).toBeHidden();
  await expect(thread).toBeVisible();

  // The board can take the whole page for a long argument, and give it back.
  const widen = board.getByRole("button", { name: "Widen the board" });
  await expect(widen).toHaveAttribute("title", "Give the board the whole page");
  await widen.click();
  await expect(page.locator(".editor-workspace-main")).toBeHidden();
  const wide = await board.boundingBox();
  expect(wide!.width).toBeGreaterThan(700);
  await board.getByRole("button", { name: "Narrow the board" }).click();
  await expect(page.locator(".ProseMirror")).toBeVisible();

  // The thread is kept with the folio.
  await page.reload();
  await expect(page.locator(".ProseMirror")).toHaveAttribute(
    "contenteditable",
    "true",
    { timeout: 60_000 },
  );
  await page
    .getByRole("button", { name: "Toggle the editorial board panel" })
    .click();
  await expect(thread.locator(".room-line")).toHaveCount(8);
  await expect(thread.getByText(direct)).toBeVisible();

  // Back at the brief, a question still holds what was said under it, and
  // only that: what was said at the desk stays at the desk.
  await page
    .getByRole("navigation", { name: "Folio binder" })
    .getByRole("link", { name: "Brief" })
    .click();
  await page.getByRole("button", { name: /^Audience\b/ }).click();
  const underQuestion = page.getByLabel("The room on this question");
  await expect(
    underQuestion.getByText("Which funder do you picture reading this?"),
  ).toBeVisible();
  await expect(underQuestion.locator(".room-line")).toHaveCount(1);
});
