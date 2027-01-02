import { component$, useStyles$ } from "@qwik.dev/core";
import { sheetSize } from "../../utils/design/cover";
import type { CoverView } from "./composer";
import styles from "./cover.css?inline";

/** Points. Two folds closer than this look like one. */
const THIN = 12;

/**
 * The sheet that wraps the book, laid flat. What the printer cuts off is
 * veiled and the folds are shaded, unless the sheet carries its own lines.
 */
export const CoverOnStone = component$<{ cover: CoverView; scale: number }>(
  ({ cover, scale }) => {
    useStyles$(styles);
    const { sheet, url } = cover;
    const { width, height } = sheetSize(sheet);
    const edge = sheet.bleed + sheet.slug;
    const share = (at: number, of: number) => `${(100 * at) / of}%`;
    return (
      <div
        class="set-cover"
        data-lines={sheet.marks}
        role="img"
        aria-label="The cover laid flat: back, spine and front"
        style={{
          width: `${width * scale}px`,
          height: `${height * scale}px`,
          "--cut-x": share(edge, width),
          "--cut-y": share(edge, height),
        }}
      >
        <img src={url} alt="" draggable={false} />
        {!sheet.marks &&
          (sheet.spine < THIN
            ? [sheet.width + sheet.spine / 2]
            : [sheet.width, sheet.width + sheet.spine]
          ).map((fold) => (
            <span
              key={fold}
              class="set-cover__fold"
              style={{ left: share(edge + fold, width) }}
            />
          ))}
      </div>
    );
  },
);
