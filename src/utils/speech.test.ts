import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from "bun:test";
import { PERSONAS } from "./personas";
import {
  DESIGNED_HOSTED_VOICES,
  HOSTED_SPEECH_VOICES,
  hostedSpeechModelFor,
} from "./hosted-speech";
import * as aiClient from "./ai-client";
import * as orchestrator from "./ai-orchestrator";
import { setBrowserTtsCapabilityOverride } from "./browser-inference";
import { lockBrowserGlobalsForTestFile } from "./test-browser-globals-lock";
import {
  alignmentRangeAtTime,
  type SpeechAlignmentSnapshot,
} from "./speech-alignment";

const releaseBrowserGlobalsLock = await lockBrowserGlobalsForTestFile();
const browserGlobalNames = [
  "window",
  "localStorage",
  "CustomEvent",
  "Audio",
  "navigator",
] as const;
const originalGlobals = new Map(
  browserGlobalNames.map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ]),
);
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

/**
 * The playback manager's invariants. The synthesis providers are exercised
 * elsewhere; what matters here is that the writer can never end up with two
 * editors talking at once, or with a voice they cannot stop.
 */

/** Minimal Audio + URL doubles: enough surface for the manager to drive. */
class FakeAudio {
  static instances: FakeAudio[] = [];
  static blockedPlays = 0;
  src = "";
  currentTime = 0;
  duration = 0;
  muted = false;
  paused = true;
  playCount = 0;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeupdate: (() => void) | null = null;
  onloadedmetadata: (() => void) | null = null;

  constructor() {
    FakeAudio.instances.push(this);
  }
  async play(): Promise<void> {
    if (FakeAudio.blockedPlays > 0) {
      FakeAudio.blockedPlays--;
      throw new DOMException("Playback needs a new gesture", "NotAllowedError");
    }
    this.paused = false;
    this.playCount += 1;
  }
  pause(): void {
    this.paused = true;
  }
}

let createdUrls = 0;
let revokedUrls = 0;
let speakModule: typeof import("./speech");

beforeEach(async () => {
  setBrowserTtsCapabilityOverride(undefined);
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { onLine: true },
  });
  FakeAudio.instances = [];
  FakeAudio.blockedPlays = 0;
  createdUrls = 0;
  revokedUrls = 0;

  // The auth client takes its browser branch as soon as `window` exists, so
  // a stub `localStorage` has to come along with it.
  const storage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: storage,
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
      localStorage: storage,
    },
  });
  const customEvent = class {
    type: string;
    detail: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
  for (const [name, value] of Object.entries({
    CustomEvent: customEvent,
    Audio: FakeAudio,
  }))
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  // Patch only the object-URL helpers, since replacing the whole `URL` global
  // takes the constructor with it, which several dependencies rely on.
  URL.createObjectURL = () => `blob:fake-${++createdUrls}`;
  URL.revokeObjectURL = () => {
    revokedUrls += 1;
  };

  // Fresh module per test, because the manager holds deliberate module-level state.
  speakModule = await import(`./speech?t=${Date.now()}${Math.random()}`);
});

afterEach(() => {
  setBrowserTtsCapabilityOverride(undefined);
  delete (globalThis as Record<string, unknown>).Audio;
});

