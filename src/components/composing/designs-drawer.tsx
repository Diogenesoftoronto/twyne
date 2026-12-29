import {
  $,
  component$,
  useSignal,
  type NoSerialize,
  type Signal,
} from "@qwik.dev/core";
import { downloadBlob } from "../../utils/download-blob";
import {
  readDesignFile,
  writeDesignFile,
} from "../../utils/design/design-file";
import type { DesignLayer, SavedDesign } from "../../utils/design/livery";
import { TEMPLATES } from "../../utils/design/templates";
import type { Composer, ComposerView } from "./composer";
import { Colophon, type DrawerId } from "./drawers";
import { Slip } from "./slips";
import { Tool } from "./tool";

interface DesignsProps {
  composer: Signal<NoSerialize<Composer> | undefined>;
  view: ComposerView;
  drawer: Signal<DrawerId>;
  readOnly: boolean;
}

const saysAnything = (layer: DesignLayer | null | undefined) =>
  Boolean(layer && (layer.template || Object.keys(layer.changes).length));

/** Whole looks: the ones Twyne brings, the House's, and the writer's own. */
export const DesignsDrawer = component$<DesignsProps>(
  ({ composer, view, drawer, readOnly }) => {
    const naming = useSignal(false);
    const name = useSignal("");
    const notice = useSignal("");
    const file = useSignal<HTMLInputElement>();

    const keep = $(async () => {
      const made = composer.value;
      const called = name.value.trim();
      if (!made || !called) return;
      naming.value = false;
      name.value = "";
      await made.keepDesigns(`Design “${called}”`, (before) => [
        made.asDesign(called),
        ...before,
      ]);
    });

    if (!view.look) return null;
    const { look, place } = view;
    const ladder = composer.value?.ladder;
    const livery = ladder?.livery;
    const collection =
      ladder?.collection && livery?.collections[ladder.collection.id];
    const plain =
      !Object.keys(look.from).length ||
      !composer.value?.said(Object.keys(look.from));
    const shelf = TEMPLATES.filter(
      (template) => !template.hidden || template.id === look.template.id,
    );
    const above =
      place === "piece" && saysAnything(collection)
        ? { label: ladder!.collection!.name, layer: collection! }
        : place !== "house" && saysAnything(livery?.house)
          ? { label: "The House's look", layer: livery!.house }
          : null;
    return (
      <>
        <header class="set-drawer__head">
          <h2>{look.name}</h2>
          <Colophon composer={composer} view={view} drawer={drawer} />
        </header>

        {above && (
          <section class="set-slips" aria-label="From above">
            <header class="set-slips__head">
              <h3>From above</h3>
            </header>
            <div
              class="set-slips__rack set-slips__rack--half"
              role="group"
              aria-label="From above"
            >
              <Slip
                composer={composer}
                view={view}
                label={above.label}
                note="Follow it, and follow it again when it changes."
                size="half"
                sample="page"
                height={0}
                design={{ changes: {} }}
                chosen={look.chosenAt !== place && plain}
                disabled={readOnly}
              />
            </div>
          </section>
        )}

        <section class="set-slips" aria-label="Templates">
          <header class="set-slips__head">
            <h3>Templates</h3>
          </header>
          <div
            class="set-slips__rack set-slips__rack--half"
            role="group"
            aria-label="Templates"
          >
            {shelf.map((template) => (
              <Slip
                key={template.id}
                composer={composer}
                view={view}
                label={template.label}
                note={template.note}
                size="half"
                sample="page"
                height={0}
                design={{ template: template.id, changes: {} }}
                chosen={
                  look.template.id === template.id &&
                  plain &&
                  (look.chosenAt === place || look.chosenAt === "template")
                }
                disabled={readOnly}
              />
            ))}
          </div>
        </section>

        <section class="set-slips" aria-label="Your designs">
          <header class="set-slips__head">
            <h3>Your designs</h3>
            <span class="set-slips__tools">
              <Tool
                small
                icon="file-up"
                size={15}
                label="Bring in a design file"
                title="Bring in a design file"
                onPress$={() => file.value?.click()}
              />
              <Tool
                small
                icon="file-download"
                size={15}
                label="Send this design as a file"
                title="Save the look on the pages as a file"
                onPress$={() => {
                  const design = composer.value?.asDesign(look.name);
                  if (design)
                    downloadBlob(
                      writeDesignFile(design),
                      `${design.name}.twyne-design.json`,
                    );
                }}
              />
              <Tool
                small
                icon="add"
                size={15}
                label="Keep the look on the pages as a design"
                title="Keep the look on the pages as a design"
                expanded={naming.value}
                onPress$={() => {
                  naming.value = !naming.value;
                  notice.value = "";
                }}
              />
            </span>
          </header>
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            hidden
            onChange$={async (_, input) => {
              const chosen = input.files?.[0];
              const made = composer.value;
              if (!chosen || !made) return;
              try {
                const { design, missing } = readDesignFile(
                  await chosen.text(),
                  made.ladder?.own ?? [],
                );
                await made.keepDesigns(`Design “${design.name}”`, (before) => [
                  design,
                  ...before,
                ]);
                notice.value = missing.length
                  ? `“${design.name}” uses a typeface this device does not have. Libertinus Serif stands in for it.`
                  : `“${design.name}” is in the case.`;
              } catch (error) {
                notice.value =
                  error instanceof Error
                    ? error.message
                    : "This file could not be read.";
              }
              input.value = "";
            }}
          />
          {naming.value && (
            <form
              class="set-keep"
              data-own-escape
              preventdefault:submit
              onSubmit$={keep}
              onKeyDown$={(event) => {
                if (event.key === "Escape") naming.value = false;
              }}
            >
              <label for="design-name">Name</label>
              <input
                id="design-name"
                type="text"
                bind:value={name}
                maxLength={80}
                autoFocus
              />
              <button type="submit" class="set-phrase focus-ring">
                Keep it
              </button>
            </form>
          )}
          {notice.value && (
            <p class="set-drawer__fact" role="status">
              {notice.value}
            </p>
          )}
          {livery && livery.designs.length > 0 ? (
            <div class="set-slips__rack set-slips__rack--half">
              {livery.designs.map((design) => (
                <SavedSlip
                  key={design.id}
                  composer={composer}
                  view={view}
                  design={design}
                  readOnly={readOnly}
                />
              ))}
            </div>
          ) : (
            !naming.value && (
              <p class="set-drawer__fact">
                Keep a look you like and it will be offered for every piece.
              </p>
            )
          )}
          {!readOnly && place === "piece" && (
            <p class="set-drawer__fact">
              Use this look for{" "}
              {ladder?.collection && (
                <>
                  <button
                    type="button"
                    class="set-phrase focus-ring"
                    onClick$={() => composer.value?.promote("collection")}
                  >
                    all of {ladder.collection.name}
                  </button>{" "}
                  or for{" "}
                </>
              )}
              <button
                type="button"
                class="set-phrase focus-ring"
                onClick$={() => composer.value?.promote("house")}
              >
                the whole House
              </button>
              .
            </p>
          )}
        </section>
      </>
    );
  },
);

