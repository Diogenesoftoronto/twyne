import {
  $,
  component$,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  type QRL,
} from "@qwik.dev/core";
import { downloadBlob } from "../../utils/download-blob";
import type { SceneReading } from "../../utils/scene-bench";
import { reduced } from "../../utils/set/atlas/photograph";
import type { Press } from "../../utils/set/atlas/press";
import {
  photographAt,
  type For,
  type Job,
  type Print,
  type World,
} from "../../utils/set/atlas/prints";
import { moved, shapeOf } from "../../utils/set/atlas/shot";
import {
  FAULTS,
  jobSaid,
  priceSaid,
  RATE_CARD,
  stepSaid,
  TAKES,
} from "../../utils/set/atlas/terms";
import type { SetDesk } from "../../utils/set/desk";
import { capital, hour, lasting, measure } from "../../utils/set/say";
import type { Now, Stage } from "../../utils/set/stage";
import { stands, type Imagined } from "../../utils/set/reader";
import { EYE_FOV } from "../../utils/set/view";
import { cameraOf, lastLook, roundOf, stepOut, underneath } from "./eyes";
import { SetPicture } from "./set-picture";
import { pick } from "./set-rail";
import { SetReading } from "./set-reading";
import { LIVE, looking, type AskFor, type SetUi } from "./ui";
import type { PrintProps, Standing } from "./use-atlas";
import { handedOn, type ReadProps } from "./use-reader";

/** Where and when a picture is of, as things stand. */
export function forHere(
  desk: NoSerialize<SetDesk>,
  { stage, now }: { stage: Stage; now: Now },
  ui: Pick<SetUi, "eyes" | "feet">,
): For {
  return {
    scope: desk!.scope,
    placeId: stage.place!.id,
    stateId: stage.scene.stateId,
    who: ui.feet ? null : ui.eyes,
    clock: now.clock,
    day: stage.scene.day,
  };
}

const MEGABYTE = 1024 * 1024;
const size = (bytes: number) =>
  bytes < MEGABYTE / 10
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / MEGABYTE).toFixed(1)} MB`;

const fileName = (stage: Stage, what: string, ending: string) =>
  `${[stage.place?.name ?? "place", what]
    .join(" ")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")}.${ending}`;

const ENDINGS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/png": "png",
};

const SaveFile = component$<{
  press?: NoSerialize<Pick<Press, "picture">>;
  file: string;
  /** Without its ending, which the file knows best. */
  name: string;
  ending?: string;
  label: string;
}>((props) => {
  const gone = useSignal(false);
  return (
    <button
      type="button"
      class="set-word-key set-word-key--quiet focus-ring"
      data-consequence="local"
      onClick$={async () => {
        const blob = await props.press?.picture(props.file);
        gone.value = !blob;
        if (!blob) return;
        downloadBlob(
          blob,
          `${props.name}.${props.ending ?? ENDINGS[blob.type] ?? "png"}`,
        );
      }}
    >
      {gone.value ? "It is not on this device any more" : props.label}
    </button>
  );
});

/** Once to be asked, once more to be sure. */
const ThrowAway = component$<{
  what: string;
  /** Whether anybody else has it as well. */
  title?: string;
  onThrow$: QRL<() => unknown>;
}>((props) => {
  const sure = useSignal(false);
  return (
    <button
      type="button"
      class="set-word-key set-word-key--quiet focus-ring"
      data-consequence="erase"
      title={
        props.title ?? "It goes from this device. World Labs keeps its own copy"
      }
      onBlur$={() => {
        sure.value = false;
      }}
      onClick$={async () => {
        if (sure.value) await props.onThrow$();
        else sure.value = true;
      }}
    >
      {sure.value ? "Yes, throw it away for good" : `Throw ${props.what} away`}
    </button>
  );
});

