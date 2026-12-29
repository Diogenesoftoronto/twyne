import {
  component$,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  type Signal,
} from "@qwik.dev/core";
import {
  figurePalette,
  paletteFaults,
  type PaletteFault,
} from "../../utils/design/colour";
import { facesFor } from "../../utils/design/faces";
import {
  ELEMENT_LABELS,
  cleanValue,
  fieldAt,
  pathsOf,
  type Field,
  type PartId,
} from "../../utils/design/fields";
import {
  readValue,
  type Design,
  type DesignValue,
  type ElementId,
  type Role,
} from "../../utils/design/model";
import { contrastRatio } from "../../utils/palette";
import { Icon } from "../ui/icon";
import { NumberField } from "../ui/numeric-stepper";
import type { Composer, ComposerView } from "./composer";
import { Provenance } from "./provenance";

type ComposerSignal = Signal<NoSerialize<Composer> | undefined>;

const UNITS = {
  pt: { label: "points", per: 1, step: 0.5 },
  mm: { label: "millimetres", per: 72 / 25.4, step: 0.5 },
  in: { label: "inches", per: 72, step: 0.01 },
} as const;
type Unit = keyof typeof UNITS;
const UNIT_KEY = "twyne.composing.unit";

const neat = (value: number) => Number(value.toFixed(3));

/** Words a running head can take from the piece. */
const SLOT_WORDS = [
  ["{page}", "Page number"],
  ["{pages}", "Number of pages"],
  ["{title}", "Title"],
  ["{chapter}", "Chapter"],
  ["{author}", "Author"],
  ["{series}", "Series"],
  ["{house}", "House"],
] as const;

interface ControlProps {
  composer: ComposerSignal;
  design: Design;
  path: string;
  field: Field;
  unit: Unit;
  disabled: boolean;
}

/** `path` set to what the writer typed, if it can be. Answers with what holds. */
const give = (
  composer: ComposerSignal,
  path: string,
  label: string,
  raw: unknown,
  only?: "try",
) => {
  const value = cleanValue(path, raw);
  if (value === null) return null;
  if (only) composer.value?.tryOut({ [path]: value }, label);
  else void composer.value?.set({ [path]: value }, label);
  return value;
};

