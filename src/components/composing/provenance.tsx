import { component$, type NoSerialize, type Signal } from "@qwik.dev/core";
import { decidedAt, type Level } from "../../utils/design/livery";
import type { TwyneIconName } from "../../utils/icon-system";
import { Icon } from "../ui/icon";
import type { Composer, ComposerView } from "./composer";
import { Tool } from "./tool";

const MARK: Record<Level, TwyneIconName> = {
  template: "layout",
  house: "house",
  collection: "folder",
  piece: "document-text",
};

interface ProvenanceProps {
  composer: Signal<NoSerialize<Composer> | undefined>;
  view: ComposerView;
  paths: string[];
  label: string;
}

/** Who decided this, and the way back when this level departed from it. */
export const Provenance = component$<ProvenanceProps>(
  ({ composer, view, paths, label }) => {
    const { look, inherited, place } = view;
    if (!look || !inherited) return null;
    const level = decidedAt(look, paths);
    const names: Record<Level, string> = {
      template: look.template.label,
      house: "The House",
      collection: composer.value?.ladder?.collection?.name ?? "The collection",
      piece: "This piece",
    };
    const own = composer.value?.said(paths) ?? false;
    const back = names[decidedAt(inherited, paths)];
    const fixed = composer.value?.isFixed(
      Object.fromEntries(paths.map((path) => [path, true])),
    );
    return (
      <span class="set-provenance">
        <span
          class="set-provenance__from"
          title={
            fixed
              ? "The House keeps this the same everywhere."
              : level === place && own
                ? `Set for ${names[level].toLowerCase()}.`
                : `Comes from ${level === "template" ? `the ${names.template} template` : names[level].toLowerCase()}.`
          }
        >
          <Icon name={fixed ? "lock" : MARK[level]} size={13} />
          {names[level]}
        </span>
        {own && !fixed && (
          <Tool
            small
            icon="restart"
            size={14}
            label={`${label}: go back to ${back}`}
            title={`Go back to ${back}`}
            onPress$={() =>
              composer.value?.forget(paths, `${label} back to ${back}`)
            }
          />
        )}
      </span>
    );
  },
);