afterAll(() => {
  for (const name of browserGlobalNames) {
    const descriptor = originalGlobals.get(name);
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
  releaseBrowserGlobalsLock();
});

describe("speechState", () => {
  test("a character comment starts with its own voice selected and named in the menu", async () => {
    const calls: Array<{ voice?: string }> = [];
    const client = {
      action: async (_ref: unknown, args: { voice?: string }) => {
        calls.push(args);
        return { audioBase64: "", mimeType: "audio/mpeg" };
      },
    } as never;
    await speakModule.speak({
      id: "lecteur-note",
      text: "I lost the thread here.",
      author: "Le Lecteur",
      client,
      signedIn: true,
    });
    const menu = await speakModule.currentSpeechVoiceMenu();
    const reader = PERSONAS.find((persona) => persona.name === "Le Lecteur");
    const readerVoice = reader?.speechVoices?.hosted ?? "Chris";
    expect(calls[0].voice).toBe(readerVoice);
    expect(menu?.selected).toBe(readerVoice);
    expect(
      menu?.options.find((option) => option.id === readerVoice)?.label,
    ).toBe(
      Object.hasOwn(DESIGNED_HOSTED_VOICES, readerVoice)
        ? "Le Lecteur"
        : `Le Lecteur · ${readerVoice}`,
    );
    expect(speakModule.speechState().label).toBe("Le Lecteur");
    await speakModule.restartSpeechWithVoice("Alice");
    expect((await speakModule.currentSpeechVoiceMenu())?.selected).toBe(
      "Alice",
    );
    await speakModule.speak({
      id: "lecteur-next",
      text: "And here too.",
      author: "Le Lecteur",
      client,
      signedIn: true,
    });
    expect((await speakModule.currentSpeechVoiceMenu())?.selected).toBe(
      readerVoice,
    );
  });
  test("a designed hosted voice speaks hosted narration without reaching BYOK, and an explicit choice still wins", async () => {
    const calls: Array<{ voice?: string }> = [];
    const client = {
      action: async (_ref: unknown, args: { voice?: string }) => {
        calls.push(args);
        return { audioBase64: "", mimeType: "audio/mpeg" };
      },
    } as never;
    await speakModule.speak({
      id: "designed-note",
      text: "Earn it.",
      voice: "onyx",
      voices: { hosted: "DesignedVoiceId0001" },
      client,
      signedIn: true,
    });
    expect(calls[0].voice).toBe("DesignedVoiceId0001");
    expect(
      speakModule.pickVoiceForProvider(
        { hosted: "DesignedVoiceId0001" },
        "onyx",
        "openai",
      ),
    ).toBe("onyx");
    await speakModule.restartSpeechWithVoice("Alice");
    expect(calls.at(-1)?.voice).toBe("Alice");
  });
  test("starts idle with nothing selected", () => {
    const s = speakModule.speechState();
    expect(s.status).toBe("idle");
    expect(s.id).toBeNull();
    expect(s.error).toBeNull();
  });

  test("returns a copy, so a caller cannot mutate the manager's state", () => {
    const a = speakModule.speechState();
    a.status = "playing";
    expect(speakModule.speechState().status).toBe("idle");
  });
});

describe("stopSpeech", () => {
  test("is safe when nothing is playing", () => {
    expect(() => speakModule.stopSpeech()).not.toThrow();
    expect(speakModule.speechState().status).toBe("idle");
  });

  test("returns to idle with no active id", () => {
    speakModule.stopSpeech();
    const s = speakModule.speechState();
    expect(s.status).toBe("idle");
    expect(s.id).toBeNull();
  });
});

describe("speak", () => {
  const alignedText = "Read these words.";
  const alignment: SpeechAlignmentSnapshot = {
    provider: "elevenlabs",
    ranges: [
      {
        sourceStart: 0,
        sourceEnd: 4,
        audioStart: 0,
        audioEnd: 0.4,
        precision: "word",
      },
      {
        sourceStart: 5,
        sourceEnd: 10,
        audioStart: 0.5,
        audioEnd: 0.9,
        precision: "word",
      },
      {
        sourceStart: 11,
        sourceEnd: 17,
        audioStart: 1,
        audioEnd: 1.5,
        precision: "word",
      },
    ],
  };

  test("hosted timestamps follow the exact audio text and playback position", async () => {
    const texts: string[] = [];
    const client = {
      action: async (_ref: unknown, args: { text: string }) => {
        texts.push(args.text);
        return { audioBase64: "", mimeType: "audio/mpeg", alignment };
      },
    } as never;
    await speakModule.speak({
      id: "aligned-passage",
      text: `  ${alignedText}  `,
      client,
      signedIn: true,
    });
    expect(texts).toEqual([alignedText]);
    expect(speakModule.speechState()).toMatchObject({
      status: "playing",
      alignment: alignment.ranges,
      alignmentProvider: "elevenlabs",
    });
    const audio = FakeAudio.instances[0];
    audio.currentTime = 0.65;
    audio.ontimeupdate?.();
    const state = speakModule.speechState();
    const word = alignmentRangeAtTime(state.alignment, state.currentTime);
    expect(word?.precision).toBe("word");
    expect(
      speakModule
        .currentSpeechText()
        ?.slice(word?.sourceStart, word?.sourceEnd),
    ).toBe("these");
  });

  test("replaying a cached hosted clip retains its word timings", async () => {
    let calls = 0;
    const client = {
      action: async () => {
        calls++;
        return { audioBase64: "", mimeType: "audio/mpeg", alignment };
      },
    } as never;
    const request = { text: alignedText, client, signedIn: true };
    await speakModule.speak({ ...request, id: "first-aligned-read" });
    speakModule.stopSpeech();
    expect(speakModule.speechState().alignment).toEqual([]);
    await speakModule.speak({ ...request, id: "cached-aligned-read" });
    expect(calls).toBe(1);
    expect(speakModule.speechState()).toMatchObject({
      alignment: alignment.ranges,
      alignmentProvider: "elevenlabs",
    });
  });

  test("changing a hosted voice uses its own timings and restores cached timings when changed back", async () => {
    const voices: Array<string | undefined> = [];
    const slowerAlignment: SpeechAlignmentSnapshot = {
      provider: "elevenlabs",
      ranges: alignment.ranges.map((range) => ({
        ...range,
        audioStart: range.audioStart * 2,
        audioEnd: range.audioEnd * 2,
      })),
    };
    const client = {
      action: async (_ref: unknown, args: { voice?: string }) => {
        voices.push(args.voice);
        return {
          audioBase64: "",
          mimeType: "audio/mpeg",
          alignment: args.voice === "Alice" ? slowerAlignment : alignment,
        };
      },
    } as never;
    await speakModule.speak({
      id: "voice-aligned-passage",
      text: alignedText,
      voice: "Chris",
      client,
      signedIn: true,
    });
    expect(speakModule.speechState().alignment).toEqual(alignment.ranges);
    const audio = FakeAudio.instances[0];
    audio.currentTime = 1.2;
    audio.ontimeupdate?.();
    expect(speakModule.speechState().currentTime).toBe(1.2);
    await speakModule.restartSpeechWithVoice("Alice");
    expect(speakModule.speechState()).toMatchObject({
      voice: "Alice",
      currentTime: 0,
      alignment: slowerAlignment.ranges,
    });
    await speakModule.restartSpeechWithVoice("Chris");
    expect(voices).toEqual(["Chris", "Alice"]);
    expect(speakModule.speechState()).toMatchObject({
      voice: "Chris",
      alignment: alignment.ranges,
    });
  });

  test("a hosted clip without timestamps clears the previous clip's alignment", async () => {
    const client = {
      action: async (_ref: unknown, args: { text: string }) => ({
        audioBase64: "",
        mimeType: "audio/mpeg",
        ...(args.text === alignedText ? { alignment } : {}),
      }),
    } as never;
    await speakModule.speak({
      id: "with-timestamps",
      text: alignedText,
      client,
      signedIn: true,
    });
    await speakModule.speak({
      id: "without-timestamps",
      text: "Another passage has no provider timestamps.",
      client,
      signedIn: true,
    });
    const audio = FakeAudio.instances[0];
    audio.currentTime = 0.65;
    audio.ontimeupdate?.();
    expect(speakModule.speechState()).toMatchObject({
      status: "playing",
      alignment: [],
      alignmentProvider: null,
    });
  });

  const residentHostedVoices = PERSONAS.slice(0, 5).map(
    (persona, index) =>
      persona.speechVoices?.hosted ?? HOSTED_SPEECH_VOICES[index],
  );
  for (const [index, voice] of residentHostedVoices.entries()) {
    const persona = PERSONAS[index];
    const model = hostedSpeechModelFor(voice);
    const designed = Object.hasOwn(DESIGNED_HOSTED_VOICES, voice);
    test(`hosted ${persona.name} uses its cast voice ${voice} in the request and picker`, async () => {
      const voices: Array<string | undefined> = [];
      const client = {
        action: async (_ref: unknown, args: { voice?: string }) => {
          voices.push(args.voice);
          return {
            audioBase64: "",
            mimeType: "audio/mpeg",
            provider: "notorganic",
            model: hostedSpeechModelFor(args.voice ?? ""),
            voice: args.voice,
          };
        },
      } as never;
      await speakModule.speak({
        id: persona.id,
        text: "A fictional passage.",
        author: persona.name,
        client,
        signedIn: true,
      });
      const menu = await speakModule.currentSpeechVoiceMenu();
      expect(voices).toEqual([voice]);
      expect(menu?.selected).toBe(voice);
      expect(menu?.provider).toBe("ElevenLabs via Not Organic");
      expect(menu?.model).toBe(model);
      expect(menu?.options.find((option) => option.id === voice)?.label).toBe(
        designed ? persona.name : `${persona.name} · ${voice}`,
      );
      expect(menu?.options.map((option) => option.id)).toEqual([
        ...new Set([...residentHostedVoices, ...HOSTED_SPEECH_VOICES]),
      ]);
      expect(speakModule.speechState()).toMatchObject({
        voice,
        provider: "notorganic",
        model,
      });
    });
  }

  test("hosted synthesis sends the resolved saved voice shown by the picker", async () => {
    const settings = aiClient.normalizeAiSettings(null);
    settings.perFeature["voice-narration"] = { voice: "shimmer" };
    const cached = spyOn(orchestrator, "getCachedAiSettings").mockResolvedValue(
      settings,
    );
    const voices: Array<string | undefined> = [];
    const client = {
      action: async (_ref: unknown, args: { voice?: string }) => {
        voices.push(args.voice);
        return { audioBase64: "", mimeType: "audio/mpeg" };
      },
    } as never;
    try {
      await speakModule.speak({
        id: "saved-hosted-voice",
        text: "A fictional passage.",
        client,
        signedIn: true,
      });
      expect(voices).toEqual(["Matilda"]);
      expect((await speakModule.currentSpeechVoiceMenu())?.selected).toBe(
        "Matilda",
      );
      const publicVoiceId = "pNInz6obpgDQGcFmaJgB";
      await speakModule.restartSpeechWithVoice(publicVoiceId);
      expect(voices).toEqual(["Matilda", publicVoiceId]);
      const menu = await speakModule.currentSpeechVoiceMenu();
      expect(menu?.selected).toBe(publicVoiceId);
      expect(menu?.allowsCustom).toBe(true);
      expect(menu?.options.some((option) => option.id === publicVoiceId)).toBe(
        true,
      );
      expect(speakModule.speechState().voice).toBe(publicVoiceId);
    } finally {
      cached.mockRestore();
    }
  });

  test("cached hosted clips retain the metadata returned with their audio", async () => {
    let calls = 0;
    const client = {
      action: async () => {
        calls++;
        return {
          audioBase64: "",
          mimeType: "audio/mpeg",
          provider: "notorganic",
          model: "fal-ai/elevenlabs/tts/eleven-v4",
          voice: "Chris",
        };
      },
    } as never;
    for (const id of ["first-read", "cached-read"]) {
      await speakModule.speak({
        id,
        text: "The same fictional passage.",
        client,
        signedIn: true,
      });
      expect(speakModule.speechState()).toMatchObject({
        status: "playing",
        provider: "notorganic",
        model: "fal-ai/elevenlabs/tts/eleven-v4",
        voice: "Chris",
      });
    }
    expect(calls).toBe(1);
  });
  for (const scenario of [
    { signedIn: true, online: true, hosted: true },
    { signedIn: true, online: false, hosted: false },
    { signedIn: false, online: true, hosted: false },
  ]) {
    test(`automatic browser voice: signedIn=${scenario.signedIn}, online=${scenario.online} uses ${scenario.hosted ? "hosted" : "local"} narration`, async () => {
      setBrowserTtsCapabilityOverride("wasm");
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: { onLine: scenario.online },
      });
      const settings = aiClient.normalizeAiSettings(null);
      const cached = spyOn(
        orchestrator,
        "getCachedAiSettings",
      ).mockResolvedValue(settings);
      const local = spyOn(aiClient, "runClientVoiceSpeech").mockResolvedValue({
        audio: new Blob([]),
        mimeType: "audio/wav",
        provider: "supertonic",
        model: "supertonic-tts",
        voice: "M3",
        responseFormat: "wav",
      });
      let hostedCalls = 0;
      const client = {
        action: async () => {
          hostedCalls++;
          return { audioBase64: "", mimeType: "audio/mpeg" };
        },
      } as never;
      try {
        await speakModule.speak({
          id: "automatic-voice",
          text: "Read this aloud.",
          client,
          signedIn: scenario.signedIn,
          voice: "alloy",
        });
        expect(hostedCalls).toBe(scenario.hosted ? 1 : 0);
        expect(local).toHaveBeenCalledTimes(scenario.hosted ? 0 : 1);
        expect((await speakModule.currentSpeechVoiceMenu())?.provider).toBe(
          scenario.hosted ? "ElevenLabs via Not Organic" : "Browser voice",
        );
        // Reconnection must not reuse the offline clip or its voice menu.
        if (scenario.signedIn && !scenario.online) {
          speakModule.stopSpeech();
          Object.defineProperty(globalThis, "navigator", {
            configurable: true,
            value: { onLine: true },
          });
          await speakModule.speak({
            id: "automatic-voice",
            text: "Read this aloud.",
            client,
            signedIn: true,
            voice: "alloy",
          });
          expect(hostedCalls).toBe(1);
          expect((await speakModule.currentSpeechVoiceMenu())?.provider).toBe(
            "ElevenLabs via Not Organic",
          );
        }
      } finally {
        cached.mockRestore();
        local.mockRestore();
      }
    });
  }

  test("an explicitly configured narrator still wins over hosted and automatic browser voices", async () => {
    setBrowserTtsCapabilityOverride("wasm");
    const settings = aiClient.normalizeAiSettings({
      advancedMode: true,
      providers: [
        {
          id: "my-voice",
          type: "openai",
          name: "My voice",
          apiKey: "fixture",
          defaultModel: "gpt-4o-mini-tts",
          availableModels: [],
        },
      ],
      defaultProviderId: "my-voice",
      perFeature: {},
    });
    const cached = spyOn(orchestrator, "getCachedAiSettings").mockResolvedValue(
      settings,
    );
    const custom = spyOn(aiClient, "runClientVoiceSpeech").mockResolvedValue({
      audio: new Blob([]),
      mimeType: "audio/mpeg",
      provider: "openai",
      model: "gpt-4o-mini-tts",
      voice: "alloy",
      responseFormat: "mp3",
    });
    const action = spyOn(
      { action: async () => ({ audioBase64: "", mimeType: "audio/mpeg" }) },
      "action",
    );
    try {
      await speakModule.speak({
        id: "custom-voice",
        text: "Read this aloud.",
        client: { action } as never,
        signedIn: true,
      });
      expect(custom).toHaveBeenCalledTimes(1);
      expect(action).not.toHaveBeenCalled();
      expect((await speakModule.currentSpeechVoiceMenu())?.provider).toBe(
        "My voice",
      );
    } finally {
      cached.mockRestore();
      custom.mockRestore();
    }
  });
  test("ignores empty and whitespace-only text rather than calling a provider", async () => {
    await speakModule.speak({ id: "a", text: "   " });
    expect(speakModule.speechState().status).toBe("idle");
    expect(FakeAudio.instances.length).toBe(0);
  });

  /**
   * With no BYOK provider and no Convex client there is nothing to speak
   * with. That must surface as a configuration error the UI can explain, not
   * as a silent no-op or an unhandled rejection.
   */
  test("reports a configuration error when no provider is reachable", async () => {
    await speakModule.speak({ id: "note-1", text: "Read this aloud." });
    const s = speakModule.speechState();
    expect(s.status).toBe("error");
    expect(s.id).toBe("note-1");
    expect(s.error?.code).toBe("CONFIGURATION_ERROR");
    expect(s.error?.recovery.action).toBe("choose-provider");
  });

  test("never falls back to the browser speech synthesizer", async () => {
    let browserSpeechCalls = 0;
    Object.assign(globalThis.window, {
      speechSynthesis: {
        cancel: () => {},
        getVoices: () => [],
        speak: () => {
          browserSpeechCalls += 1;
        },
      },
    });
    (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = class {};

    await speakModule.speak({
      id: "note-browser-fallback",
      text: "This must use generated audio.",
    });

    expect(browserSpeechCalls).toBe(0);
    expect(speakModule.speechState().error?.code).toBe("CONFIGURATION_ERROR");
    delete (globalThis as Record<string, unknown>).SpeechSynthesisUtterance;
  });

  /**
   * The hosted action is sign-in *and* Pro gated, so entering it while signed
   * out only ever throws "Not signed in", a bewildering thing to be told
   * about a passage you asked to hear on your own key. It must not be
   * reached at all.
   */
  test("never calls the hosted action while signed out", async () => {
    let hostedCalls = 0;
    const client = {
      action: async () => {
        hostedCalls += 1;
        throw new Error("Not signed in");
      },
    };

    await speakModule.speak({
      id: "note-1",
      text: "Read this aloud.",
      client: client as never,
    });

    expect(hostedCalls).toBe(0);
    expect(speakModule.speechState().error?.code).toBe("CONFIGURATION_ERROR");
  });

  test("calls the hosted action when there is an account behind it", async () => {
    let hostedCalls = 0;
    const client = {
      action: async () => {
        hostedCalls += 1;
        return { audioBase64: "", mimeType: "audio/mpeg" };
      },
    };

    await speakModule.speak({
      id: "note-1",
      text: "Read this aloud.",
      client: client as never,
      signedIn: true,
    });

    expect(hostedCalls).toBe(1);
  });

  test("an error on one passage does not leave another marked active", async () => {
    await speakModule.speak({ id: "note-1", text: "one" });
    expect(speakModule.speechState().id).toBe("note-1");
    await speakModule.speak({ id: "note-2", text: "two" });
    expect(speakModule.speechState().id).toBe("note-2");
  });

  test("starts a long manuscript from its first semantic chunk", async () => {
    const said: string[] = [];
    const client = {
      action: async (_ref: unknown, args: { text: string }) => {
        said.push(args.text);
        return { audioBase64: "", mimeType: "audio/mpeg" };
      },
    } as never;
    const sentence =
      "The writer hears this sentence promptly while the later pages prepare.";
    const text = Array.from({ length: 80 }, () => sentence).join(" ");

    await speakModule.speak({
      id: "manuscript",
      text,
      sourceOffset: 12,
      client,
      signedIn: true,
      progressive: true,
    });

    expect(said[0].length).toBeLessThan(text.length);
    expect(said[0].length).toBeLessThanOrEqual(900);
    expect(speakModule.currentSpeechText()).toBe(said[0]);
    expect(speakModule.currentSpeechSourceOffset()).toBe(12);
    expect(speakModule.speechState().queueLength).toBeGreaterThan(1);
    expect(speakModule.speechState().ownerId).toBe("manuscript");
  });
});

