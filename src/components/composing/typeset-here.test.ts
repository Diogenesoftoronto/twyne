import { afterAll, beforeAll, expect, test } from "bun:test";
import { TYPESET_HERE, takeRequest, typesetHere } from "./typeset-here";

const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
beforeAll(() =>
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: new EventTarget(),
  }),
);
afterAll(() => {
  if (previous) Object.defineProperty(globalThis, "window", previous);
  else Reflect.deleteProperty(globalThis, "window");
});

test("a request made before the slip has loaded waits for it, once", () => {
  expect(takeRequest()).toBe(false);
  let heard = 0;
  window.addEventListener(TYPESET_HERE, () => heard++);
  typesetHere();
  expect(heard).toBe(1);
  expect(takeRequest()).toBe(true);
  expect(takeRequest()).toBe(false);
});