/** How long it has been, ticking only while it can be seen. */
const Since = component$<{ at: number; active: boolean }>((props) => {
  const seconds = useSignal(0);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const at = track(() => props.at);
    if (!track(() => props.active)) return;
    const tell = () => {
      seconds.value = Math.max(0, (Date.now() - at) / 1000);
    };
    tell();
    const tick = setInterval(tell, 1000);
    cleanup(() => clearInterval(tick));
  });
  return <span>{lasting(seconds.value)}</span>;
});

/** Whether a picture is being read, and what came of it the last time. */
const ReadBack = component$<
  ReadProps & { id: string; reading?: SceneReading | null; page: string }
>((props) => {
  void props.readings;
  const { reader, reading, id } = props;
  const page = props.desk?.pages[props.ui.order];
  const reading_ = reader?.busy?.with === id;
  const trouble = reader?.trouble?.with === id ? reader.trouble.says : "";
  return (
    <>
      {reading_ ? (
        <p role="status" class="set-note__small">
          It is being read against the page…
        </p>
      ) : trouble ? (
        <p class="set-note__trouble" role="alert">
          {trouble}
        </p>
      ) : null}
      {reading && page && !stands(page, props.page) && (
        <p class="set-note__changed">
          The words have changed since it was read.
        </p>
      )}
      {reading && (
        <SetReading
          desk={props.desk}
          version={props.version}
          ui={props.ui}
          trial={props.trial}
          readOnly={props.readOnly}
          reading={reading}
        />
      )}
    </>
  );
});

const ReadKey = component$<{ ui: SetUi; ask: AskFor; again: boolean }>(
  ({ ui, ask, again }) => (
    <button
      type="button"
      class="set-word-key focus-ring"
      title="What the picture has from your words, what it made up, and what goes against them"
      onClick$={() => {
        ui.asking = ask;
      }}
    >
      {again ? "Read it again…" : "Read it against the page…"}
    </button>
  ),
);

/** A picture from the words alone, and what it had to make up. */
const ImaginedNote = component$<ReadProps & { imagined: Imagined }>((props) => {
  const { ui, imagined } = props;
  void props.readings;
  const { id, picture } = imagined;
  const here = looking(props);
  if (!here) return null;
  return (
    <div class="set-note">
      <p>
        <b>
          {picture.mode === "literal"
            ? "Only what is written."
            : "As a reader fills it in."}
        </b>{" "}
        <q>{picture.passage.text}</q>
      </p>
      <div class="set-note__keys">
        {!props.readOnly && (
          <>
            <ReadKey
              ui={ui}
              ask={{ what: "reading", mode: picture.mode, of: id }}
              again={!!picture.reading}
            />
            <button
              type="button"
              class="set-word-key focus-ring"
              onClick$={() => {
                ui.asking = { what: "picture", mode: picture.mode, of: null };
              }}
            >
              Make another…
            </button>
          </>
        )}
        <SaveFile
          press={props.reader}
          file={id}
          name={fileName(here.stage, "from the words", "").slice(0, -1)}
          label="Save the picture"
        />
        <ThrowAway
          what="it"
          title="It goes from this device"
          onThrow$={async () => {
            ui.under = null;
            await props.reader?.remove(id);
          }}
        />
      </div>
      <ReadBack
        {...handedOn(props)}
        id={id}
        reading={picture.reading}
        page={picture.passage.text}
      />
    </div>
  );
});

