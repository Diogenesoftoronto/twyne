/**
 * A secret a writer leaves with Twyne, sealed before it is stored.
 *
 * AES-GCM under a key of its own, drawn from the deployment's secret, and
 * bound to its owner: a row copied to another account does not open. Set
 * `KEY_SEALING_SECRET` to keep it apart from the sign-in secret. If either is
 * changed, what was sealed before no longer opens and has to be left again.
 */
const PURPOSE = "twyne:sealed:v1";

const bytes = (text: string) => new TextEncoder().encode(text);

const secret = (): string =>
  process.env.KEY_SEALING_SECRET?.trim() ||
  process.env.BETTER_AUTH_SECRET?.trim() ||
  "";

export const canSeal = (): boolean => secret().length >= 16;

async function sealingKey(): Promise<CryptoKey> {
  const from = await crypto.subtle.importKey(
    "raw",
    bytes(secret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const drawn = await crypto.subtle.sign("HMAC", from, bytes(PURPOSE));
  return crypto.subtle.importKey("raw", drawn, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export interface Sealed {
  iv: ArrayBuffer;
  sealed: ArrayBuffer;
}

export async function seal(text: string, ownerId: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: bytes(ownerId) },
    await sealingKey(),
    bytes(text),
  );
  return { iv: iv.buffer as ArrayBuffer, sealed };
}

/** Null when it was sealed for somebody else, or under another secret. */
export async function unseal(
  { iv, sealed }: Sealed,
  ownerId: string,
): Promise<string | null> {
  try {
    const open = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: new Uint8Array(iv),
        additionalData: bytes(ownerId),
      },
      await sealingKey(),
      sealed,
    );
    return new TextDecoder().decode(open);
  } catch {
    return null;
  }
}
