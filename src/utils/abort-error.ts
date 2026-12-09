/** True for a fetch or task that was cancelled rather than one that failed. */
export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; code?: unknown; cause?: unknown };
  if (candidate.name === "AbortError" || candidate.code === "ABORT_ERR")
    return true;
  if (candidate.name === "TimeoutError") return false;
  return candidate.cause !== undefined && candidate.cause !== error
    ? isAbortError(candidate.cause)
    : false;
}