const Control = component$<ControlProps>(
  ({ composer, design, path, field, unit, disabled }) => {
    const value = readValue(design, path);
    const id = `exact-${path.replace(/\./g, "-")}`;
    const { label } = field;
    switch (field.kind) {
      case "number":
      case "length": {
        const { per, step } =
          field.kind === "length" ? UNITS[unit] : { per: 1, step: field.step };
        return (
          <span class="set-exact__number">
            <NumberField
              id={id}
              min={neat(field.min / per)}
              max={neat(field.max / per)}
              step={step}
              value={neat((value as number) / per)}
              disabled={disabled}
              onCommit$={(typed) => {
                const points = typed === null ? null : typed * per;
                const kept = give(composer, path, label, points) ?? value;
                return neat((kept as number) / per);
              }}
            />
            <span class="set-exact__unit">
              {field.kind === "length" ? unit : field.unit}
            </span>
          </span>
        );
      }
      case "choice":
        return (
          <select
            id={id}
            disabled={disabled}
            onChange$={(_, input) =>
              give(
                composer,
                path,
                label,
                field.options[input.selectedIndex]?.value,
              )
            }
          >
            {field.options.map((option) => (
              <option
                key={String(option.value)}
                value={String(option.value)}
                selected={option.value === value}
              >
                {option.label}
              </option>
            ))}
          </select>
        );
      case "face":
        return (
          <select
            id={id}
            disabled={disabled}
            onChange$={(_, input) => give(composer, path, label, input.value)}
          >
            {facesFor(
              path.split(".")[1] as Role,
              composer.value?.ladder?.own,
            ).map((face) => (
              <option
                key={face.id}
                value={face.id}
                selected={face.id === value}
              >
                {face.label}
              </option>
            ))}
          </select>
        );
      case "yes":
        return (
          <input
            id={id}
            class="set-exact__box"
            type="checkbox"
            checked={value === true}
            disabled={disabled}
            onChange$={(_, input) => give(composer, path, label, input.checked)}
          />
        );
      case "words":
        return (
          <input
            id={id}
            type="text"
            value={value as string}
            title={field.hint}
            disabled={disabled}
            onChange$={(_, input) => give(composer, path, label, input.value)}
          />
        );
      case "slots":
        return (
          <span class="set-exact__slots">
            {(value as string[]).map((words, at) => (
              <input
                key={at}
                id={at ? `${id}-${at}` : id}
                type="text"
                {...{ list: "exact-slot-words" }}
                value={words}
                aria-label={`${label}, ${["left", "middle", "right"][at]}`}
                disabled={disabled}
                onChange$={(_, input) => {
                  const next = [...(value as string[])];
                  next[at] = input.value;
                  give(composer, path, label, next);
                }}
              />
            ))}
          </span>
        );
      case "colour": {
        const against = path.startsWith("cover.")
          ? design.cover.ground
          : design.colour.paper;
        const reads = contrastRatio(value as string, against);
        const isInk = ![
          "colour.paper",
          "colour.rule",
          "colour.tint",
          "cover.ground",
        ].includes(path);
        return (
          <span class="set-exact__colour">
            <input
              id={id}
              type="color"
              value={value as string}
              disabled={disabled}
              onInput$={(_, input) =>
                give(composer, path, label, input.value, "try")
              }
              onChange$={(_, input) => give(composer, path, label, input.value)}
            />
            <input
              type="text"
              value={value as string}
              aria-label={`${label}, as a code`}
              disabled={disabled}
              spellcheck={false}
              onChange$={(_, input) => {
                give(composer, path, label, input.value.trim());
              }}
            />
            {isInk && reads < 4.5 && (
              <span
                class="set-exact__warning"
                title={`Contrast ${reads.toFixed(1)} to 1. Text needs at least 4.5.`}
              >
                <Icon
                  name="alert-triangle"
                  size={14}
                  label={`Too faint to read: contrast ${reads.toFixed(1)} to 1`}
                />
              </span>
            )}
          </span>
        );
      }
      case "colours":
        return null;
    }
  },
);

const FAULT: Record<PaletteFault["kind"], (fault: PaletteFault) => string> = {
  contrast: (fault) =>
    `is too faint on this paper (${fault.value.toFixed(1)} to 1, 3 needed)`,
  "colour-blind": () => "look the same to some colour-blind readers",
  alike: () => "are hard to tell apart",
  grey: () => "is almost grey among colours",
  band: () => "is much lighter or darker than the others",
};

const swapped = (colours: string[], at: number, value: string) =>
  colours.map((colour, index) => (index === at ? value : colour));

/** The colours that tell things apart in charts, checked as they change. */
export const FigureColours = component$<{
  composer: ComposerSignal;
  design: Design;
  disabled: boolean;
}>(({ composer, design, disabled }) => {
  const { figures, paper, accent } = design.colour;
  const faults = paletteFaults(figures, paper);
  return (
    <div class="set-figure-colours">
      <div
        class="set-figure-colours__set"
        role="group"
        aria-label="Colours in charts"
      >
        {figures.map((colour, at) => (
          <input
            key={at}
            type="color"
            value={colour}
            disabled={disabled}
            aria-label={`Colour ${at + 1}`}
            title={`Colour ${at + 1}: ${colour}`}
            onInput$={(_, input) =>
              composer.value?.tryOut(
                { "colour.figures": swapped(figures, at, input.value) },
                `Colour ${at + 1}`,
              )
            }
            onChange$={(_, input) =>
              composer.value?.set(
                { "colour.figures": swapped(figures, at, input.value) },
                `Colour ${at + 1}`,
              )
            }
          />
        ))}
      </div>
      <ul class="set-figure-colours__check" aria-live="polite">
        {faults.length === 0 ? (
          <li>
            <Icon name="check" size={14} /> Told apart by colour-blind readers,
            and clear on this paper.
          </li>
        ) : (
          faults.slice(0, 3).map((fault) => (
            <li key={`${fault.kind}${fault.colours.join()}`}>
              <Icon name="alert-triangle" size={14} /> Colour{" "}
              {fault.colours
                .map((colour) => figures.indexOf(colour) + 1)
                .join(" and ")}{" "}
              {FAULT[fault.kind](fault)}.
            </li>
          ))
        )}
      </ul>
      {faults.length > 0 && !disabled && (
        <button
          type="button"
          class="set-phrase focus-ring"
          onClick$={() =>
            composer.value?.set(
              {
                "colour.figures": figurePalette(accent, paper, figures.length),
              },
              "Colours that can be told apart",
            )
          }
        >
          Make a set that can be told apart
        </button>
      )}
    </div>
  );
});

