import { component$, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import { corrector } from "../../../packages/corrector/src";
import { Icon } from "../ui/icon";
import { copyDesk } from "./copy-desk";
import { EnglishKey } from "./copy-panel";
import { some, useCopyNews } from "./copy-news";

/**
 * What the writer keeps: words that are right as they are, names this piece
 * uses, and the notes that are no longer made here. All of it can be undone.
 */
export const Kept = component$(() => {
  const news = useCopyNews(["notes"]);
  /** Titles of the kinds of note, asked for once. */
  const titles = useSignal<Record<string, string>>({});
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async () => {
    const notes = await corrector()
      .notes()
      .catch(() => []);
    titles.value = Object.fromEntries(
      notes.map(({ code, title }) => [code, title]),
    );
  });

  void news.value;
  const desk = copyDesk();
  if (!desk) return null;
  const kept = new Set(desk.kept.map((word) => word.toLowerCase()));
  const names = (desk.reading?.names ?? [])
    .filter((name) => !kept.has(name.toLowerCase()))
    .slice(0, 24);
  const silenced = desk.silenced();
  const places = desk.standing();

  return (
    <section class="copy-kept" aria-label="What you keep">
      <div class="copy-kept__english">
        <span>Read as</span>
        <EnglishKey />
      </div>
      <h4>Words you keep</h4>
      {some(desk.kept) && (
        <ul>
          {desk.kept.map((word) => (
            <li key={word} class="copy-kept__one">
              {word}
              <button
                type="button"
                title={`Read “${word}” like any other word again`}
                aria-label={`Drop ${word}`}
                onClick$={() => copyDesk()?.dropWord(word)}
              >
                <Icon name="close-circle" size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        preventdefault:submit
        onSubmit$={async (_, form) => {
          const field = form.elements.namedItem("word") as HTMLInputElement;
          const word = field.value.trim();
          if (word) await copyDesk()?.keepWords([word]);
          field.value = "";
        }}
      >
        <input
          name="word"
          type="text"
          autoComplete="off"
          spellcheck={false}
          placeholder="Add a word or a name"
          aria-label="Add a word or a name"
        />
      </form>

      {some(names) && (
        <>
          <h4>Names in this piece</h4>
          <ul>
            {names.map((name) => (
              <li key={name} class="copy-kept__one">
                {name}
                <button
                  type="button"
                  title={`Keep “${name}” in every piece`}
                  aria-label={`Keep ${name}`}
                  onClick$={() => copyDesk()?.keepWords([name])}
                >
                  <Icon name="add" size={13} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {some(silenced) && (
        <>
          <h4>No notes here on</h4>
          <ul>
            {silenced.map((code) => (
              <li key={code} class="copy-kept__one">
                {titles.value[code] ?? code}
                <button
                  type="button"
                  title="Make these notes again, and take the rule out of the Charter"
                  aria-label={`Make notes on ${titles.value[code] ?? code} again`}
                  onClick$={() => copyDesk()?.unsilence(code)}
                >
                  <Icon name="close-circle" size={13} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {places > 0 && (
        <>
          <h4>Let stand in this piece</h4>
          <span class="copy-kept__one">
            {places === 1 ? "1 place" : `${places} places`}
            <button
              type="button"
              title="Bring all of them up again"
              aria-label="Bring all of them up again"
              onClick$={() => copyDesk()?.raiseAll()}
            >
              <Icon name="undo" size={13} />
            </button>
          </span>
        </>
      )}
    </section>
  );
});
