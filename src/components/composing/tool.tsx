import { component$, type QRL } from "@qwik.dev/core";
import type { TwyneIconName } from "../../utils/icon-system";
import { Icon } from "../ui/icon";

interface ToolProps {
  icon: TwyneIconName;
  label: string;
  title?: string;
  size?: number;
  small?: boolean;
  /**
   * Nothing to do just now. The button stays in reach: one that switched
   * itself off would drop the focus, and Escape with it, out of the room.
   */
  off?: boolean;
  pressed?: boolean;
  expanded?: boolean;
  onPress$: QRL<() => unknown>;
}

/** One icon of the room, with its name on hover. */
export const Tool = component$<ToolProps>(
  ({
    icon,
    label,
    title = label,
    size = 16,
    small,
    off,
    pressed,
    expanded,
    onPress$,
  }) => (
    <button
      type="button"
      class={["set-tool focus-ring", small && "set-tool--small"]}
      aria-label={label}
      title={title}
      aria-disabled={off || undefined}
      aria-pressed={pressed}
      aria-expanded={expanded}
      onClick$={() => {
        if (!off) void onPress$();
      }}
    >
      <Icon name={icon} size={size} />
    </button>
  ),
);
