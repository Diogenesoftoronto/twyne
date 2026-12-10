import { describe, expect, test } from "bun:test";
import {
  UNKNOWN_DEVICE,
  deviceLabelFromUserAgent,
  deviceName,
} from "./device-label";

const UA = {
  ipad: "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
  ipadDesktopMode:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
  androidPhone:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
  androidTablet:
    "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  macFirefox:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.4; rv:125.0) Gecko/20100101 Firefox/125.0",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
  winChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  winEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 Edg/124.0",
  linuxFirefox:
    "Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0",
  chromebook:
    "Mozilla/5.0 (X11; CrOS x86_64 15633.69.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
};

describe("deviceLabelFromUserAgent", () => {
  test("names tablets and phones by device", () => {
    expect(deviceLabelFromUserAgent(UA.ipad)).toBe("iPad");
    expect(deviceLabelFromUserAgent(UA.iphone)).toBe("iPhone");
    expect(deviceLabelFromUserAgent(UA.androidPhone)).toBe("Android phone");
    expect(deviceLabelFromUserAgent(UA.androidTablet)).toBe("Android tablet");
  });

  test("an iPad asking for the desktop site is still an iPad", () => {
    expect(
      deviceLabelFromUserAgent(UA.ipadDesktopMode, { maxTouchPoints: 5 }),
    ).toBe("iPad");
    expect(
      deviceLabelFromUserAgent(UA.ipadDesktopMode, { maxTouchPoints: 0 }),
    ).toBe("Mac · Safari");
  });

  test("names computers by system and browser", () => {
    expect(deviceLabelFromUserAgent(UA.macFirefox)).toBe("Mac · Firefox");
    expect(deviceLabelFromUserAgent(UA.macSafari)).toBe("Mac · Safari");
    expect(deviceLabelFromUserAgent(UA.winChrome)).toBe("Windows · Chrome");
    expect(deviceLabelFromUserAgent(UA.winEdge)).toBe("Windows · Edge");
    expect(deviceLabelFromUserAgent(UA.linuxFirefox)).toBe("Linux · Firefox");
    expect(deviceLabelFromUserAgent(UA.chromebook)).toBe("Chromebook · Chrome");
  });

  test("an empty or unknown agent gives no label", () => {
    expect(deviceLabelFromUserAgent("")).toBe("");
    expect(deviceLabelFromUserAgent("curl/8.0")).toBe("");
  });
});

describe("deviceName", () => {
  test("falls back to another device", () => {
    expect(deviceName(undefined)).toBe(UNKNOWN_DEVICE);
    expect(deviceName("  ")).toBe(UNKNOWN_DEVICE);
    expect(deviceName("iPad")).toBe("iPad");
  });
  test("caps a long stored label", () => {
    expect(deviceName("x".repeat(100)).length).toBe(40);
  });
});
