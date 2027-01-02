/** Asking for the slip beside the line, even before it has loaded. */
export const TYPESET_HERE = "twyne:typeset-here";
const PATIENCE = 10_000;
let asked = 0;

/** Lay the ways that whatever is at the cursor could be set beside it. */
export function typesetHere(): void {
  asked = Date.now();
  window.dispatchEvent(new CustomEvent(TYPESET_HERE));
}

/** True once for a request that nobody has answered yet. */
export function takeRequest(): boolean {
  const open = Date.now() - asked < PATIENCE;
  asked = 0;
  return open;
}
