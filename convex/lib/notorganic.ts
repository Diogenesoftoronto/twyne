import { notOrganicErrorOf } from "./notorganicErrors";

export const NOTORGANIC_DEFAULT_ISSUER = "https://api.notorganic.info";
export const NOTORGANIC_PRODUCT = "twyne";
export const NOTORGANIC_ASSERTION_TTL_SECONDS = 60;
export const NOTORGANIC_GENERATION_ID_HEADER = "x-twyne-generation-request-id";

export function notOrganicGenerationRequestHeaders(
  headers?: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> {
  return { ...headers, [NOTORGANIC_GENERATION_ID_HEADER]: crypto.randomUUID() };
}

/** No implicit spending allowance: deployment must supply an approved limit. */
export function notOrganicGenerationBudgetMicrousd(value: unknown): number {
  const number =
    typeof value === "string" && /^[1-9]\d*$/.test(value)
      ? Number(value)
      : value;
  if (
    typeof number !== "number" ||
    !Number.isSafeInteger(number) ||
    number <= 0
  ) {
    throw new Error(
      "An explicit positive safe-integer Not Organic generation budget in micro-USD is required.",
    );
  }
  return number;
}

function tokenBudgetCeiling(accessToken: string): number | undefined {
  const parts = accessToken.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const payload = JSON.parse(
      atob(parts[1]!.replace(/-/g, "+").replace(/_/g, "/")),
    ) as { max_cost_microusd?: unknown };
    if (typeof payload.max_cost_microusd !== "number") {
      throw new Error("Invalid token budget type");
    }
    return notOrganicGenerationBudgetMicrousd(
      payload.max_cost_microusd ?? null,
    );
  } catch {
    throw new Error(
      "The issued Not Organic token has no valid request-budget ceiling.",
    );
  }
}

export const NOTORGANIC_MODEL_ALIASES = [
  "fast",
  "mercury-2",
  "balanced",
  "reasoning",
  "vision",
  "embedding",
  "image",
  "audio",
  "speech-eleven-v4",
  "speech-eleven-v3",
  "realtime",
] as const;
export type NotOrganicModelAlias = (typeof NOTORGANIC_MODEL_ALIASES)[number];

// Existing Not Organic gateway ADMIN_CAPS_MICROUSD contract, verified against
// the running gateway. These can only tighten Twyne's approved outer ceiling.
const NOTORGANIC_ALIAS_CEILINGS_MICROUSD: Record<NotOrganicModelAlias, number> =
  {
    fast: 250_000,
    "mercury-2": 250_000,
    balanced: 500_000,
    reasoning: 2_000_000,
    vision: 1_000_000,
    embedding: 100_000,
    image: 2_000_000,
    audio: 1_000_000,
    "speech-eleven-v4": 1_000_000,
    "speech-eleven-v3": 1_000_000,
    realtime: 2_000_000,
  };

export interface ProductAssertionInput {
  readonly did: string;
  readonly feature: string;
  readonly capabilities: readonly string[];
  readonly sessionVersion?: number;
}

export interface NotOrganicAccessToken {
  readonly accessToken: string;
  readonly expiresIn?: number;
  readonly tokenType?: string;
  readonly dpop: DpopKeyPair;
}

export interface DpopKeyPair {
  readonly privateKey: CryptoKey;
  readonly publicJwk: JsonWebKey;
}

export interface NotOrganicOpenAiRoute {
  readonly baseURL: string;
  readonly apiKey: string;
  readonly model: NotOrganicModelAlias;
  readonly headers: Readonly<Record<string, string>>;
  readonly fetch: typeof fetch;
}

export interface DidLinkRecord {
  readonly did: string;
  readonly productSubject: string;
}

function base64url(input: string | Uint8Array): string {
  const bytes =
    typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value.replace(/\s/g, ""));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function loadPrivateKey(value: string): Promise<CryptoKey> {
  const trimmed = value.trim();
  if (trimmed.startsWith("{")) {
    return crypto.subtle.importKey(
      "jwk",
      JSON.parse(trimmed),
      { name: "Ed25519" },
      false,
      ["sign"],
    );
  }
  const encoded = trimmed.includes("BEGIN PRIVATE KEY")
    ? trimmed
        .replace("-----BEGIN PRIVATE KEY-----", "")
        .replace("-----END PRIVATE KEY-----", "")
    : trimmed;
  return crypto.subtle.importKey(
    "pkcs8",
    decodeBase64(encoded),
    { name: "Ed25519" },
    false,
    ["sign"],
  );
}

export function notOrganicEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const value = env.NOTORGANIC_ENABLED?.trim().toLowerCase();
  return value === "1" || value === "true";
}

export function notOrganicIssuer(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  return (env.NOTORGANIC_ISSUER ?? NOTORGANIC_DEFAULT_ISSUER).replace(
    /\/$/,
    "",
  );
}

