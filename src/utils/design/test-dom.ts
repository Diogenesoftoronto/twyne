import { afterAll } from "bun:test";
// @ts-expect-error jsdom is intentionally untyped in this project's test harness.
import { JSDOM } from "jsdom";
import { lockBrowserGlobalsForTestFile } from "../test-browser-globals-lock";

/** A browser's document for one test file, put away when the file is done. */
export async function standUpDom(
  names: readonly string[] = ["DOMParser", "window", "document"],
) {
  const release = await lockBrowserGlobalsForTestFile();
  const { window } = new JSDOM("", { url: "https://twyne.test/" });
  const before = new Map(
    names.map((name) => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name),
    ]),
  );
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: name === "window" ? window : window[name],
    });
  afterAll(() => {
    for (const [name, descriptor] of before)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    release();
  });
  return window;
}