const SavedSlip = component$<{
  composer: DesignsProps["composer"];
  view: ComposerView;
  design: SavedDesign;
  readOnly: boolean;
}>(({ composer, view, design, readOnly }) => {
  const { id, name, template, changes } = design;
  return (
    <div class="set-kept">
      <Slip
        composer={composer}
        view={view}
        label={name}
        size="half"
        sample="page"
        height={0}
        design={{ template, changes, name }}
        chosen={view.look?.name === name && view.look.chosenAt === view.place}
        disabled={readOnly}
      />
      <span class="set-kept__tools">
        <Tool
          small
          icon="file-download"
          size={14}
          label={`Save ${name} as a file`}
          title="Save as a file"
          onPress$={() =>
            downloadBlob(writeDesignFile(design), `${name}.twyne-design.json`)
          }
        />
        <Tool
          small
          icon="copy"
          size={14}
          label={`Duplicate ${name}`}
          title="Duplicate"
          onPress$={() =>
            composer.value?.keepDesigns(`Copy of “${name}”`, (before) =>
              before.flatMap((item) =>
                item.id === id
                  ? [
                      item,
                      {
                        ...item,
                        id: crypto.randomUUID(),
                        name: `${name} copy`,
                        savedAt: Date.now(),
                      },
                    ]
                  : [item],
              ),
            )
          }
        />
        <Tool
          small
          icon="trash"
          size={14}
          label={`Remove ${name}`}
          title="Remove. Undo brings it back."
          onPress$={() =>
            composer.value?.keepDesigns(`Removing “${name}”`, (before) =>
              before.filter((item) => item.id !== id),
            )
          }
        />
      </span>
    </div>
  );
});
