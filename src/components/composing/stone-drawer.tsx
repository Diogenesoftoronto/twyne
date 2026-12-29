import { component$, type NoSerialize, type Signal } from "@qwik.dev/core";
import { PAGES, pagesNamed, type Finding } from "../../utils/design/preflight";
import { Icon } from "../ui/icon";
import type { Composer, ComposerView } from "./composer";
import { DRAWERS, type DrawerId } from "./drawers";
import { Slip } from "./slips";

interface StoneProps {
  composer: Signal<NoSerialize<Composer> | undefined>;
  view: ComposerView;
  drawer: Signal<DrawerId>;
  readOnly: boolean;
}

/** What a typesetter would put right before the pages are printed. */
export const StoneDrawer = component$<StoneProps>(
  ({ composer, view, drawer, readOnly }) => {
    const { inspection, reading, pages, status } = view;
    return (
      <>
        <header class="set-drawer__head">
          <h2>On the stone</h2>
          <p class="set-drawer__fact" role="status">
            {status === "failed"
              ? "There are no pages to read yet."
              : reading || !inspection
                ? "Reading the pages…"
                : inspection.findings.length
                  ? `${pages} ${pages === 1 ? "page" : "pages"} read. ${inspection.findings.length === 1 ? "One thing" : `${inspection.findings.length} things`} to look at.`
                  : `${pages} ${pages === 1 ? "page" : "pages"} read. Nothing to put right.`}
          </p>
        </header>
        {inspection && inspection.findings.length > 0 && (
          <ul class="set-findings" aria-busy={reading}>
            {inspection.findings.map((finding) => (
              <Found
                key={finding.id}
                finding={finding}
                composer={composer}
                view={view}
                drawer={drawer}
                readOnly={readOnly}
              />
            ))}
          </ul>
        )}
        {inspection && inspection.good.length > 0 && (
          <p class="set-findings__good">
            <Icon name="check" size={14} />
            <span>Good: {inspection.good.join(", ")}.</span>
          </p>
        )}
      </>
    );
  },
);

const Found = component$<StoneProps & { finding: Finding }>(
  ({ finding, composer, view, drawer, readOnly }) => {
    const { weight, text, places, fix, part } = finding;
    const [before, after = ""] = text.split(PAGES);
    const { word, shown, more } = pagesNamed(places);
    const where = DRAWERS.find(({ id }) => id === part);
    return (
      <li data-weight={weight}>
        <Icon
          name={weight === "fault" ? "alert-triangle" : "eye"}
          size={16}
          label={weight === "fault" ? "Shows in print" : "Worth a look"}
        />
        <p>
          {before}
          {after && `${word} `}
          {after &&
            shown.map((place, at) => (
              <span key={place.page}>
                {at > 0 && (at === shown.length - 1 && !more ? " and " : ", ")}
                <button
                  type="button"
                  class="set-phrase focus-ring"
                  aria-label={`Show it on page ${place.page + 1}`}
                  onClick$={() => composer.value?.point(place)}
                >
                  {place.page + 1}
                </button>
              </span>
            ))}
          {after && more > 0 && ` and ${more} more`}
          {after}
        </p>
        <div class="set-findings__do">
          {fix && !readOnly && !composer.value?.isFixed(fix.changes) ? (
            <Slip
              composer={composer}
              view={view}
              label={fix.label}
              size="row"
              sample={null}
              height={0}
              changes={fix.changes}
              chosen={false}
            />
          ) : (
            where && (
              <button
                type="button"
                class="set-phrase focus-ring"
                onClick$={() => (drawer.value = where.id)}
              >
                Look at {where.label.split(":")[0]}
              </button>
            )
          )}
        </div>
      </li>
    );
  },
);
