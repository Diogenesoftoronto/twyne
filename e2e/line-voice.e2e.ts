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
 * A stand-in for System One, read the way the test needs: an entry with
 * "mostly" in it is thin, a line ending in a question mark is an ask, and
 * the target reader is the best fit to respond.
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

/** A quarter of a second of silence: enough for a player to play and end. */
function silentWav(): Buffer {
  const rate = 8_000;
  const samples = rate / 4;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  return wav;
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

/**
 * A microphone the test holds: steady hiss when it "talks", silence
 * otherwise. Every stream handed out is kept, so the test can check the
 * microphone was given back.
 */
async function fakeMicrophone(page: Page) {
  await page.addInitScript(() => {
    const streams: MediaStream[] = [];
    let voice: GainNode | null = null;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        if (!voice) {
          const context = new AudioContext();
          await context.resume();
          const buffer = context.createBuffer(
            1,
            context.sampleRate,
            context.sampleRate,
          );
          const data = buffer.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
          const hiss = context.createBufferSource();
          hiss.buffer = buffer;
          hiss.loop = true;
          voice = context.createGain();
          voice.gain.value = 0;
          hiss.connect(voice);
          hiss.start();
        }
        // One voice, whichever stream is open to hear it.
        const out = voice.context.createMediaStreamDestination();
        voice.connect(out);
        streams.push(out.stream);
        return out.stream;
      },
    });
    // What was actually played, in order. A passage read a second time
    // comes from the clip cache and asks the provider for nothing.
    const played: string[] = [];
    let sounding = "";
    window.addEventListener("twyne:speech", (event) => {
      const { status, id } = (
        event as CustomEvent<{ status: string; id: string | null }>
      ).detail;
      const now = status === "playing" && id ? id : "";
      if (now && now !== sounding) played.push(now);
      sounding = now;
    });
    Object.assign(window, {
      fixturePlayed: () => played,
      // Talk until the page shows it is hearing a voice, then a little more.
      // A meter can take a moment to come up after a microphone opens, and a
      // fixed burst would sometimes be over before it had.
      fixtureTalk: async () => {
        const gain = voice;
        if (!gain) return;
        gain.gain.value = 0.7;
        const began = performance.now();
        while (
          performance.now() - began < 1_200 &&
          document.querySelector(".line-voice")?.getAttribute("data-phase") !==
            "hearing"
        )
          await new Promise((resolve) => setTimeout(resolve, 20));
        await new Promise((resolve) => setTimeout(resolve, 300));
        gain.gain.value = 0;
      },
      fixtureMicrophones: () => ({
        opened: streams.length,
        live: streams.filter((stream) =>
          stream.getTracks().some((track) => track.readyState === "live"),
        ).length,
      }),
    });
  });
}