interface ExactProps {
  composer: ComposerSignal;
  view: ComposerView;
  part: PartId;
  readOnly: boolean;
}

/** Every value in a drawer, for people who want the numbers. */
export const Exact = component$<ExactProps>(
  ({ composer, view, part, readOnly }) => {
    const unit = useSignal<Unit>("pt");
    const element = useSignal<ElementId | null>(null);
    const open = useSignal(false);

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(() => {
      const kept = localStorage.getItem(UNIT_KEY);
      if (kept && kept in UNITS) unit.value = kept as Unit;
    });

    if (!view.look) return null;
    const { design } = view.look;
    const paths = pathsOf(part);
    const plain = paths.filter((path) => {
      if (path.startsWith("styles.") || path === "colour.figures") return false;
      // The sheet's own size is only a choice when it is the writer's own.
      if (path === "page.width" || path === "page.height")
        return design.page.trim === "custom";
      return true;
    });
    const elements = [
      ...new Set(
        paths
          .filter((path) => path.startsWith("styles."))
          .map((path) => path.split(".")[1] as ElementId),
      ),
    ];
    const chosen =
      element.value && elements.includes(element.value)
        ? element.value
        : elements[0];
    const lengths = plain.some((path) => fieldAt(path)?.kind === "length");
    const row = (path: string) => {
      const field = fieldAt(path);
      if (!field) return null;
      const fixed = composer.value?.isFixed({ [path]: true as DesignValue });
      return (
        <div class="set-exact__row" key={path}>
          <label for={`exact-${path.replace(/\./g, "-")}`}>{field.label}</label>
          <Control
            composer={composer}
            design={design}
            path={path}
            field={field}
            unit={unit.value}
            disabled={readOnly || Boolean(fixed)}
          />
          <Provenance
            composer={composer}
            view={view}
            paths={[path]}
            label={field.label}
          />
        </div>
      );
    };
    return (
      <details
        class="set-exact"
        open={open.value}
        onToggle$={(_, details) => (open.value = details.open)}
      >
        <summary class="focus-ring">
          <Icon name="ruler" size={16} /> Exact values
        </summary>
        {open.value && (
          <div class="set-exact__body">
            {lengths && (
              <div class="set-exact__row">
                <label for="exact-unit">Measured in</label>
                <select
                  id="exact-unit"
                  onChange$={(_, input) => {
                    unit.value = input.value as Unit;
                    localStorage.setItem(UNIT_KEY, input.value);
                  }}
                >
                  {Object.entries(UNITS).map(([id, { label }]) => (
                    <option key={id} value={id} selected={id === unit.value}>
                      {label}
                    </option>
                  ))}
                </select>
                <span />
              </div>
            )}
            {plain.map(row)}
            {part === "furniture" && (
              <datalist id="exact-slot-words">
                {SLOT_WORDS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </datalist>
            )}
            {elements.length > 0 && (
              <>
                {elements.length > 1 && (
                  <div
                    class="set-exact__elements"
                    role="group"
                    aria-label="What to set"
                  >
                    {elements.map((id) => (
                      <button
                        key={id}
                        type="button"
                        class="set-phrase focus-ring"
                        aria-pressed={id === chosen}
                        onClick$={() => (element.value = id)}
                      >
                        {ELEMENT_LABELS[id]}
                      </button>
                    ))}
                  </div>
                )}
                {paths
                  .filter((path) => path.startsWith(`styles.${chosen}.`))
                  .map(row)}
              </>
            )}
          </div>
        )}
      </details>
    );
  },
);