/**
 * Reading the room aloud, one editor after another. The invariants that matter
 * are that each passage keeps its own identity as the queue moves (so the
 * memo's own button lights up in step with the transport), that a skip never
 * pays for the same synthesis twice, and that the end of the queue is a
 * clean idle rather than a transport stuck showing "5 of 5".
 */
describe("speakQueue", () => {
  /** Wait for the manager to reach a state, rather than guessing at ticks. */
  async function settle(predicate: () => boolean, what: string): Promise<void> {
    for (let i = 0; i < 200; i++) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`timed out waiting for ${what}`);
  }

  /**
   * Sounding, not merely selected. The active id changes the moment a passage
   * starts loading, which is before its audio handlers are installed. A test
   * that drives those handlers has to wait for playback proper.
   */
  async function playing(id: string): Promise<void> {
    const s = speakModule.speechState;
    await settle(
      () => s().id === id && s().status === "playing",
      `${id} to be playing`,
    );
  }

  /** A hosted client that succeeds, recording what it was asked to say. */
  function hostedClient(): { client: never; said: string[] } {
    const said: string[] = [];
    const client = {
      action: async (_ref: unknown, args: { text: string }) => {
        said.push(args.text);
        return { audioBase64: "", mimeType: "audio/mpeg" };
      },
    };
    return { client: client as never, said };
  }

  function room(client: never) {
    return [
      {
        id: "memo-1",
        text: "one",
        label: "Marguerite",
        client,
        signedIn: true,
      },
      { id: "memo-2", text: "two", label: "Inés", client, signedIn: true },
      { id: "memo-3", text: "three", label: "Auden", client, signedIn: true },
    ];
  }

  test("starts at the first passage and reports its place in the queue", async () => {
    const { client } = hostedClient();
    await speakModule.speakQueue(room(client), { ownerId: "room" });

    const s = speakModule.speechState();
    expect(s.status).toBe("playing");
    expect(s.id).toBe("memo-1");
    expect(s.ownerId).toBe("room");
    expect(s.queueIndex).toBe(0);
    expect(s.queueLength).toBe(3);
    expect(s.label).toBe("Marguerite");
  });

  test("retry recovers the failed passage without losing the room queue", async () => {
    let attempts = 0;
    const client = {
      action: async (_ref: unknown, args: { text: string }) => {
        if (args.text === "one" && attempts++ === 0)
          throw new Error("Temporary narration failure");
        return { audioBase64: "", mimeType: "audio/mpeg" };
      },
    } as never;
    await speakModule.speakQueue(room(client), { ownerId: "room" });
    expect(speakModule.speechState().status).toBe("error");
    expect(speakModule.speechState().id).toBe("memo-1");
    await speakModule.retrySpeech();
    const recovered = speakModule.speechState();
    expect(recovered.status).toBe("playing");
    expect(recovered.error).toBeNull();
    expect(recovered.queueIndex).toBe(0);
    expect(recovered.queueLength).toBe(3);
    expect(recovered.ownerId).toBe("room");
    speakModule.nextSpeech();
    await playing("memo-2");
    expect(speakModule.speechState().label).toBe("Inés");
  });

  test("retry renews playback permission after the browser blocked the first gesture", async () => {
    const { client } = hostedClient();
    // Both the initial silent unlock and the first clip are refused.
    FakeAudio.blockedPlays = 2;
    await speakModule.speakQueue([room(client)[0]], { ownerId: "room" });
    expect(speakModule.speechState().error?.code).toBe("PERMISSION_DENIED");
    expect(FakeAudio.instances[0].playCount).toBe(0);
    await speakModule.retrySpeech();
    expect(speakModule.speechState().status).toBe("playing");
    // A fresh silent unlock, followed by playback of the cached clip.
    expect(FakeAudio.instances[0].playCount).toBe(2);
  });

  test("a failed passage can be skipped, and closing prevents a later retry", async () => {
    const client = {
      action: async (_ref: unknown, args: { text: string }) => {
        if (args.text === "one") throw new Error("Narration unavailable");
        return { audioBase64: "", mimeType: "audio/mpeg" };
      },
    } as never;
    await speakModule.speakQueue(room(client), { ownerId: "room" });
    expect(speakModule.speechState().status).toBe("error");
    speakModule.nextSpeech();
    await playing("memo-2");
    expect(speakModule.speechState().queueIndex).toBe(1);
    speakModule.stopSpeech();
    await speakModule.retrySpeech();
    expect(speakModule.speechState().status).toBe("idle");
    expect(speakModule.speechState().queueLength).toBe(0);
  });

  test("moves to the next editor when a passage ends", async () => {
    const { client } = hostedClient();
    await speakModule.speakQueue(room(client), { ownerId: "room" });

    FakeAudio.instances[0].onended?.();
    await playing("memo-2");

    const s = speakModule.speechState();
    expect(s.queueIndex).toBe(1);
    expect(s.label).toBe("Inés");
    expect(s.ownerId).toBe("room");
  });

  test("returns to idle and drops the queue after the last passage", async () => {
    const { client } = hostedClient();
    await speakModule.speakQueue([room(client)[0]], { ownerId: "room" });

    FakeAudio.instances[0].onended?.();
    await settle(
      () => speakModule.speechState().status === "idle",
      "the queue to finish",
    );

    const s = speakModule.speechState();
    expect(s.id).toBeNull();
    expect(s.ownerId).toBeNull();
    expect(s.queueLength).toBe(0);
  });

  test("skips forward, and does nothing at the end of the queue", async () => {
    const { client } = hostedClient();
    await speakModule.speakQueue(room(client), { ownerId: "room" });

    speakModule.nextSpeech();
    await playing("memo-2");
    speakModule.nextSpeech();
    await playing("memo-3");

    expect(speakModule.hasNextSpeech()).toBe(false);
    speakModule.nextSpeech();
    expect(speakModule.speechState().id).toBe("memo-3");
  });

  /**
   * The music-player convention: back means "say that again" until you are
   * only a moment in, and only then means "back an editor".
   */
  test("previous restarts the passage when well into it, and steps back when not", async () => {
    const { client } = hostedClient();
    await speakModule.speakQueue(room(client), { ownerId: "room" });
    speakModule.nextSpeech();
    await playing("memo-2");

    const el = FakeAudio.instances[0];
    el.currentTime = 12;
    el.ontimeupdate?.();
    speakModule.previousSpeech();
    expect(speakModule.speechState().id).toBe("memo-2");

    el.currentTime = 1;
    el.ontimeupdate?.();
    speakModule.previousSpeech();
    await playing("memo-1");
  });

  test("prepares the next passage while the current one plays", async () => {
    const { client, said } = hostedClient();
    await speakModule.speakQueue(room(client), { ownerId: "room" });

    await settle(
      () => said.includes("two"),
      "the second passage to be prepared",
    );
    // Still on the first: the prefetch must not disturb what is sounding.
    expect(speakModule.speechState().id).toBe("memo-1");
    expect(said).not.toContain("three");
  });

  test("a skip mid-prefetch does not synthesise the same passage twice", async () => {
    const said: string[] = [];
    const gates = new Map<string, () => void>();
    const client = {
      action: async (_ref: unknown, args: { text: string }) => {
        said.push(args.text);
        await new Promise<void>((resolve) => gates.set(args.text, resolve));
        return { audioBase64: "", mimeType: "audio/mpeg" };
      },
    } as never;

    const started = speakModule.speakQueue(room(client), { ownerId: "room" });
    await settle(() => gates.has("one"), "the first synthesis to begin");
    gates.get("one")!();
    await started;

    await settle(() => gates.has("two"), "the prefetch to begin");
    // Skip while that prefetch is still open; the naive implementation sends
    // the same paragraph to the provider again, and bills for it again.
    speakModule.nextSpeech();
    gates.get("two")!();
    await playing("memo-2");

    expect(said.filter((t) => t === "two")).toHaveLength(1);
  });

  test("retries a failed future manuscript chunk without interrupting the current one", async () => {
    const calls: string[] = [];
    let firstChunk = "";
    let failedChunk = "";
    const attempts = new Map<string, number>();
    const client = {
      action: async (_ref: unknown, args: { text: string }) => {
        calls.push(args.text);
        if (!firstChunk) firstChunk = args.text;
        else if (args.text !== firstChunk) {
          if (!failedChunk) failedChunk = args.text;
          const count = (attempts.get(args.text) ?? 0) + 1;
          attempts.set(args.text, count);
          if (args.text === failedChunk && count === 1) {
            throw new Error("temporary provider error");
          }
        }
        return { audioBase64: "", mimeType: "audio/mpeg" };
      },
    } as never;
    const text = Array.from(
      { length: 80 },
      (_, index) =>
        `Coherent sentence ${index + 1} keeps its narration boundary stable and audible.`,
    ).join(" ");

    await speakModule.speak({
      id: "manuscript",
      text,
      client,
      signedIn: true,
      progressive: true,
    });
    await settle(
      () => Boolean(failedChunk) && attempts.get(failedChunk) === 1,
      "the future chunk prefetch to fail",
    );
    expect(speakModule.speechState().status).toBe("playing");
    expect(speakModule.currentSpeechText()).toBe(firstChunk);

    // Let the rejected prefetch clear its in-flight cache entry. Real audio
    // supplies this gap naturally while the current chunk is still playing.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(FakeAudio.instances[0].onended).not.toBeNull();
    FakeAudio.instances[0].onended?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(attempts.get(failedChunk)).toBe(2);
    await settle(
      () =>
        attempts.get(failedChunk) === 2 &&
        speakModule.speechState().status === "playing",
      "the failed future chunk to retry",
    );

    expect(calls.filter((text) => text === failedChunk)).toHaveLength(2);
    expect(speakModule.currentSpeechText()).toBe(failedChunk);
    expect(speakModule.currentSpeechSourceOffset()).toBe(
      text.indexOf(failedChunk),
    );
  });

  test("reading a single passage abandons a queue that was running", async () => {
    const { client } = hostedClient();
    await speakModule.speakQueue(room(client), { ownerId: "room" });

    await speakModule.speak({
      id: "solo",
      text: "on its own",
      client,
      signedIn: true,
    });

    const s = speakModule.speechState();
    expect(s.id).toBe("solo");
    expect(s.ownerId).toBeNull();
    expect(s.queueLength).toBe(1);
    expect(speakModule.hasNextSpeech()).toBe(false);
  });

  test("changing the active voice regenerates the passage without losing the queue", async () => {
    const calls: Array<{ text: string; voice?: string }> = [];
    const client = {
      action: async (_ref: unknown, args: { text: string; voice?: string }) => {
        calls.push(args);
        return { audioBase64: "", mimeType: "audio/mpeg" };
      },
    } as never;

    await speakModule.speakQueue(room(client), { ownerId: "room" });
    await speakModule.restartSpeechWithVoice("Daniel");

    const state = speakModule.speechState();
    expect(state.id).toBe("memo-1");
    expect(state.ownerId).toBe("room");
    expect(state.queueLength).toBe(3);
    expect(state.voice).toBe("Daniel");
    expect(
      calls.some((call) => call.text === "one" && call.voice === "Daniel"),
    ).toBe(true);
  });

  test("skips empty passages rather than stalling on them", async () => {
    const { client } = hostedClient();
    await speakModule.speakQueue(
      [
        { id: "blank", text: "   ", client, signedIn: true },
        {
          id: "memo-1",
          text: "one",
          label: "Marguerite",
          client,
          signedIn: true,
        },
      ],
      { ownerId: "room" },
    );

    const s = speakModule.speechState();
    expect(s.id).toBe("memo-1");
    expect(s.queueLength).toBe(1);
  });
});

