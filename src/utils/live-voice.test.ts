import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import type { ConvexClient } from "convex/browser";
import type { liveVoiceAudio } from "./live-voice-audio";
import { lockBrowserGlobalsForTestFile } from "./test-browser-globals-lock";
// @ts-expect-error jsdom is a test-only dependency without declarations.
import { JSDOM } from "jsdom";

const release = await lockBrowserGlobalsForTestFile();
const names = [
  "window",
  "location",
  "localStorage",
  "WebSocket",
  "CustomEvent",
  "Event",
] as const;
const previous = new Map(
  names.map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ]),
);
const storage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};
class Socket {
  static OPEN = 1;
  static CLOSING = 2;
  readyState = 1;
  bufferedAmount = 0;
  sent: Array<Record<string, any>> = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  event(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}
let live: typeof import("./live-voice");
let socket: Socket;
let stops = 0;
let chunks: (audio: string, level: number) => void;
let plays = 0;
let muted = false;
let capture: Awaited<ReturnType<typeof liveVoiceAudio>>;
let dom: InstanceType<typeof JSDOM>;
beforeEach(async () => {
  dom = new JSDOM("", { url: "https://twyne.test/editor/" });
  const window = dom.window;
  const values = {
    window,
    localStorage: storage,
    location: { href: "https://twyne.test/editor/", protocol: "https:" },
    WebSocket: Socket,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
  };
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: values[name],
    });
  live = await import(`./live-voice?test=${Math.random()}`);
  socket = new Socket();
  stops = 0;
  plays = 0;
  muted = false;
  capture = {
    hasMicrophone: true,
    stop: () => {
      stops++;
    },
    mute: (value) => {
      muted = value;
    },
    play: () => {
      plays++;
    },
    playLocal: () => {},
    stopPlayback: () => {},
    queuedSeconds: () => 0,
    outputLevel: () => 0.4,
  };
});
afterEach(() => {
  live.endLiveVoice();
  socket.event({ type: "session.closed", usage: { seconds: 1 } });
  dom.window.close();
});
afterAll(() => {
  for (const name of names) {
    const descriptor = previous.get(name);
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  release();
});
const credentials = {
  authorization: "DPoP token",
  dpop: "proof",
  idempotencyKey: "once",
  maxCostMicrousd: 500_000,
};

test("Read Along starts with the selected words, accepts an interruption, and advances", async () => {
  const passage = `${"The lantern by the water was still glowing. ".repeat(10)}The ferry returned.`;
  await live.startLiveVoice(
    {
      action: async (_ref: unknown, args: unknown) => {
        expect(args).toEqual({ consent: true, readAlong: true });
        return credentials;
      },
    } as unknown as ConvexClient,
    "Le Lecteur",
    passage,
    true,
    {
      readAlong: true,
      audio: async (onChunk) => {
        chunks = onChunk;
        return capture;
      },
      socket: (url) => {
        expect(url.pathname).toBe("/api/live/read-along");
        return socket as unknown as WebSocket;
      },
    },
  );
  socket.onopen?.();
  socket.event({ type: "session.created" });
  expect(socket.sent.at(-1)?.type).toBe("twyne.read.start");
  socket.event({ type: "session.updated" });
  expect(socket.sent.at(-1)?.text).toStartWith("The lantern");
  socket.event({
    type: "response.output_audio.delta",
    item_id: "item_1",
    delta: "AAAA",
  });
  chunks("AAA=", 0.5);
  expect(socket.sent.at(-1)?.type).toBe("input_audio_buffer.append");
  socket.event({ type: "input_audio_buffer.speech_started" });
  socket.event({
    type: "response.output_audio.delta",
    item_id: "item_1",
    delta: "AAAA",
  });
  expect(plays).toBe(1);
  socket.event({ type: "input_audio_buffer.speech_stopped" });
  socket.event({ type: "response.done", response: { status: "completed" } });
  expect(live.liveVoiceState().reading?.canContinue).toBe(true);
  live.continueReadAlong();
  expect(socket.sent.at(-1)?.text).toEndWith("The ferry returned.");
  live.endLiveVoice();
  expect(stops).toBe(1);
});
async function connect(
  action: (ref: unknown, args: unknown) => Promise<unknown> = async () =>
    credentials,
  brief?: { id: string; context: string },
) {
  await live.startLiveVoice(
    { action } as unknown as ConvexClient,
    "Le Lecteur",
    "This comment",
    true,
    {
      brief,
      audio: async (onChunk) => {
        chunks = onChunk;
        return capture;
      },
      socket: () => socket as unknown as WebSocket,
    },
  );
  socket.onopen?.();
  socket.event({ type: "twyne.live.ready" });
  socket.event({ type: "session.started" });
}

test("brief interviews use the shared duplex voice session without manuscript delegation", async () => {
  const calls: unknown[] = [];
  await connect(
    async (_ref, args) => {
      calls.push(args);
      return credentials;
    },
    { id: "brief-owner", context: '{"question":"Who are you writing for?"}' },
  );
  const start = socket.sent.find((event) => event.type === "session.start");
  expect(start?.session.instructions).toContain("Who are you writing for?");
  expect(start?.session.instructions).toContain("never delegate tasks");
  expect(live.liveVoiceState().briefId).toBe("brief-owner");
  socket.event({ type: "session.output_audio.delta", delta: "AAA=" });
  chunks("AAA=", 0.5);
  socket.event({
    type: "session.input_transcript.delta",
    delta: "Librarians.",
  });
  socket.event({
    type: "session.output_transcript.delta",
    delta: "What should they do?",
  });
  socket.event({
    type: "session.delegation.created",
    delegation: { target: "client", id: "edit" },
  });
  expect(calls).toEqual([{ consent: true }]);
  expect(plays).toBe(1);
  expect(live.liveVoiceState().turns).toEqual([
    { role: "user", text: "Librarians." },
    { role: "assistant", text: "What should they do?" },
  ]);
});
test("microphone stays live during output and transcripts grow independently", async () => {
  await connect();
  socket.event({ type: "session.output_audio.delta", delta: "AAA=" });
  chunks("AAA=", 0.5);
  expect(plays).toBe(1);
  expect(socket.sent.at(-1)?.type).toBe("session.input_audio.append");
  socket.event({
    type: "session.input_transcript.delta",
    delta: "Please ",
    start_ms: 1,
    end_ms: 2,
  });
  socket.event({
    type: "session.output_transcript.delta",
    delta: "I'm listening.",
    start_ms: 1,
    end_ms: 3,
  });
  socket.event({
    type: "session.input_transcript.delta",
    delta: "revise this.",
    start_ms: 2,
    end_ms: 4,
  });
  expect(live.liveVoiceState()).toMatchObject({
    userTranscript: "Please revise this.",
    assistantTranscript: "I'm listening.",
  });
  expect(live.liveVoiceState().turns).toEqual([
    { role: "user", text: "Please " },
    { role: "assistant", text: "I'm listening." },
    { role: "user", text: "revise this." },
  ]);
  expect(live.liveVoiceLevels()).toEqual({ input: 0.5, output: 0.4 });
  live.muteLiveVoice();
  expect(muted).toBe(true);
  const before = socket.sent.length;
  chunks("AAA=", 0.2);
  expect(socket.sent.length).toBe(before);
  live.endLiveVoice();
  expect(stops).toBe(1);
  expect(live.liveVoiceState().status).toBe("closing");
  expect(socket.sent.at(-1)?.type).toBe("session.close");
  socket.event({ type: "session.closed", usage: { seconds: 10 } });
  expect(live.liveVoiceState()).toMatchObject({
    status: "idle",
    finalized: true,
  });
});
test("cancel during microphone permission stops late capture without purchasing a session", async () => {
  let resolve!: (value: typeof capture) => void;
  let requests = 0;
  const start = live.startLiveVoice(
    {
      action: async () => {
        requests++;
        return credentials;
      },
    } as unknown as ConvexClient,
    "Le Lecteur",
    "",
    true,
    {
      audio: () =>
        new Promise((done) => {
          resolve = done;
        }),
      socket: () => socket as unknown as WebSocket,
    },
  );
  live.endLiveVoice();
  resolve(capture);
  await start;
  expect(stops).toBe(1);
  expect(requests).toBe(0);
  expect(live.liveVoiceState().status).toBe("idle");
});

test("local session captures, interrupts and responds without a hosted connect", async () => {
  let requests = 0,
    localPlays = 0,
    cleared = 0;
  let callback: ((audio: string, level: number) => void) | undefined;
  const worker = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    onerror: null,
    postMessage(data: { type: string; id: number; mode?: string }) {
      if (data.type === "load")
        queueMicrotask(() =>
          this.onmessage?.({ data: { type: "loaded", id: data.id } }),
        );
      if (data.type === "turn")
        queueMicrotask(() => {
          if (data.mode === "asr")
            this.onmessage?.({
              data: { type: "text", id: data.id, delta: "Hello" },
            });
          else {
            this.onmessage?.({
              data: { type: "text", id: data.id, delta: "Hello back" },
            });
            this.onmessage?.({
              data: {
                type: "audio",
                id: data.id,
                samples: new Float32Array(20),
              },
            });
          }
          this.onmessage?.({ data: { type: "done", id: data.id } });
        });
    },
    terminate() {},
  };
  capture.playLocal = () => {
    localPlays++;
  };
  capture.stopPlayback = () => {
    cleared++;
  };
  await live.startLiveVoice(
    {
      action: async () => {
        requests++;
        throw new Error("unexpected hosted request");
      },
    } as unknown as ConvexClient,
    "Le Lecteur",
    "",
    false,
    {
      local: true,
      localWorker: () => worker as unknown as Worker,
      audio: async (onChunk) => {
        callback = onChunk;
        return capture;
      },
    },
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(live.liveVoiceState().status).toBe("listening");
  const chunk = btoa(String.fromCharCode(...new Uint8Array(4800)));
  for (let i = 0; i < 3; i++) callback!(chunk, 0.2);
  for (let i = 0; i < 8; i++) callback!(chunk, 0);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(cleared).toBe(1);
  expect(localPlays).toBe(1);
  expect(requests).toBe(0);
  expect(live.liveVoiceState().turns).toEqual([
    { role: "user", text: "Hello" },
    { role: "assistant", text: "Hello back" },
  ]);
  live.endLiveVoice();
  expect(live.liveVoiceState().status).toBe("idle");
});
test("repeated delegations run once and results after end cannot act or speak", async () => {
  let calls = 0;
  let resolve!: (result: unknown) => void;
  await connect(async () => {
    calls++;
    return calls === 1
      ? credentials
      : new Promise((done) => {
          resolve = done;
        });
  });
  const event = {
    type: "session.delegation.created",
    delegation: { id: "task_1", target: "client" },
  };
  socket.event(event);
  socket.event(event);
  expect(calls).toBe(2);
  live.endLiveVoice();
  socket.event({ type: "session.closed" });
  resolve({ kind: "answer", text: "A late result", original: "", target: "" });
  await new Promise((done) => setTimeout(done, 0));
  expect(
    socket.sent.some((event) => event.type === "session.commentary.append"),
  ).toBe(false);
  expect(live.liveVoiceState().pending).toBeNull();
});

test("an unavailable interpreter returns commentary and keeps Live open", async () => {
  let calls = 0;
  await connect(async () => {
    if (++calls === 1) return credentials;
    if (calls === 2) throw new Error("Private upstream details");
    return {
      kind: "answer",
      text: "We can continue.",
      original: "",
      target: "",
    };
  });
  const delegate = (id: string) =>
    socket.event({
      type: "session.delegation.created",
      delegation: { id, target: "client" },
    });
  delegate("failed");
  await Bun.sleep(0);
  expect(socket.readyState).toBe(Socket.OPEN);
  expect(live.liveVoiceState().working).toBe(false);
  expect(socket.sent.at(-1)).toMatchObject({
    type: "session.commentary.append",
    delegation_id: "failed",
    content: "That action couldn’t finish. You can ask again.",
  });
  delegate("next");
  await Bun.sleep(0);
  expect(socket.sent.at(-1)).toMatchObject({
    delegation_id: "next",
    content: "We can continue.",
  });
});

test("an error event during an active call can be followed by more speech", async () => {
  await connect();
  socket.event({ type: "session.started" });
  socket.event({
    type: "error",
    error: { code: "invalid_live_event", client_event_id: "command" },
  });
  expect(socket.readyState).toBe(Socket.OPEN);
  expect(live.liveVoiceState().notice).toBe(
    "Live couldn’t complete the last request.",
  );
  socket.event({
    type: "session.output_transcript.delta",
    delta: "Still here.",
  });
  expect(live.liveVoiceState().assistantTranscript).toBe("Still here.");
  socket.event({
    type: "twyne.live.error",
    message: "The relay disconnected.",
  });
  expect(live.liveVoiceState().status).toBe("error");
});
