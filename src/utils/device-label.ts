/**
 * A short, human name for the device that wrote a synced copy: "iPad",
 * "iPhone", "Mac · Firefox", "Windows · Chrome". Derived from the user agent
 * and stored with each manuscript revision, so a change can say where it
 * came from. Never an identifier: two Macs running Firefox share a label.
 */

export interface DeviceHints {
  /** `navigator.maxTouchPoints`: iPadOS Safari reports a Mac user agent. */
  maxTouchPoints?: number;
}

/** What a change says when its copy carries no device name. */
export const UNKNOWN_DEVICE = "another device";

export function deviceLabelFromUserAgent(
  userAgent: string,
  hints: DeviceHints = {},
): string {
  const ua = userAgent || "";
  if (!ua.trim()) return "";
  const touch = (hints.maxTouchPoints ?? 0) > 1;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) return "iPad";
  if (/iPhone|iPod/.test(ua)) return "iPhone";
  if (/Android/.test(ua))
    return /Mobile/.test(ua) ? "Android phone" : "Android tablet";

  const os = /CrOS/.test(ua)
    ? "Chromebook"
    : /Windows/.test(ua)
      ? "Windows"
      : /Macintosh|Mac OS X/.test(ua)
        ? "Mac"
        : /Linux|X11/.test(ua)
          ? "Linux"
          : "";
  const browser = /Electrobun|Twyne\//.test(ua)
    ? "Twyne app"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Edg\//.test(ua)
        ? "Edge"
        : /OPR\//.test(ua)
          ? "Opera"
          : /Chrome\/|Chromium\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : "";
  if (os && browser) return `${os} · ${browser}`;
  return os || browser;
}

let own: string | undefined;

/** This device's label, or "" outside a browser. */
export function thisDeviceLabel(): string {
  if (own !== undefined) return own;
  if (typeof navigator === "undefined") return "";
  own = deviceLabelFromUserAgent(navigator.userAgent, {
    maxTouchPoints: navigator.maxTouchPoints,
  });
  return own;
}

/** The label to show for a stored device name, with the fallback. */
export function deviceName(label: string | undefined | null): string {
  const trimmed = label?.trim();
  return trimmed ? trimmed.slice(0, 40) : UNKNOWN_DEVICE;
}

/* ── Where the copy now on the page came from ─────────────────────── */

export interface IncomingOrigin {
  /** Device label, or undefined when the copy carried none. */
  device?: string;
  /** When that copy was written (server time), or when it arrived. */
  at: number;
}

const origins = new Map<string, IncomingOrigin>();

/** Sync records who wrote the copy it is about to install for `folioId`. */
export function rememberIncomingOrigin(
  folioId: string,
  origin: IncomingOrigin,
): void {
  origins.set(folioId, origin);
}

/** The origin of the newest copy of `folioId`, if sync recorded one. */
export function incomingOrigin(folioId: string): IncomingOrigin | undefined {
  return origins.get(folioId);
}