/** The drawing itself: what can be done from here. */
const DrawingNote = component$<ReadProps>((props) => {
  const { ui } = props;
  const trouble = useSignal("");
  const known = props.standing.is === "known" ? props.standing.access : null;
  void props.readings;
  const busy = props.reader?.busy;
  const failed =
    props.reader?.trouble?.with === null ? props.reader.trouble.says : "";
  return (
    <div class="set-note">
      <div class="set-note__keys">
        <button
          type="button"
          class="set-word-key focus-ring"
          title="Atlas, by World Labs, paints what is drawn here. You see everything that goes before it does"
          onClick$={() => {
            const here = looking(props);
            ui.docket = {
              kind: "view",
              words: null,
              look: here && lastLook(props.press, here.stage),
            };
          }}
        >
          Paint this view…
        </button>
        <button
          type="button"
          class="set-word-key focus-ring"
          title="Eight views that agree with one another. A room to walk about in can be built from them"
          onClick$={() => {
            const here = looking(props);
            ui.docket = {
              kind: "round",
              words: null,
              look: here && lastLook(props.press, here.stage),
            };
          }}
        >
          Paint the whole room…
        </button>
        <label class="set-word-key set-bring" data-consequence="local">
          Bring a photograph…
          <input
            type="file"
            accept="image/*"
            class="sr-only"
            onChange$={async (_, input) => {
              const file = input.files?.[0];
              input.value = "";
              const here = looking(props);
              const from = here && cameraOf(here.now, ui, 16, 9);
              if (!file || !here || !from || !props.press) return;
              const small = await reduced(file);
              if (!small) {
                trouble.value =
                  "This browser cannot open that picture. Saved as a JPEG or a PNG, it can.";
                return;
              }
              const print = photographAt(
                forHere(props.desk, here, ui),
                from,
                small,
              );
              if (await props.press.pin(print, small.blob))
                pick(ui, props.press, print.id);
              else trouble.value = "There is no room for it on this device.";
            }}
          />
        </label>
        <button
          type="button"
          class="set-word-key set-word-key--quiet focus-ring set-note__last"
          onClick$={() => {
            ui.keying = true;
            void props.ask$();
          }}
        >
          {known?.key
            ? `World Labs key ····${known.key.lastFour}`
            : "World Labs key"}
        </button>
      </div>
      {trouble.value && (
        <p class="set-note__trouble" role="alert">
          {trouble.value}
        </p>
      )}
      <p class="set-note__small">
        The drawing is yours, and free. Paintings are made by World Labs’ Atlas
        on an account of your own there, and only when you send for one.
      </p>
      <div class="set-note__keys set-note__keys--other">
        <span>Or without the plan:</span>
        <button
          type="button"
          class="set-word-key focus-ring"
          disabled={!!busy}
          title="What a reader may have in mind by this sentence. It is then read against the page"
          onClick$={() => {
            ui.asking = { what: "picture", mode: "literal", of: null };
          }}
        >
          A picture from the words alone…
        </button>
        <button
          type="button"
          class="set-word-key focus-ring"
          title="A moving picture that is made as you walk in it, for as long as you stay"
          onClick$={() => {
            ui.under = LIVE;
          }}
        >
          A live world…
        </button>
      </div>
      {busy?.with === null ? (
        <p role="status">
          A picture is being made from the words,{" "}
          <Since at={busy.since} active={props.active} /> so far.
        </p>
      ) : failed ? (
        <p class="set-note__trouble" role="alert">
          {failed}
        </p>
      ) : null}
    </div>
  );
});

const PaintedNote = component$<ReadProps & { print: Print }>((props) => {
  const { ui, print } = props;
  const here = looking(props);
  if (!here) return null;
  const { stage, now } = here;
  const changed =
    !!print.shape && moved(print.shape, shapeOf(now.set, print.camera));
  const who = print.who && stage.called(print.who);
  return (
    <div class="set-note">
      <p>
        <b>
          {print.from === "beyond"
            ? "Past the photograph"
            : who
              ? `What ${who} sees`
              : "Seen on foot"}
          , {hour(print.clock)}.
        </b>{" "}
        <q>{print.words}</q>
      </p>
      {changed && (
        <p class="set-note__changed">
          The plan has changed in this view since it was painted.
        </p>
      )}
      <div class="set-note__keys">
        {print.from === "plan" && !props.readOnly && (
          <button
            type="button"
            class="set-word-key focus-ring"
            onClick$={() => {
              ui.docket = {
                kind: "view",
                words: print.words,
                look: changed ? print.id : null,
              };
            }}
          >
            {changed ? "Paint it as it is now…" : "Paint it again…"}
          </button>
        )}
        {!props.readOnly && (
          <ReadKey
            ui={ui}
            ask={{ what: "reading", mode: "imagined", of: print.id }}
            again={!!print.reading}
          />
        )}
        <SaveFile
          press={props.press}
          file={print.file}
          name={fileName(stage, who ?? "view", "").slice(0, -1)}
          label="Save the picture"
        />
        <ThrowAway
          what="it"
          onThrow$={async () => {
            stepOut(ui, print.camera);
            await props.press?.remove([print.id]);
          }}
        />
      </div>
      <ReadBack
        {...handedOn(props)}
        id={print.id}
        reading={print.reading}
        page={print.reading?.page ?? ""}
      />
    </div>
  );
});

