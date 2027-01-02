/** Not Organic's fal-backed ElevenLabs v4 narration route. */
export const HOSTED_SPEECH_MODEL = "speech-eleven-v4" as const;

/**
 * Not Organic's ElevenLabs v3 route, for the cast's designed voices. The
 * voices were designed with eleven-v3; listening tests found v4 flattens
 * their accents into British RP while v3 keeps them.
 */
export const DESIGNED_SPEECH_MODEL = "speech-eleven-v3" as const;

/**
 * Designed editor voices (ElevenLabs voice id -> editor id), written by the
 * casting room's apply script. Only these ids are spoken through v3.
 */
export const DESIGNED_HOSTED_VOICES: Readonly<Record<string, string>> = {
  // apply_cast:begin
  "po9BUcAKIPQKcr5Mdneo": "angel",
  "pZIyRnPuZJXRixGBNcMh": "devil",
  "UCGp0NP0rprZlCln8AbB": "editor",
  "6DAsfztLZHTsBguSpmwI": "reader",
  "PPl4eNdRTvYBjP58HxGr": "scholar",
  // apply_cast:end
};

/** The hosted model that keeps this voice sounding as designed. */
export function hostedSpeechModelFor(
  voice: string,
): typeof HOSTED_SPEECH_MODEL | typeof DESIGNED_SPEECH_MODEL {
  return Object.hasOwn(DESIGNED_HOSTED_VOICES, voice)
    ? DESIGNED_SPEECH_MODEL
    : HOSTED_SPEECH_MODEL;
}

export const HOSTED_SPEECH_VOICES = [
  "Alice",
  "Matilda",
  "Daniel",
  "George",
  "Chris",
] as const;

// Preserve saved cast choices while migrating OpenAI voice names to ElevenLabs.
// The first five entries are the five resident editors, in cast order.
const legacyVoices: Readonly<Record<string, string>> = {
  onyx: "Alice",
  shimmer: "Matilda",
  echo: "Daniel",
  ash: "George",
  alloy: "Chris",
  ballad: "Daniel",
  coral: "Matilda",
  fable: "George",
  nova: "Alice",
  sage: "Matilda",
  verse: "Chris",
  marin: "Alice",
  cedar: "Daniel",
};

/** Explicit ElevenLabs names or public voice IDs pass through unchanged. */
export function resolveHostedSpeechVoice(voice?: string): string {
  const selected = voice?.trim();
  return selected ? (legacyVoices[selected] ?? selected) : "Chris";
}
