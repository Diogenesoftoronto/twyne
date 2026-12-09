/**
 * Stable, serializable error vocabulary shared by application boundaries.
 *
 * Keep these values independent of framework or provider error classes so
 * clients can safely persist and render them across version boundaries.
 */
export const APP_ERROR_CODES = [
  "VALIDATION_FAILED",
  "AUTHENTICATION_REQUIRED",
  "AUTHENTICATION_FAILED",
  "PERMISSION_DENIED",
  "EMAIL_NOT_VERIFIED",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "TIMEOUT",
  "NETWORK_UNAVAILABLE",
  "CONFIGURATION_ERROR",
  "PROVIDER_ERROR",
  "MALFORMED_RESPONSE",
  "INTERNAL_ERROR",
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export type AppErrorSource =
  | "application"
  | "validation"
  | "convex"
  | "auth"
  | "fetch"
  | "provider"
  | "unknown";

export type AppErrorRecoveryAction =
  | "fix-input"
  | "sign-in"
  | "confirm-email"
  | "upgrade"
  | "retry"
  | "retry-later"
  | "check-connection"
  | "check-configuration"
  | "choose-provider"
  | "download-required"
  | "contact-support"
  | "none";

export interface AppErrorRecovery {
  action: AppErrorRecoveryAction;
  canRetry: boolean;
  retryAfterMs?: number;
}

export type SafeErrorMetadataValue =
  | string
  | number
  | boolean
  | null
  | SafeErrorMetadataValue[]
  | { [key: string]: SafeErrorMetadataValue };

/**
 * What the confirm-email sheet may show for `EMAIL_NOT_VERIFIED`. Every field
 * is optional: the provider contract is feature-detected, and the sheet falls
 * back to the hosted confirmation page or a fresh sign-in when a field is
 * absent. Never carries the verification ticket.
 */
export interface EmailVerificationHint {
  /** Hosted confirmation page (https). */
  url?: string;
  /** Masked by Not Organic, e.g. `m•••@example.com`. */
  emailHint?: string;
  /** Epoch milliseconds. */
  resendAvailableAt?: number;
}

export interface AppError {
  code: AppErrorCode;
  message: string;
  referenceId: string;
  source: AppErrorSource;
  recovery: AppErrorRecovery;
  status?: number;
  metadata?: Record<string, SafeErrorMetadataValue>;
  verification?: EmailVerificationHint;
}

export type ApplicationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: AppError };

export interface AppErrorOptions {
  source?: AppErrorSource;
  referenceId?: string;
  status?: number;
  recovery?: Partial<AppErrorRecovery>;
  metadata?: Record<string, unknown>;
  validationKey?: string;
  verification?: unknown;
}