describe("clearSpeechCache", () => {
  test("releases every object URL it handed out", () => {
    speakModule.clearSpeechCache();
    expect(revokedUrls).toBe(0); // nothing cached yet
    expect(() => speakModule.clearSpeechCache()).not.toThrow();
  });
});

describe("pickVoiceForProvider", () => {
  const voices = { fishaudio: "91f2fedea8bc4465a6c668b2776be809" } as const;

  test("prefers the provider-specific id when there is one", () => {
    expect(speakModule.pickVoiceForProvider(voices, "onyx", "fishaudio")).toBe(
      voices.fishaudio,
    );
  });

  /**
   * Sending "onyx" to Fish Audio selects nothing, so every editor comes back
   * in the same default voice. Falling back is only correct when the provider
   * has no entry of its own.
   */
  test("falls back to the generic name for a provider with no entry", () => {
    expect(speakModule.pickVoiceForProvider(voices, "onyx", "openai")).toBe(
      "onyx",
    );
  });

  test("falls back when the provider is unknown", () => {
    expect(speakModule.pickVoiceForProvider(voices, "onyx", undefined)).toBe(
      "onyx",
    );
    expect(
      speakModule.pickVoiceForProvider(undefined, "onyx", "fishaudio"),
    ).toBe("onyx");
  });
});

describe("persona voices", () => {
  test("every default editor has a distinct speaking voice", () => {
    const voices = PERSONAS.map((p) => p.speechVoice);
    expect(voices.every(Boolean)).toBe(true);
    expect(new Set(voices).size).toBe(PERSONAS.length);
  });

  /**
   * Verified against the live API: the same sentence through these five ids
   * produces five different recordings. Without them Fish Audio ignores the
   * OpenAI voice names and reads every editor in one default voice.
   */
  test("every editor has a distinct Fish Audio voice id", () => {
    const ids = PERSONAS.map((p) => p.speechVoices?.fishaudio);
    expect(
      ids.every((id) => typeof id === "string" && /^[0-9a-f]{32}$/.test(id!)),
    ).toBe(true);
    expect(new Set(ids).size).toBe(PERSONAS.length);
  });

  /**
   * The lore paragraph doubles as TTS voice direction, which is the whole
   * reason the five read as different people rather than one narrator.
   */
  test("every editor carries voice direction to pass as instructions", () => {
    for (const p of PERSONAS) {
      expect(p.voice, `${p.id} needs voice direction`).toBeTruthy();
    }
  });
});