const RoundNote = component$<PrintProps & { print: Print }>((props) => {
  const { ui, print } = props;
  const here = looking(props);
  if (!here) return null;
  const all = roundOf(props.press, print.round!);
  const changed = all.some(
    (one) => one.shape && moved(one.shape, shapeOf(here.now.set, one.camera)),
  );
  const whole = all.filter((one) => one.held).length > 1;
  return (
    <div class="set-note">
      <div class="set-roll" role="group" aria-label="The room from all sides">
        {all.map((one, i) => (
          <button
            key={one.id}
            type="button"
            class="set-roll__one focus-ring"
            aria-pressed={one.id === print.id}
            aria-label={`View ${i + 1} of ${all.length}`}
            onClick$={() => {
              ui.under = one.id;
            }}
          >
            <SetPicture
              active={props.active}
              press={props.press}
              file={one.file}
            />
          </button>
        ))}
      </div>
      {changed && (
        <p class="set-note__changed">
          The plan has changed since the room was painted.
        </p>
      )}
      <div class="set-note__keys">
        {whole && !props.readOnly && (
          <>
            <button
              type="button"
              class="set-word-key focus-ring"
              title={`To walk about in. ${capital(TAKES.draft!)}`}
              onClick$={() => {
                ui.docket = {
                  kind: "world",
                  of: print.round!,
                  draft: true,
                  words: null,
                  look: null,
                };
              }}
            >
              Build a draft of it, {priceSaid("draft").short}…
            </button>
            <button
              type="button"
              class="set-word-key focus-ring"
              title={`To walk about in. ${capital(TAKES.fine!)}`}
              onClick$={() => {
                ui.docket = {
                  kind: "world",
                  of: print.round!,
                  draft: false,
                  words: null,
                  look: null,
                };
              }}
            >
              Build a fine one, {priceSaid("fine").short}…
            </button>
          </>
        )}
        <SaveFile
          press={props.press}
          file={print.file}
          name={fileName(here.stage, "view", "").slice(0, -1)}
          label="Save this one"
        />
        <ThrowAway
          what="all of them"
          onThrow$={async () => {
            stepOut(ui, print.camera);
            await props.press?.remove(all.map(({ id }) => id));
          }}
        />
      </div>
    </div>
  );
});

const WorldNote = component$<PrintProps & { world: World }>((props) => {
  const { ui, world } = props;
  const here = looking(props);
  if (!here) return null;
  const changed = world.taken.some(
    ({ shape, camera }) => shape && moved(shape, shapeOf(here.now.set, camera)),
  );
  const again =
    world.draft &&
    !props.readOnly &&
    roundOf(props.press, world.round).filter((one) => one.held).length > 1;
  return (
    <div class="set-note">
      <p>
        <b>
          {world.draft ? "A draft of the room" : "The room"}, built from{" "}
          {world.taken.length} views.
        </b>{" "}
        Walk about in it with the arrow keys or the feet above, and drag to look
        round.
      </p>
      {changed && (
        <p class="set-note__changed">
          The plan has changed since it was built.
        </p>
      )}
      <div class="set-note__keys">
        {again && (
          <button
            type="button"
            class="set-word-key focus-ring"
            title={`From the same views. ${capital(TAKES.fine!)}`}
            onClick$={() => {
              ui.docket = {
                kind: "world",
                of: world.round,
                draft: false,
                words: null,
                look: null,
              };
            }}
          >
            Build the fine one, {priceSaid("fine").short}…
          </button>
        )}
        <SaveFile
          press={props.press}
          file={world.file}
          name={fileName(here.stage, "room", "").slice(0, -1)}
          ending="spz"
          label={`Save the file, ${size(world.bytes)}`}
        />
        <ThrowAway
          what="it"
          onThrow$={async () => {
            ui.under = null;
            await props.press?.remove([world.id]);
          }}
        />
      </div>
    </div>
  );
});

