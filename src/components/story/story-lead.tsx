import { component$, useStyles$ } from "@qwik.dev/core";
import { inkName } from "../../utils/story/filing";
import { openWorkingRoom } from "../../utils/working-rooms";
import { Icon } from "../ui/icon";
import { useDeskNews } from "./parts";
import { storyDesk } from "./story-desk";
import styles from "./story-parts.css?inline";

const plain = (word: string) => word.trim().toLocaleLowerCase();

/** From a name somewhere else in the app to what the story wall holds about it. */
export const StoryLead = component$<{ name: string; variants?: string[] }>(
  ({ name, variants }) => {
    useStyles$(styles);
    const news = useDeskNews();
    void news.value;
    const desk = storyDesk();
    if (!desk) return null;
    const wanted = new Set([name, ...(variants ?? [])].map(plain));
    const known = desk.shelf.names.find((n) =>
      [n.name, ...n.aliases].some((form) => wanted.has(plain(form))),
    );
    if (!known)
      return desk.readOnly ? null : (
        <button
          type="button"
          class="story-lead"
          title="As somebody, until you say it is a place or a thing"
          onClick$={() =>
            storyDesk()?.change(`Added ${name}`, ({ names }) => ({
              names: inkName(names, { kind: "person", name, aliases: [] }),
            }))
          }
        >
          <Icon name="add" size={14} />
          Put {name} on the story wall
        </button>
      );
    const about = desk.shelf.file.items.filter(
      (item) =>
        item.who?.includes(known.id) ||
        item.where === known.id ||
        item.speaker === known.id ||
        item.about === known.id,
    ).length;
    return (
      <button
        type="button"
        class="story-lead"
        onClick$={(_, el) => {
          // The wall would open underneath a dialog that stays.
          el.closest("dialog")?.close("manuscript");
          openWorkingRoom("story", `name-${known.id}`);
        }}
      >
        <Icon name="diagram" size={14} />
        {known.name} on the story wall
        {about > 0 && `, in ${about} ${about > 1 ? "things" : "thing"} filed`}
      </button>
    );
  },
);
