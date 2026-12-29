# Instrument illustration and motion

The illustrations give each instrument a recognizable purpose at a glance. They belong beside an instrument title or inside its empty state. They do not enter the manuscript, replace a button label, or imply that a provider is available.

## Direction

The [original study](../public/assets/instruments/direction-study-v1.png) compares three treatments of the same composing tools: copperplate engraving, letterpress cutouts, and a paper miniature. Copperplate was selected after the parent agent's visual review because it belongs with Twyne's existing engraved editorial assets. This was an implementation choice under the art request, not an explicit user choice.

Four transparent vignettes share opaque ivory paper, warm-black engraved contours, and a small vermilion mark:

- **Sentence bench:** two wording slips, a composing stick, and a correction pencil.
- **Threads:** two passages joined by one visible thread.
- **Research:** a folder holding two marked source clippings.
- **Scene:** a compact paper stage with a doorway and window.

The pale paper interiors and fine edge highlights keep the silhouettes readable on Nightpress. Color is part of the artwork, not a status system. Original PNGs, exact prompts, provenance, hashes, dimensions, and export sizes are in [the asset directory](../public/assets/instruments/manifest.json). The built-in `image_gen` tool produced the artwork. WebP exports only resize and encode it; they retain the generated alpha and color.

## Components

```tsx
import {
  InstrumentArt,
  InstrumentRule,
} from "~/components/instruments/instrument-art";
import {
  InstrumentMotion,
  InstrumentMotionPart,
} from "~/components/instruments/instrument-motion";

<InstrumentMotion state="compare" quiet={isWriting || isZen || !isVisible}>
  <InstrumentArt kind="sentence-bench" size="compact" />
  <h2>Sentence bench</h2>
  <InstrumentMotionPart part="source">{currentSentence}</InstrumentMotionPart>
  <InstrumentMotionPart part="alternative">
    {completeAlternative}
  </InstrumentMotionPart>
  <InstrumentMotionPart part="result">
    <InstrumentRule />
    {explanation}
  </InstrumentMotionPart>
</InstrumentMotion>;
```

`kind` is `sentence-bench`, `threads`, `research`, or `scene`. The fixed sizes are 64, 128, and 192 CSS pixels for `compact`, `standard`, and `large`. Assets are 512px wide and 43–81KB apiece. Art is decorative by default with an empty alt and hidden wrapper. A `label` prop makes an illustration informative where necessary; omit it beside a heading that already explains the tool.

`InstrumentTexture` is an optional, static alpha-mask texture for an illustration's own positioned container. Its ink follows the current theme at 4.5% opacity. Keep it off prose and controls. `InstrumentRule` follows the theme's ink and needs an accompanying text result; it does not announce success by itself.

## Motion contract

| State     | What moves                                                          | Duration      |
| --------- | ------------------------------------------------------------------- | ------------- |
| `rest`    | Nothing, including on restored content                              | None          |
| `open`    | The tool illustration settles four pixels into place                | 220ms         |
| `compare` | The actual alternative wording settles six pixels into alignment    | 200ms         |
| `arrive`  | The actual result settles four pixels; its proof rule prints across | 240ms / 260ms |

Every transition is finite, uses opacity and transform, and returns to fully visible, untransformed content. Nothing waits for animation to become clickable. The component adds no timers, document scans, event listeners, or continuous loading animation. A host should set state for a real action and use `rest` for restored results; key a genuinely new result if the same arrival state must replay.

Pass `quiet` during typing and when the instrument is outside the viewport. CSS also respects existing `data-flow="flow"`, `data-flow="settling"`, `data-zen="true"`, and `.zen-mode` ancestors. `prefers-reduced-motion: reduce` disables animations and transitions while preserving the same content. No particles, floating idle art, pulse loops, or artificial wait times are used.

## Review and reproduction

Storybook contains **Instruments / Illustration family** with six size/theme/texture specimens and **Instruments / Meaningful motion** with seven interaction/quiet/theme specimens. Run:

```sh
rtk proxy bun run storybook
```

Open `/?path=/story/instruments-illustration-family--collection` or `/?path=/story/instruments-meaningful-motion--interactive`. Replay opening, comparison, and result arrival, then enable the quiet checkbox. The example wording and result are a labeled component specimen, not a generated recommendation.

Saved inspection files:

- [Editorial](../public/assets/instruments/review-editorial-v1.png), [Nightpress](../public/assets/instruments/review-nightpress-v1.png), and [390px compact](../public/assets/instruments/review-compact-v1.png) screenshots.
- [Short component recording](../public/assets/instruments/motion-study-v1.mp4), suitable as source material for a component demo. It shows a specimen, not a live model or manuscript workflow.
- [Machine-readable observations](../public/assets/instruments/verification.json).

The local browser loaded all four alpha assets, with no horizontal overflow at 390px or 1200px. Result and proof-rule animations ended at 240ms and 260ms. Quiet mode produced `animation-name: none` with result opacity 1. The initial reduced-motion check activated the authored media block through CSSOM. A later isolated Playwright pass emulated the browser's `prefers-reduced-motion: reduce` preference and exercised Open, Compare and Receive a result: all had zero active animations, `animation-name: none`, and fully visible content. No operating-system settings were changed. These are behavior and visual checks, not a frame-rate benchmark.

Rebuild compact assets with:

```sh
rtk proxy bun public/assets/instruments/export-assets.mjs
```

The exporter verifies retained alpha and a 150KB limit per runtime asset. On a bare Nix shell, Sharp may need the GCC runtime from the project development environment. It does not regenerate images or call a provider.

## Integration boundary

The reusable components and Storybook examples are complete. Instrument owners choose their placement and wire actual interaction states. Art never starts a model request, sends manuscript text, manages focus, or changes document contents. New illustration requests should reuse the saved prompts and generated family reference, preserving the tool's specific metaphor rather than adding unrelated decoration.

## The set

The set replaced the Scene bench. It is a working room (`src/components/rooms/scene-room.tsx`), a slip beside the line and a tab on the board, and all three draw the same `Stage`: one scene at one sentence, worked out in `src/utils/set/stage.ts` from the plan, the marks and the words. Nothing on it is generated art. The plan and the view from somebody's eyes are drawn by `pen.ts`, `drawing.ts` and `view.ts` from the plan's own numbers, so they cost nothing and come out the same every time.

What the page says is read by rule, in English only (`claims.ts`, `spots.ts`, `senses.ts`). Pronouns are never guessed, and only something that truly blocks a line of sight counts as a disagreement. "Leave it" is always an answer and is remembered for that sentence. Plans, people and the ways between places belong to the folio, or to the collection its chapters are in. They are kept in this browser (`store.ts`) and travel in a Twyne backup (`backup.ts`).

Other parts of Twyne read the set through `readSet()` in `src/utils/set/read.ts`: who can see or hear whom at a position in the text, and how long it takes to get from one place to another. It needs no room, network or model.

Atlas (`src/utils/set/atlas/`, `convex/atlas.ts`) is given a depth picture made from the plan and a caption made of the writer's own words. It runs on a World Labs key the writer leaves with Twyne: sealed on the server, used only there, never sent back. One press sends one paid task, after a docket has said what goes, where, and at what published price. A job is written down before it is sent and is taken up again after a reload. Finished prints are kept in the browser with their cameras.
