import {
  $,
  component$,
  noSerialize,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";
import { DEFAULT_LAYOUT, type LayoutSettings } from "../../types";
import { PARTS, type PartId } from "../../utils/design/fields";
import { LIVERY_CHANGED_EVENT, loadLadder } from "../../utils/design/store";
import { downloadBlob } from "../../utils/download-blob";
import { buildFolioExportPayload } from "../../utils/folio-export";
import { HOUSE_CHANGED_EVENT } from "../../utils/house-store";
import {
  Composer,
  FIRST_VIEW,
  type ComposerView,
  type Place,
} from "../composing/composer";
import styles from "../composing/composing.css?inline";
import { CoverDrawer } from "../composing/cover-drawer";
import { DesignsDrawer } from "../composing/designs-drawer";
import { DRAWERS, PartDrawer, type DrawerId } from "../composing/drawers";
import { HouseDrawer } from "../composing/house-drawer";
import { listenToSlips } from "../composing/slips";
import { ComposingStage } from "../composing/stage";
import { StoneDrawer } from "../composing/stone-drawer";
import { Tool } from "../composing/tool";
import { Icon } from "../ui/icon";
import type { RoomProps } from "./room-props";

const isDrawer = (id: string | undefined): id is DrawerId =>
  DRAWERS.some((drawer) => drawer.id === id);

/**
 * Where a piece gets its looks. The writer's own pages lie on the stone; the
 * case beside them holds every choice, each one set in the writer's words.
 */
export const ComposingRoom = component$<RoomProps>((props) => {
  useStyles$(styles);
  const view = useStore<ComposerView>({ ...FIRST_VIEW }, { deep: false });
  const composer = useSignal<NoSerialize<Composer>>();
  const drawer = useSignal<DrawerId>("designs");
  const rack = useSignal<HTMLElement>();
  const strip = useSignal<HTMLElement>();
  const saving = useSignal(false);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track, cleanup }) => {
      if (!track(() => props.active)) return;
      const { folioId } = props;
      const copy = (layout: LayoutSettings | undefined) =>
        JSON.parse(JSON.stringify(layout ?? DEFAULT_LAYOUT)) as LayoutSettings;
      const made =
        composer.value ??
        new Composer({
          folioId,
          layout: copy(props.folio?.layout),
          gather: () =>
            buildFolioExportPayload({
              folioId,
              folioName: props.folio?.name ?? "Untitled",
              brief: props.brief,
              layout: copy(props.folio?.layout),
              header: props.folio?.header,
              footer: props.folio?.footer,
            }),
          ladder: () => loadLadder(folioId),
          save: (layout) =>
            window.dispatchEvent(
              new CustomEvent("twyne:set-layout", {
                detail: { folioId, layout },
              }),
            ),
          onView: (change) => Object.assign(view, change),
        });
      composer.value = noSerialize(made);
      void made.open(copy(props.folio?.layout));
      // Another window, or the House page, changed something above the piece.
      const above = () => {
        if (!made.changing) void made.reread();
      };
      window.addEventListener(LIVERY_CHANGED_EVENT, above);
      window.addEventListener(HOUSE_CHANGED_EVENT, above);
      cleanup(() => {
        window.removeEventListener(LIVERY_CHANGED_EVENT, above);
        window.removeEventListener(HOUSE_CHANGED_EVENT, above);
        made.close();
      });
    },
    { strategy: "document-ready" },
  );

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => props.request);
    const { focus } = props;
    if (isDrawer(focus)) drawer.value = focus;
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const element = track(rack);
    if (element) cleanup(listenToSlips(element, () => composer.value));
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const id = track(drawer);
    const made = track(composer);
    made?.stopTrying();
    made?.dropSlips();
    made?.proofread(id === "stone");
    void made?.layOut(id === "cover" ? "cover" : "pages");
    rack.value?.scrollTo({ top: 0 });
    // On a narrow screen the strip is longer than the case is wide.
    strip.value
      ?.querySelector(`[data-drawer="${id}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  });

  const goTo = $((part: PartId) => {
    if (isDrawer(part)) drawer.value = part;
  });

  const save = $(async (what: "pages" | "cover" | "picture") => {
    const made = composer.value;
    if (!made || saving.value) return;
    saving.value = true;
    const name = made.title || "Untitled";
    try {
      const file = await (what === "pages"
        ? made.pdf()
        : what === "cover"
          ? made.coverPdf()
          : made.shopPicture());
      if (file)
        downloadBlob(
          file,
          {
            pages: `${name}.pdf`,
            cover: `${name} cover.pdf`,
            picture: `${name} cover.jpg`,
          }[what],
        );
    } finally {
      saving.value = false;
    }
  });

  const collection = composer.value?.ladder?.collection;
  const places: { id: Place; label: string; note: string }[] = [
    {
      id: "house",
      label: "The House",
      note: "Changes here reach every piece that follows the House.",
    },
    ...(collection
      ? [
          {
            id: "collection" as const,
            label: collection.name || "The collection",
            note: "Changes here reach every piece in the collection.",
          },
        ]
      : []),
    { id: "piece", label: "This piece", note: "Changes here stay here." },
  ];

  return (
    <div
      class="composing"
      onKeyDown$={(event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const typing = (event.target as Element).matches(
          'input:not([type="range"]):not([type="checkbox"]):not([type="color"]), textarea',
        );
        const key = event.key.toLowerCase();
        if (typing || (key !== "z" && key !== "y")) return;
        event.preventDefault();
        if (key === "y" || event.shiftKey) void composer.value?.redo();
        else void composer.value?.undo();
      }}
    >
      <div class="composing__stone">
        <header class="composing__bar">
          <p class="composing__name" aria-live="polite">
            {view.trying ? (
              <>
                <span class="composing__trying">Trying</span> {view.trying}
              </>
            ) : (
              <button
                type="button"
                class="set-phrase focus-ring"
                onClick$={() => (drawer.value = "designs")}
              >
                {view.look?.name ?? ""}
              </button>
            )}
          </p>
          <span
            class="composing__busy"
            data-on={view.busy}
            aria-hidden="true"
          />
          <Tool
            icon="undo"
            label={view.undo ? `Undo: ${view.undo}` : "Undo"}
            title={view.undo ? `Undo: ${view.undo}` : "Nothing to undo"}
            off={!view.undo}
            onPress$={() => composer.value?.undo()}
          />
          <Tool
            icon="redo"
            label={view.redo ? `Redo: ${view.redo}` : "Redo"}
            title={view.redo ? `Redo: ${view.redo}` : "Nothing to redo"}
            off={!view.redo}
            onPress$={() => composer.value?.redo()}
          />
          {view.on === "cover" ? (
            <>
              <Tool
                icon="crop"
                label="Crop marks"
                title="Lines that show the printer where to cut and fold"
                pressed={view.cover?.sheet.marks ?? false}
                onPress$={() =>
                  composer.value?.markCuts(!view.cover?.sheet.marks)
                }
              />
              <Tool
                icon="image"
                label="Save the front as a picture"
                title="Save the front as a picture for shops and e-books (JPEG)"
                off={saving.value}
                onPress$={() => save("picture")}
              />
              <Tool
                icon="file-pdf"
                size={17}
                label="Save the cover as PDF"
                title={
                  saving.value
                    ? "Setting the PDF…"
                    : "Save the whole cover as a PDF for the printer"
                }
                off={saving.value}
                onPress$={() => save("cover")}
              />
            </>
          ) : (
            <Tool
              icon="file-pdf"
              size={17}
              label="Save as PDF"
              title={saving.value ? "Setting the PDF…" : "Save as PDF"}
              off={saving.value || !view.pages}
              onPress$={() => save("pages")}
            />
          )}
        </header>
        <ComposingStage composer={composer} view={view} onPart$={goTo} />
      </div>
      <aside class="set-case" aria-label="The type case">
        <nav ref={strip} class="set-case__strip" aria-label="Drawers">
          {DRAWERS.map((item) => (
            <button
              key={item.id}
              type="button"
              class="set-case__tab focus-ring"
              data-drawer={item.id}
              aria-pressed={drawer.value === item.id}
              aria-label={item.label}
              title={item.label}
              onClick$={() => (drawer.value = item.id)}
            >
              <Icon name={item.icon} size={18} />
            </button>
          ))}
        </nav>
        <div class="set-case__drawer">
          <div
            class="set-ladder"
            role="group"
            aria-label="Whose design you are setting"
          >
            {places.map((item) => (
              <button
                key={item.id}
                type="button"
                class="set-ladder__rung focus-ring"
                aria-pressed={view.place === item.id}
                title={item.note}
                disabled={!view.look}
                onClick$={() => composer.value?.stand(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div ref={rack} class="set-drawer">
            {props.readOnly && (
              <p class="set-drawer__fact">
                You can look at every choice here. Only the piece's owner can
                set one.
              </p>
            )}
            {view.look &&
              (drawer.value === "designs" ? (
                <DesignsDrawer
                  composer={composer}
                  view={view}
                  drawer={drawer}
                  readOnly={props.readOnly}
                />
              ) : drawer.value === "cover" ? (
                <CoverDrawer
                  composer={composer}
                  view={view}
                  readOnly={props.readOnly}
                />
              ) : drawer.value === "stone" ? (
                <StoneDrawer
                  composer={composer}
                  view={view}
                  drawer={drawer}
                  readOnly={props.readOnly}
                />
              ) : drawer.value === "house" ? (
                <HouseDrawer
                  composer={composer}
                  view={view}
                  readOnly={props.readOnly}
                />
              ) : (
                <PartDrawer
                  key={drawer.value}
                  composer={composer}
                  view={view}
                  part={
                    PARTS.find((part) => part.id === drawer.value)?.id ?? "type"
                  }
                  readOnly={props.readOnly}
                  drawer={drawer}
                />
              ))}
          </div>
        </div>
      </aside>
    </div>
  );
});