export function notOrganicOpenAiRoute(
  token: NotOrganicAccessToken,
  alias: NotOrganicModelAlias,
  feature: string,
  issuer = NOTORGANIC_DEFAULT_ISSUER,
  fetchImpl: typeof fetch = fetch,
  options: { readonly maxCostMicrousd?: number } = {},
): NotOrganicOpenAiRoute {
  if (!token.accessToken)
    throw new Error("A provider access token is required");
  if (!feature.trim()) throw new Error("A feature is required");
  const configuredBudget = notOrganicGenerationBudgetMicrousd(
    options.maxCostMicrousd ??
      process.env.NOTORGANIC_GENERATION_MAX_COST_MICROUSD,
  );
  // A token claim can only tighten the approved application limit. The gateway
  // independently verifies the token and still enforces its own alias caps.
  const ceiling = tokenBudgetCeiling(token.accessToken);
  const maxCostMicrousd = Math.min(
    configuredBudget,
    ceiling ?? configuredBudget,
    NOTORGANIC_ALIAS_CEILINGS_MICROUSD[alias],
  );
  return {
    baseURL: `${issuer.replace(/\/$/, "")}/v1`,
    apiKey: token.accessToken,
    model: alias,
    headers: {
      "x-notorganic-product": NOTORGANIC_PRODUCT,
      "x-notorganic-feature": feature,
    },
    fetch: createMeteredDpopFetch(token, maxCostMicrousd, fetchImpl),
  };
}

function createMeteredDpopFetch(
  token: NotOrganicAccessToken,
  maxCostMicrousd: number,
  fetchImpl: typeof fetch,
): typeof fetch {
  const fallbackGenerationId = crypto.randomUUID();
  const authenticatedFetch = createDpopFetch(token, fetchImpl);
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    request.signal.throwIfAborted();
    const headers = new Headers(request.headers);
    const generationId =
      headers.get(NOTORGANIC_GENERATION_ID_HEADER) ?? fallbackGenerationId;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(generationId)) {
      throw new Error("Invalid logical generation request identifier.");
    }
    // SDK retries retain this ID and body. Tool steps change the body; separate
    // generateText invocations receive distinct IDs even with identical prompts.
    const prefix = new TextEncoder().encode(
      JSON.stringify([
        generationId,
        request.method,
        request.url,
        maxCostMicrousd,
      ]),
    );
    const body = new Uint8Array(await request.clone().arrayBuffer());
    const bytes = new Uint8Array(prefix.length + body.length);
    bytes.set(prefix);
    bytes.set(body, prefix.length);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const key = Array.from(digest, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    headers.delete(NOTORGANIC_GENERATION_ID_HEADER);
    headers.set("idempotency-key", `twyne_${key}`);
    headers.set("x-notorganic-max-cost-microusd", String(maxCostMicrousd));
    request.signal.throwIfAborted();
    return authenticatedFetch(new Request(request, { headers }));
  }) as typeof fetch;
}

export async function createDpopKeyPair(): Promise<DpopKeyPair> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  return {
    privateKey: pair.privateKey,
    publicJwk: await crypto.subtle.exportKey("jwk", pair.publicKey),
  };
}

async function accessTokenHash(accessToken: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(accessToken),
  );
  return base64url(new Uint8Array(digest));
}