test("a brief can be dictated or answered hands-free, on the same line and through the same room", async ({
  page,
}) => {
  const press = "**Unclear.** Which funder do you picture reading this?";
  const reply = "One aim carries the piece; the second rides along.";
  const roomPrompts: Array<{ system: string; user: string }> = [];
  /** What the transcriber will say it heard, one recording at a time. */
  const transcripts: string[] = [];
  let recordings = 0;
  const spokenAloud: Array<{ input: string; voice: string }> = [];

  await page.route("**/__judgement-fixture/v1/systemone", async (route) => {
    await route.fulfill({ json: judge(route.request().postDataJSON()) });
  });
  await page.route("**/__room-fixture/audio/transcriptions", async (route) => {
    expect(route.request().headers()["content-type"]).toContain(
      "multipart/form-data",
    );
    recordings++;
    await route.fulfill({ json: { text: transcripts.shift() ?? "" } });
  });
  await page.route("**/__room-fixture/audio/speech", async (route) => {
    const body = route.request().postDataJSON() as {
      input: string;
      voice: string;
    };
    spokenAloud.push({ input: body.input, voice: body.voice });
    await route.fulfill({ contentType: "audio/wav", body: silentWav() });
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
    const inRoom = system.includes("## The brief room");
    if (inRoom) roomPrompts.push({ system, user: text("user") });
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

  await fakeMicrophone(page);
  await seedRoom(page);
  await page.goto("/dossier/create/");

  const voice = page.locator(".line-voice");
  const progress = page.getByRole("progressbar");
  const thread = page.getByLabel("The room on this question");
  const microphones = () =>
    page.evaluate(() =>
      (
        window as typeof window & {
          fixtureMicrophones: () => { opened: number; live: number };
        }
      ).fixtureMicrophones(),
    );
  const played = () =>
    page.evaluate(() =>
      (
        window as typeof window & { fixturePlayed: () => string[] }
      ).fixturePlayed(),
    );
  /** Say something into the fixture microphone and wait until it is heard. */
  const say = async (words: string) => {
    const before = recordings;
    transcripts.push(words);
    await expect(voice).toHaveAttribute("data-phase", "listening");
    await page.evaluate(() =>
      (
        window as typeof window & { fixtureTalk: () => Promise<void> }
      ).fixtureTalk(),
    );
    await expect.poll(() => recordings, { timeout: 20_000 }).toBe(before + 1);
  };

  // Two familiar keys beside the paperclip; what they do is on hover.
  const dictate = voice.getByRole("button", { name: "Dictate" });
  const handsFree = voice.getByRole("button", { name: "Hands-free" });
  await expect(dictate).toHaveAttribute(
    "title",
    "Dictate this answer. The words land on the line for you to read.",
  );
  await expect(handsFree).toHaveAttribute("title", /answer out loud/);
  await expect(voice).not.toContainText(/\S/);
  // The live call keeps its own key, and no longer shares the microphone's icon.
  await expect(
    page.locator(".brief-folder-tools").getByRole("button", {
      name: "Talk live",
    }),
  ).toHaveAttribute("title", "Talk the whole brief through in a live call");

  // Dictation lands on the line and waits there; nothing is committed.
  const title = page.locator('[data-dossier-step="0"]');
  transcripts.push("Small money");
  await dictate.click();
  const stop = voice.getByRole("button", { name: "Stop dictating" });
  await expect(stop).toHaveAttribute("aria-pressed", "true");
  await expect(voice.getByRole("status")).toContainText("Listening");
  await stop.click();
  await expect(title).toHaveValue("Small money");
  await expect(title).toBeFocused();
  await expect(progress).toHaveAttribute("aria-valuenow", "1");
  await expect(voice).toHaveAttribute("data-mode", "off");
  expect(await microphones()).toEqual({ opened: 1, live: 0 });
  expect(spokenAloud).toHaveLength(0);

  // Hands-free reads the question aloud, then listens.
  await handsFree.click();
  await expect(
    voice.getByRole("button", { name: "Stop hands-free" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(() => spokenAloud.map((said) => said.input))
    .toEqual(["What are we calling it, for now?"]);

  // An instruction is not an answer: "next" files the line and moves on.
  await say("Next.");
  await expect(progress).toHaveAttribute("aria-valuenow", "2");
  await expect.poll(() => spokenAloud).toHaveLength(2);
  expect(roomPrompts).toHaveLength(0);

  // A question can be called by name.
  await say("Go to the reader.");
  await expect(progress).toHaveAttribute("aria-valuenow", "3");
  const reader = page.locator('[data-dossier-step="2"]');
  await expect.poll(() => spokenAloud).toHaveLength(3);
  expect(spokenAloud[2].input).toBe(
    await page.locator("#atr-question").innerText(),
  );

  // A thin spoken answer lands on the line and draws an editor, who presses
  // aloud in their own voice.
  await say("Funders, mostly.");
  await expect(reader).toHaveValue("Funders, mostly.");
  await expect(
    thread.getByText("Which funder do you picture reading this?"),
  ).toBeVisible();
  await expect
    .poll(() => spokenAloud.at(-1))
    .toEqual({
      input: "Unclear. Which funder do you picture reading this?",
      voice: "alloy",
    });
  await expect(progress).toHaveAttribute("aria-valuenow", "3");
  expect(roomPrompts).toHaveLength(1);
  expect(roomPrompts[0].system).toContain("You are Le Lecteur");
  expect(roomPrompts[0].user).toContain("Funders, mostly.");

  // "Scratch that" takes the spoken words back off the line.
  await say("Scratch that.");
  await expect(reader).toHaveValue("");

  // A strong answer is filed in silence and the next question is read.
  const heardBefore = spokenAloud.length;
  await say("Program officers at arts funders under two million a year");
  await expect(progress).toHaveAttribute("aria-valuenow", "4");
  await expect.poll(() => spokenAloud).toHaveLength(heardBefore + 1);
  expect(roomPrompts).toHaveLength(1);
  // Turning the page by hand does not end hands-free: it reads whatever
  // question is up now.
  await expect(voice).toHaveAttribute("data-phase", "listening");
  await page.getByRole("button", { name: /^Audience\b/ }).click();
  await expect(reader).toHaveValue(
    "Program officers at arts funders under two million a year",
  );
  await expect
    .poll(async () => (await played()).slice(-2))
    .toEqual(["line-voice-question-3", "line-voice-question-2"]);
  await expect(voice).toHaveAttribute("data-phase", "listening");
  await page.getByRole("button", { name: /^Goal\b/ }).click();
  await expect(progress).toHaveAttribute("aria-valuenow", "4");
  await expect
    .poll(async () => (await played()).slice(-2))
    .toEqual(["line-voice-question-2", "line-voice-question-3"]);
  // Read from the clip already made: the provider was not asked again.
  expect(spokenAloud).toHaveLength(heardBefore + 1);

  // An editor called by name answers, aloud, and the line is left alone.
  const intent = page.locator('[data-dossier-step="3"]');
  await say("Scholar, can it do two things at once?");
  await expect(thread.getByText(reply)).toBeVisible();
  await expect(
    thread.getByText("Scholar, can it do two things at once?"),
  ).toBeVisible();
  await expect(
    thread.getByRole("img", { name: "Professeur Athenæum, The Scholar" }),
  ).toBeVisible();
  await expect(thread.locator(".room-line").last()).toHaveAttribute(
    "title",
    "You asked Professeur Athenæum.",
  );
  await expect(intent).toHaveValue("");
  await expect
    .poll(() => spokenAloud.at(-1))
    .toEqual({ input: reply, voice: "echo" });
  expect(roomPrompts).toHaveLength(2);
  expect(roomPrompts[1].system).toContain("You are Professeur Athenæum");
  expect(roomPrompts[1].system).toContain("put something to the room");
  expect(roomPrompts[1].user).toContain("can it do two things at once?");
  expect(roomPrompts[1].user).not.toContain("Scholar,");

  // "Stop" gives the microphone back.
  await say("Stop.");
  await expect(voice).toHaveAttribute("data-mode", "off");
  await expect(voice.getByRole("status")).toHaveCount(0);
  expect((await microphones()).live).toBe(0);

  // So does putting a hand back on the keys.
  await voice.getByRole("button", { name: "Hands-free" }).click();
  await expect(voice).toHaveAttribute("data-phase", "listening");
  expect((await microphones()).live).toBe(1);
  await intent.press("T");
  await expect(voice).toHaveAttribute("data-mode", "off");
  expect((await microphones()).live).toBe(0);
  await expect(intent).toHaveValue("T");
});
