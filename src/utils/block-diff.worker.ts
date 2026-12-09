/// <reference lib="webworker" />
/** Runs `diffBlocks` off the main thread for the editor's change gutter. */
import { diffBlocks, type BlockDiffInput } from "./block-diff";

self.onmessage = (
  event: MessageEvent<{ id: number; input: BlockDiffInput }>,
) => {
  const { id, input } = event.data;
  try {
    self.postMessage({ id, hunks: diffBlocks(input) });
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