export async function createDpopProof(
  token: NotOrganicAccessToken,
  url: string,
  method: string,
  nowSeconds = Math.floor(Date.now() / 1_000),
): Promise<string> {
  const header = {
    alg: "ES256",
    typ: "dpop+jwt",
    jwk: token.dpop.publicJwk,
  };
  const claims = {
    htm: method.toUpperCase(),
    htu: url,
    ath: await accessTokenHash(token.accessToken),
    iat: nowSeconds,
    exp: nowSeconds + 60,
    jti: crypto.randomUUID(),
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(
    JSON.stringify(claims),
  )}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    token.dpop.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64url(new Uint8Array(signature))}`;
}

export function createDpopFetch(
  token: NotOrganicAccessToken,
  fetchImpl: typeof fetch = fetch,
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const headers = new Headers(request.headers);
    headers.set("authorization", `DPoP ${token.accessToken}`);
    headers.set(
      "dpop",
      await createDpopProof(token, request.url, request.method),
    );
    request.signal.throwIfAborted();
    return fetchImpl(new Request(request, { headers }));
  }) as typeof fetch;
}

/**
 * Sign the 60-second product assertion exchanged for a provider access token.
 * The Ed25519 private key is accepted as PKCS#8 PEM/base64 or a private JWK and
 * never leaves the Convex server action runtime.
 */
export async function signProductAssertion(
  input: ProductAssertionInput,
  privateKey: string,
  options: {
    readonly issuer?: string;
    readonly audience?: string;
    readonly keyId?: string;
    readonly nowSeconds?: number;
    readonly jti?: string;
  } = {},
): Promise<string> {
  if (!input.did.startsWith("did:")) throw new Error("A valid DID is required");
  if (!input.feature.trim()) throw new Error("A feature is required");
  if (input.capabilities.length === 0) {
    throw new Error("At least one capability is required");
  }

  const iat = options.nowSeconds ?? Math.floor(Date.now() / 1_000);
  const header = {
    alg: "EdDSA",
    typ: "JWT",
    ...(options.keyId ? { kid: options.keyId } : {}),
  };
  const claims = {
    typ: "notorganic/assertion+jwt",
    iss: NOTORGANIC_PRODUCT,
    sub: input.did,
    aud: options.audience ?? options.issuer ?? NOTORGANIC_DEFAULT_ISSUER,
    jti: options.jti ?? crypto.randomUUID(),
    iat,
    exp: iat + NOTORGANIC_ASSERTION_TTL_SECONDS,
    session_version: input.sessionVersion ?? 1,
    capabilities: [...input.capabilities],
    feature: input.feature,
    environment: "server",
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(
    JSON.stringify(claims),
  )}`;
  const signature = await crypto.subtle.sign(
    "Ed25519",
    await loadPrivateKey(privateKey),
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64url(new Uint8Array(signature))}`;
}

export async function exchangeProductAssertion(
  assertion: string,
  options: {
    readonly issuer?: string;
    readonly fetch?: typeof fetch;
    readonly dpop?: DpopKeyPair;
  } = {},
): Promise<NotOrganicAccessToken> {
  const issuer = (options.issuer ?? NOTORGANIC_DEFAULT_ISSUER).replace(
    /\/$/,
    "",
  );
  const dpop = options.dpop ?? (await createDpopKeyPair());
  const response = await (options.fetch ?? fetch)(
    `${issuer}/v1/auth/token/exchange`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        assertion,
        dpop_jwk: dpop.publicJwk,
      }),
    },
  );
  if (!response.ok) {
    // Typed so callers can tell `email_not_verified` from an outage. The body
    // prose is dropped; the verification ticket stays in a private field.
    throw await notOrganicErrorOf("Not Organic token exchange", response);
  }
  const body = (await response.json()) as {
    access_token?: unknown;
    expires_in?: unknown;
    token_type?: unknown;
  };
  if (typeof body.access_token !== "string" || !body.access_token) {
    throw new Error("Not Organic token exchange returned no access_token");
  }
  return {
    accessToken: body.access_token,
    expiresIn:
      typeof body.expires_in === "number" ? body.expires_in : undefined,
    tokenType:
      typeof body.token_type === "string" ? body.token_type : undefined,
    dpop,
  };
}

export async function issueNotOrganicAccessToken(
  input: ProductAssertionInput,
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<NotOrganicAccessToken> {
  if (!notOrganicEnabled(env)) {
    throw new Error("Not Organic provider is disabled");
  }
  const privateKey = env.NOTORGANIC_ASSERTION_PRIVATE_KEY;
  if (!privateKey) {
    throw new Error("NOTORGANIC_ASSERTION_PRIVATE_KEY is not configured");
  }
  const issuer = notOrganicIssuer(env);
  const assertion = await signProductAssertion(input, privateKey, {
    issuer,
    audience: env.NOTORGANIC_AUDIENCE ?? "notorganic",
    keyId: env.NOTORGANIC_ASSERTION_KEY_ID,
  });
  return exchangeProductAssertion(assertion, {
    issuer,
    fetch: fetchImpl,
  });
}

/**
 * Pure uniqueness guard used inside the transactional Convex link mutation.
 */
export function assertUniqueDidLink(
  requested: DidLinkRecord,
  existingByDid: DidLinkRecord | null,
  existingBySubject: DidLinkRecord | null,
): void {
  if (
    existingByDid &&
    existingByDid.productSubject !== requested.productSubject
  ) {
    throw new Error("This DID is already linked to another Twyne account");
  }
  if (existingBySubject && existingBySubject.did !== requested.did) {
    throw new Error("This Twyne account is already linked to another DID");
  }
}

export async function providerJsonRequest<T>(
  path: string,
  token: NotOrganicAccessToken,
  init: RequestInit = {},
  options: {
    readonly issuer?: string;
    readonly feature: string;
    readonly fetch?: typeof fetch;
  },
): Promise<T> {
  const issuer = (options.issuer ?? NOTORGANIC_DEFAULT_ISSUER).replace(
    /\/$/,
    "",
  );
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  headers.set("x-notorganic-product", NOTORGANIC_PRODUCT);
  headers.set("x-notorganic-feature", options.feature);
  const response = await createDpopFetch(token, options.fetch ?? fetch)(
    `${issuer}${path}`,
    {
      ...init,
      headers,
    },
  );
  if (!response.ok) {
    throw await notOrganicErrorOf("Not Organic API", response);
  }
  return (await response.json()) as T;
}