const PhotographNote = component$<PrintProps & { print: Print }>((props) => {
  const { ui, print } = props;
  // Where it is stood from is where it was taken, for as long as it is up.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const [feet, pitch] = [track(() => ui.feet), track(() => ui.pitch)];
    if (!feet || ui.under !== print.id) return;
    const wait = setTimeout(() => {
      const { camera } = props.print;
      const now = {
        ...camera,
        at: { ...feet.at, z: feet.up },
        heading: feet.heading,
        pitch,
        fov: feet.lens ?? camera.fov,
      };
      if (JSON.stringify(now) !== JSON.stringify(camera))
        void props.press?.alterPrint(print.id, { camera: now });
    }, 500);
    cleanup(() => clearTimeout(wait));
  });
  const here = looking(props);
  const { feet } = ui;
  if (!here) return null;
  return (
    <div class="set-note">
      <p>
        <b>Find where it was taken.</b> Walk and turn until the lines of the
        plan lie on the photograph.
      </p>
      {feet && (
        <div class="set-note__ranges">
          <label>
            <span>Lens</span>
            <input
              type="range"
              min={12}
              max={100}
              step={0.5}
              value={feet.lens ?? EYE_FOV}
              aria-valuetext={`${Math.round(feet.lens ?? EYE_FOV)} degrees from top to bottom`}
              onInput$={(_, input) => {
                ui.feet = { ...ui.feet!, lens: Number(input.value) };
              }}
            />
          </label>
          <label>
            <span>Held at</span>
            <input
              type="range"
              min={0.2}
              max={4}
              step={0.05}
              value={feet.up}
              aria-valuetext={measure(feet.up, here.stage.units)}
              onInput$={(_, input) => {
                ui.feet = { ...ui.feet!, up: Number(input.value) };
              }}
            />
            <small>{measure(feet.up, here.stage.units)}</small>
          </label>
        </div>
      )}
      <div class="set-note__keys">
        {!props.readOnly && (
          <button
            type="button"
            class="set-word-key focus-ring"
            title={
              print.held
                ? "Go anywhere on the plan and see the real place from there"
                : "World Labs works out its lens, its tilt and how far everything in it is"
            }
            onClick$={() => {
              ui.docket = {
                kind: print.held ? "beyond" : "lens",
                of: print.id,
                words: null,
                look: null,
              };
            }}
          >
            {print.held ? "Look past its edges…" : "Have it measured…"}
          </button>
        )}
        <SaveFile
          press={props.press}
          file={print.file}
          name={fileName(here.stage, "photograph", "").slice(0, -1)}
          label="Save the picture"
        />
        <ThrowAway
          what="it"
          onThrow$={async () => {
            stepOut(ui, print.camera);
            await props.press?.remove([print.id]);
          }}
        />
      </div>
    </div>
  );
});

const goesOn = (standing: Standing) =>
  standing.is === "known" && !!standing.access.key;

