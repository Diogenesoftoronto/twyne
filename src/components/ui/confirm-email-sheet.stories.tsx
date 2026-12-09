import { $ } from "@qwik.dev/core";
import type { Meta, StoryObj } from "storybook-framework-qwik";
import { ConfirmEmailSheet } from "./confirm-email-sheet";

/** A fixed clock so the resend countdown renders the same every time. */
const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);
const PORTAL =
  "https://id.notorganic.info/confirm?flow=story&return_to=https%3A%2F%2Ftwyne.love%2Fauth%2Fnotorganic%2F";

const meta = {
  title: "UI/ConfirmEmailSheet",
  component: ConfirmEmailSheet,
  args: {
    open: true,
    mode: "account",
    emailHint: "m•••@example.com",
    portalUrl: PORTAL,
    now: NOW,
    resumeLabel: "Back to sharing",
    onSubmitCode$: $(() => {}),
    onResend$: $(() => {}),
    onShowChange$: $(() => {}),
    onChangeEmail$: $(() => {}),
    onBackToCode$: $(() => {}),
    onOpenPortal$: $(() => {}),
    onContinue$: $(() => {}),
    onSwitchAccount$: $(() => {}),
    onDone$: $(() => {}),
    onClose$: $(() => {}),
  },
} satisfies Meta<typeof ConfirmEmailSheet>;

export default meta;
type Story = StoryObj<typeof ConfirmEmailSheet>;

export const Loading: Story = { args: { step: "loading" } };

export const EnterCode: Story = {
  args: { step: "code", resendAvailableAt: NOW + 42_000 },
};

export const ResendAvailable: Story = {
  args: { step: "code", resendAvailableAt: NOW - 1 },
};

export const CodeSent: Story = {
  args: {
    step: "code",
    resendAvailableAt: NOW + 60_000,
    notice: {
      tone: "info",
      text: "A new code is on its way to m•••@example.com.",
    },
  },
};

export const Checking: Story = {
  args: { step: "code", busy: "confirm", resendAvailableAt: NOW + 30_000 },
};

export const WrongCode: Story = {
  args: {
    step: "code",
    resendAvailableAt: NOW - 1,
    notice: {
      tone: "error",
      text: "That code doesn't match. Check the latest email and try again.",
    },
  },
};

export const ExpiredCode: Story = {
  args: {
    step: "code",
    resendAvailableAt: NOW - 1,
    notice: {
      tone: "error",
      text: "That code has expired. Send a new one and use it within a few minutes.",
    },
  },
};

export const ChangeAddress: Story = { args: { step: "change" } };

export const ProviderUnavailable: Story = {
  args: {
    step: "portal",
    notice: {
      tone: "error",
      text: "The AI service is unavailable right now. Your work has been kept.",
      referenceId: "8d1f2c40-6b1e-4c7a-9a3e-2f0d5b7c9e11",
    },
  },
};

/** The provider sent no ticket or the endpoints are not shipped yet. */
export const PortalFallback: Story = { args: { step: "portal" } };

/** No Twyne session yet: offer the hosted page and a fresh sign-in. */
export const SignInConfirm: Story = {
  args: { step: "portal", mode: "sign-in", resumeLabel: "Sign in to continue" },
};

/** No hints at all: fall back to a normal /authorize. */
export const SignInNoHints: Story = {
  args: {
    step: "portal",
    mode: "sign-in",
    emailHint: null,
    portalUrl: null,
  },
};

export const HostedPageError: Story = {
  args: {
    step: "portal",
    mode: "sign-in",
    portalUrl: null,
    notice: {
      tone: "error",
      text: "That confirmation link has expired. Send yourself a new one and use it within a few minutes.",
      referenceId: "sup_7Q2K9",
    },
  },
};

export const Confirmed: Story = { args: { step: "success" } };
