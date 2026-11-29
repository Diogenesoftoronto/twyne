import { component$, Slot, useSignal, useVisibleTask$ } from "@qwik.dev/core";

/** Fired by the manuscript editor once it and its supporting tools are up. */
export const STARTUP_SETTLED_EVENT = "twyne:startup-settled";

declare global {
  interface Window {
    __twyneStartupSettled?: boolean;
  }
}

/** Mark startup as settled so deferred chrome can mount. */
export function announceStartupSettled(): void {
  if (typeof window === "undefined" || window.__twyneStartupSettled) return;
  window.__twyneStartupSettled = true;
  window.dispatchEvent(new Event(STARTUP_SETTLED_EVENT));
}

/** Pages without the editor settle this long after `load`. */
const FALLBACK_AFTER_LOAD_MS = 1500;

/**
 * Renders its children only after startup has settled: when the editor says
 * so, or shortly after the page has loaded elsewhere. Nothing is rendered on
 * the server, so the children's code is neither downloaded nor resumed while
 * the page is opening. For background services and on-demand panels only.
 */
export const AfterStartup = component$(() => {
  const ready = useSignal(false);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup }) => {
      const open = () => {
        ready.value = true;
      };
      if (window.__twyneStartupSettled) return open();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const afterLoad = () => {
        timer = setTimeout(open, FALLBACK_AFTER_LOAD_MS);
      };
      if (document.readyState === "complete") afterLoad();
      else window.addEventListener("load", afterLoad, { once: true });
      // The editor's own signal wins over the load fallback.
      window.addEventListener(STARTUP_SETTLED_EVENT, open, { once: true });
      cleanup(() => {
        clearTimeout(timer);
        window.removeEventListener("load", afterLoad);
        window.removeEventListener(STARTUP_SETTLED_EVENT, open);
      });
    },
    { strategy: "document-ready" },
  );
  return ready.value ? <Slot /> : null;
});
