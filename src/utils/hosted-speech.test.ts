import { describe, expect, test } from "bun:test";
import {
  DESIGNED_HOSTED_VOICES,
  DESIGNED_SPEECH_MODEL,
  HOSTED_SPEECH_MODEL,
  hostedSpeechModelFor,
  resolveHostedSpeechVoice,
} from "./hosted-speech";

describe("hosted speech model", () => {
  test("preset and legacy voices stay on v4", () => {
    expect(hostedSpeechModelFor("Chris")).toBe(HOSTED_SPEECH_MODEL);
    expect(hostedSpeechModelFor(resolveHostedSpeechVoice("onyx"))).toBe(
      HOSTED_SPEECH_MODEL,
    );
    expect(hostedSpeechModelFor("toString")).toBe(HOSTED_SPEECH_MODEL);
  });

  test("every designed cast voice is spoken with v3", () => {
    for (const voice of Object.keys(DESIGNED_HOSTED_VOICES)) {
      expect(hostedSpeechModelFor(voice)).toBe(DESIGNED_SPEECH_MODEL);
    }
  });
});