const JobNote = component$<PrintProps & { job: Job }>((props) => {
  const { ui, job, press, standing } = props;
  const stuck =
    job.fault ??
    (standing.is === "signed-out"
      ? "signed-out"
      : standing.is === "known" && !standing.access.key
        ? "no-key"
        : null);
  const { says, next } = stuck ? FAULTS[stuck] : { says: "", next: null };
  const priced =
    job.kind === "world" ? (job.draft ? "draft" : "fine") : job.kind;
  const again = $(() => void press?.again(job.id));
  return (
    <div class="set-note" data-stuck={stuck ? "" : undefined}>
      <p role="status">
        <b>{jobSaid(job)}.</b>{" "}
        {stuck ? says : `${stepSaid(job, press?.strain.get(job.id))}.`}
      </p>
      {!stuck && (
        <p class="set-note__small">
          <Since at={job.askedAt} active={props.active} /> so far.
          {TAKES[priced] && ` World Labs says it takes ${TAKES[priced]}.`} You
          can leave: it goes on there, and is brought home when you are back.
        </p>
      )}
      {next === "anew" && (
        <p class="set-note__small">
          Sent again, it is a new job. {priceSaid(priced).long}
        </p>
      )}
      <div class="set-note__keys">
        {(next === "key" || stuck === "no-key") && (
          <button
            type="button"
            class="set-word-key focus-ring"
            onClick$={() => {
              ui.keying = true;
            }}
          >
            Put in a key…
          </button>
        )}
        {next === "sign-in" && (
          <a class="set-word-key focus-ring" href="/account/">
            Sign in
          </a>
        )}
        {next === "account" && (
          <a
            class="set-word-key focus-ring"
            href={RATE_CARD}
            target="_blank"
            rel="noreferrer"
          >
            Open your account there
          </a>
        )}
        {next === "words" && (
          <button
            type="button"
            class="set-word-key focus-ring"
            onClick$={async () => {
              const [taken] = job.taken;
              if (job.kind === "view" && taken) stepOut(ui, taken.camera);
              ui.under = job.kind === "beyond" ? job.of : null;
              ui.docket = {
                kind: job.kind,
                of: job.of ?? undefined,
                words: job.words,
                look: null,
              };
              await press?.drop(job.id);
            }}
          >
            Change the words…
          </button>
        )}
        {job.fault && next !== "anew" && next !== "words" && next && (
          <button
            type="button"
            class="set-word-key focus-ring"
            data-consequence="provider"
            disabled={!goesOn(standing)}
            onClick$={again}
          >
            Go on with it
          </button>
        )}
        {next === "anew" && (
          <button
            type="button"
            class="set-word-key focus-ring"
            data-consequence="provider"
            disabled={!goesOn(standing)}
            onClick$={() => void press?.anew(job.id)}
          >
            Send it again, {priceSaid(priced).short}
          </button>
        )}
        <button
          type="button"
          class="set-word-key set-word-key--quiet focus-ring"
          disabled={!!job.stopKey && !job.fault}
          title={
            job.fault
              ? undefined
              : "World Labs may already have done the work, and charge for it"
          }
          onClick$={async () => {
            if (job.fault || !job.sentAt) ui.under = null;
            await press?.stop(job.id);
          }}
        >
          {job.fault ? "Let it go" : job.stopKey ? "Stopping…" : "Stop"}
        </button>
      </div>
    </div>
  );
});

/** What the picked print is, and what can be done with it. */
export const SetPrintNote = component$<ReadProps>((props) => {
  void props.prints;
  void props.readings;
  const { print, world } = underneath(props.press, props.ui.under);
  const job = props.press?.shelf.jobs.find(({ id }) => id === props.ui.under);
  const imagined = props.reader?.find(props.ui.under);
  const part = handedOn(props);
  return (
    <>
      {imagined ? (
        <ImaginedNote key={imagined.id} {...part} imagined={imagined} />
      ) : job ? (
        <JobNote key={job.id} {...part} job={job} />
      ) : world ? (
        <WorldNote key={world.id} {...part} world={world} />
      ) : print?.round ? (
        <RoundNote key={print.round} {...part} print={print} />
      ) : print?.from === "photograph" ? (
        <PhotographNote key={print.id} {...part} print={print} />
      ) : print ? (
        <PaintedNote key={print.id} {...part} print={print} />
      ) : (
        !props.readOnly && <DrawingNote key="drawing" {...part} />
      )}
    </>
  );
});
