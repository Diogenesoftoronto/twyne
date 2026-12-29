import {
  component$,
  noSerialize,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";
import { captionFor, MOST_WORDS } from "../../utils/set/atlas/caption";
import { FRAME, mostFollowing } from "../../utils/set/atlas/contract";
import {
  beyondJob,
  lensJob,
  paintJob,
  worldJob,
  type Print,
} from "../../utils/set/atlas/prints";
import { framed, shotOf, type Shot } from "../../utils/set/atlas/shot";
import {
  priceSaid,
  PRIVACY_PAGE,
  RATE_CARD,
  TAKES,
} from "../../utils/set/atlas/terms";
import { capital, hour } from "../../utils/set/say";
import { viewsRound, type Camera } from "../../utils/set/view";
import { DestinationTag } from "../ui/destination-tag";
import { cameraOf, fixed, roundOf, stepOut, underneath } from "./eyes";
import { SetKey } from "./set-key";
import { SetPicture } from "./set-picture";
import { forHere } from "./set-print";
import { takenBy } from "./set-rail";
import { looking, type DocketFor } from "./ui";
import type { PrintProps } from "./use-atlas";

/** Enough to see a room from all sides, and to build it from. */
const [VIEWS, EIGHT] = [8, "eight"];

const TITLES: Record<DocketFor["kind"], string> = {
  view: "Paint this view",
  round: `Paint the whole room, from ${EIGHT} places`,
  world: "Build the room, to walk about in",
  lens: "Measure this photograph",
  beyond: "Look past the photograph",
};
const COMES: Record<DocketFor["kind"], string> = {
  view: "One painting comes back, 1280 by 720, that follows the plan.",
  round: `${capital(EIGHT)} paintings come back that agree with one another. The room can then be built from them.`,
  world: "One file comes back, which is kept on this device.",
  lens: "Its lens, its tilt and how far everything in it is come back. Twyne can then ask for views past its edges.",
  beyond:
    "One picture comes back: the same place from where you stand now, made up wherever the photograph does not reach.",
};

/** A depth picture as it will be sent, small. */
const Depth = component$<{ shot: NoSerialize<Shot>; n: number }>((props) => {
  const url = useSignal("");
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const shot = track(() => props.shot);
    if (!shot) return;
    const made = URL.createObjectURL(
      new Blob([shot.depth.png], { type: "image/png" }),
    );
    url.value = made;
    cleanup(() => URL.revokeObjectURL(made));
  });
  return (
    <span class="set-picture">
      {url.value && (
        <img
          src={url.value}
          alt={props.n ? `Depth picture ${props.n}` : "The depth picture"}
          width={FRAME.width}
          height={FRAME.height}
          draggable={false}
        />
      )}
    </span>
  );
});

