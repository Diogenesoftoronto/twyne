import { component$, useStore, useVisibleTask$ } from "@qwik.dev/core";
import type { AppError } from "../../types/application-errors";
import {
  APPLICATION_ERROR_TOAST_EVENT,
  connectApplicationErrorToastHost,
  type ApplicationErrorToastDetail,
} from "../../utils/application-toast";
import { requestEmailConfirmation } from "../../utils/confirm-email";
import { ApplicationNotice } from "./application-notice";
import { GlobalConnectivityBanner } from "./global-connectivity-banner";

interface ToastEntry extends ApplicationErrorToastDetail {
  id: string;
  key: string;
}

function toastKey(detail: ApplicationErrorToastDetail): string {
  const operation = detail.error.metadata?.operation;
  return (
    detail.dedupeKey ??
    `${detail.error.code}:${detail.error.source}:${typeof operation === "string" ? operation : "general"}`
  );
}

function recoveryLink(
  error: AppError,
): { label: string; href: string } | undefined {
  switch (error.recovery.action) {
    case "sign-in":
      return { label: "Open sign-in", href: "/editor?auth=1" };
    case "upgrade":
      return { label: "See Pro", href: "/pricing/" };
    case "check-configuration":
    case "choose-provider":
      return { label: "Open settings", href: "/settings/" };
    default:
      return undefined;
  }
}

export const GlobalApplicationToasts = component$(() => {
  const store = useStore<{ items: ToastEntry[] }>({ items: [] });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup }) => {
      const dismissTimers = new Map<string, ReturnType<typeof setTimeout>>();
      const dismiss = (id: string) => {
        store.items = store.items.filter((item) => item.id !== id);
        const timer = dismissTimers.get(id);
        if (timer) clearTimeout(timer);
        dismissTimers.delete(id);
      };
      const onToast = (event: Event) => {
        const detail = (event as CustomEvent<ApplicationErrorToastDetail>)
          .detail;
        if (!detail?.error) return;
        const key = toastKey(detail);
        const existing = store.items.find((item) => item.key === key);
        if (existing) {
          store.items = store.items.map((item) =>
            item.key === key ? { ...detail, id: existing.id, key } : item,
          );
          return;
        }
        const entry: ToastEntry = {
          ...detail,
          id: detail.error.referenceId,
          key,
        };
        store.items = [...store.items, entry].slice(-2);
        dismissTimers.set(
          entry.id,
          setTimeout(() => dismiss(entry.id), 12_000),
        );
      };

      window.addEventListener(APPLICATION_ERROR_TOAST_EVENT, onToast);
      const connection = connectApplicationErrorToastHost();
      for (const pending of connection.pending) {
        onToast(
          new CustomEvent(APPLICATION_ERROR_TOAST_EVENT, { detail: pending }),
        );
      }
      cleanup(() => {
        window.removeEventListener(APPLICATION_ERROR_TOAST_EVENT, onToast);
        connection.disconnect();
        for (const timer of dismissTimers.values()) clearTimeout(timer);
      });
    },
    { strategy: "document-ready" },
  );

  return (
    <aside class="application-toast-region" aria-label="Application messages">
      <GlobalConnectivityBanner />
      {store.items.map((item) => {
        const recovery = recoveryLink(item.error);
        const confirmEmail = item.error.recovery.action === "confirm-email";
        return (
          <div class="application-toast" key={item.id}>
            <ApplicationNotice
              error={item.error}
              title={item.title}
              variant={confirmEmail ? "warning" : item.variant}
              compact
              recoveryLabel={confirmEmail ? "Confirm email" : recovery?.label}
              recoveryHref={recovery?.href}
              onRecovery$={
                confirmEmail
                  ? () => {
                      // The sheet host lives inside the Convex provider; the
                      // toast only asks it to open.
                      requestEmailConfirmation({
                        verification: item.error.verification,
                      });
                      store.items = store.items.filter(
                        (candidate) => candidate.id !== item.id,
                      );
                    }
                  : undefined
              }
              onDismiss$={() => {
                store.items = store.items.filter(
                  (candidate) => candidate.id !== item.id,
                );
              }}
            />
          </div>
        );
      })}
    </aside>
  );
});