/** Everything that is about to go to World Labs, before any of it does. */
export const SetDocket = component$<PrintProps>((props) => {
  const { ui, standing } = props;
  const slip = useSignal<HTMLElement>();
  const shots = useSignal<NoSerialize<Shot[]>>();
  /** The words the page gives for what is in view. */
  const given = useSignal("");
  const sending = useSignal(false);
  const trouble = useSignal("");

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    () => {
      slip.value?.focus({ preventScroll: true });
      slip.value?.scrollIntoView({ block: "nearest" });
      void props.ask$();
    },
    { strategy: "document-ready" },
  );

  // What goes is always what is being looked at.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const kind = track(() => ui.docket?.kind);
    track(() => [
      props.version,
      ui.order,
      ui.line,
      ui.under,
      ui.eyes,
      ui.feet,
      ui.turn,
      ui.pitch,
    ]);
    if (!kind || kind === "world" || kind === "lens") return;
    let left = false;
    const wait = setTimeout(async () => {
      const here = looking(props);
      const { print } = underneath(props.press, ui.under);
      const camera = fixed(print)
        ? print.camera
        : here && cameraOf(here.now, ui, FRAME.width, FRAME.height);
      if (!here || !camera) return;
      const from: Camera[] =
        kind === "round" ? viewsRound(here.now.set, VIEWS, FRAME) : [camera];
      const taken: Shot[] = [];
      for (const each of from) {
        const shot = shotOf(here.now.set, each);
        if (shot) taken.push(shot);
        // Each takes a moment, and the page is not to stand still for all of them.
        await new Promise((next) => setTimeout(next));
        if (left) return;
      }
      given.value = captionFor(
        here.stage,
        here.now,
        kind === "round" ? null : (taken[0] ?? null),
      );
      shots.value = noSerialize(taken);
    }, 120);
    cleanup(() => {
      left = true;
      clearTimeout(wait);
    });
  });

  const { docket } = ui;
  const here = looking(props);
  void props.prints;
  if (!docket || !here?.stage.place) return null;
  const { kind } = docket;
  const { stage } = here;
  const painting = kind === "view" || kind === "round";
  const priced = kind === "world" ? (docket.draft ? "draft" : "fine") : kind;
  const price = priceSaid(priced);
  const words = docket.words ?? given.value;
  const key = standing.is === "known" ? standing.access.key : null;
  const views = kind === "world" ? roundOf(props.press, docket.of ?? "") : [];
  const photograph =
    kind === "lens" || kind === "beyond"
      ? underneath(props.press, docket.of ?? null).print
      : undefined;
  const looks: Print[] = painting
    ? (props.press?.shelf.prints.filter(
        (print) =>
          print.placeId === stage.place!.id &&
          (!print.round ||
            roundOf(props.press, print.round)[0]?.id === print.id),
      ) ?? [])
    : [];
  const look = looks.find(({ id }) => id === docket.look);
  const ready =
    kind === "world"
      ? views.length > 1
      : kind === "lens"
        ? !!photograph
        : !!shots.value?.length &&
          !!words.trim() &&
          (kind !== "round" || shots.value.length > 1);
  return (
    <section
      ref={slip}
      class="set-docket"
      data-wordless={painting || kind === "beyond" ? undefined : ""}
      tabIndex={-1}
      aria-label={`${TITLES[kind]}: what goes to World Labs`}
    >
      <header>
        <h3>{TITLES[kind]}</h3>
        <p>
          {COMES[kind]}
          {TAKES[priced] && ` It takes ${TAKES[priced]}.`}
        </p>
      </header>
      <div class="set-docket__goes">
        <h4>What goes</h4>
        <div class="set-docket__pictures">
          <span class="set-lot">
            {painting &&
              shots.value?.map((shot, n) => (
                <Depth
                  key={n}
                  shot={noSerialize(shot)}
                  n={kind === "round" ? n + 1 : 0}
                />
              ))}
          </span>
          <span class="set-lot">
            {views.map((view) => (
              <SetPicture
                key={view.id}
                active={props.active}
                press={props.press}
                file={view.file}
              />
            ))}
          </span>
          {photograph && (
            <SetPicture
              key={photograph.id}
              active={props.active}
              press={props.press}
              file={photograph.file}
            />
          )}
          {look && (
            <SetPicture
              key={`look-${look.id}`}
              class="set-docket__look"
              active={props.active}
              press={props.press}
              file={look.file}
            />
          )}
        </div>
        <p>
          {painting
            ? `How far everything is, ${kind === "round" ? "from each side" : "from here"}, with nobody in it${look ? ", and the picture whose look is kept" : ""}. Of your page, only the words beside this.`
            : kind === "world"
              ? "The paintings and their depths, which World Labs already has. Nothing of your page."
              : kind === "lens"
                ? "The photograph, made smaller, without what the camera wrote in it. Nothing of your page."
                : "The photograph, which World Labs already has, where you stand, and the words beside this."}
        </p>
      </div>
      {(painting || kind === "beyond") && (
        <div class="set-docket__words">
          <label for="set-docket-words">
            <h4>The words that go with it</h4>
          </label>
          <textarea
            id="set-docket-words"
            class="field-input"
            rows={5}
            maxLength={MOST_WORDS}
            value={words}
            onInput$={(_, area) => {
              if (ui.docket) ui.docket = { ...ui.docket, words: area.value };
            }}
          />
          <div class="set-docket__under">
            {docket.words !== null && docket.words !== given.value && (
              <button
                type="button"
                class="set-word-key set-word-key--quiet focus-ring"
                onClick$={() => {
                  if (ui.docket) ui.docket = { ...ui.docket, words: null };
                }}
              >
                back to the page’s own
              </button>
            )}
            {looks.length > 0 && (
              <label class="set-docket__keep">
                keep the look of{" "}
                <select
                  onChange$={(_, select) => {
                    if (ui.docket)
                      ui.docket = { ...ui.docket, look: select.value || null };
                  }}
                >
                  <option value="" selected={!look}>
                    nothing yet painted
                  </option>
                  {looks.map((print) => (
                    <option
                      key={print.id}
                      value={print.id}
                      selected={print.id === look?.id}
                    >
                      {print.from === "photograph"
                        ? "the photograph"
                        : print.round
                          ? "the room from all sides"
                          : `${takenBy(stage, print)}, ${hour(print.clock)}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
      )}
      <div class="set-docket__send">
        <SetKey standing={standing} ask$={props.ask$} />
        <p class="set-note__small">
          {price.long}{" "}
          <a href={RATE_CARD} target="_blank" rel="noreferrer">
            Your rate card
          </a>
          {" · "}
          <a href={PRIVACY_PAGE} target="_blank" rel="noreferrer">
            What World Labs keeps
          </a>
        </p>
        {trouble.value && (
          <p class="set-note__trouble" role="alert">
            {trouble.value}
          </p>
        )}
        <div class="set-docket__keys">
          <button
            type="button"
            class="btn-press"
            data-consequence="provider"
            disabled={!key || !ready || sending.value || props.readOnly}
            onClick$={async () => {
              const { docket } = ui;
              const { press } = props;
              const here = looking(props);
              if (!docket || !press || !here?.stage.place || sending.value)
                return;
              const { print } = underneath(press, ui.under);
              const at = forHere(props.desk, here, ui);
              if (fixed(print)) at.who = print.who;
              const words = (docket.words ?? given.value).trim();
              const taken = shots.value ?? [];
              const look = underneath(press, docket.look).print;
              const photograph = underneath(press, docket.of ?? null).print;
              const camera = cameraOf(here.now, ui, FRAME.width, FRAME.height);
              const job =
                docket.kind === "world"
                  ? worldJob(
                      at,
                      roundOf(noSerialize(press), docket.of ?? ""),
                      !!docket.draft,
                    )
                  : docket.kind === "lens"
                    ? photograph && lensJob(at, photograph)
                    : docket.kind === "beyond"
                      ? photograph &&
                        camera &&
                        beyondJob(at, photograph, framed(camera), words)
                      : paintJob(
                          at,
                          taken.slice(0, mostFollowing(look ? 1 : 0)),
                          words,
                          look ? [look] : [],
                        );
              if (!job) {
                trouble.value =
                  "Something this works from is not on this device any more.";
                return;
              }
              sending.value = true;
              const kept = await press.send(job);
              sending.value = false;
              if (!kept) {
                trouble.value =
                  "There is no room on this device to keep track of the job, so nothing was sent.";
                return;
              }
              if (fixed(print)) stepOut(ui, print.camera);
              ui.under = job.job.id;
              ui.docket = null;
            }}
          >
            Send it
          </button>
          <DestinationTag
            to="provider"
            label="World Labs"
            description="Goes to World Labs, on your own account there, by way of Twyne’s server"
          />
          <b class="set-docket__price">{price.short}</b>
          <button
            type="button"
            class="set-word-key set-word-key--quiet focus-ring"
            onClick$={() => {
              ui.docket = null;
            }}
          >
            Not now
          </button>
        </div>
      </div>
    </section>
  );
});
