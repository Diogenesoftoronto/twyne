/**
 * What a reader has in mind: pictures made from the words alone, without the
 * plan, and any picture read back against the page. The image model is the
 * writer's own, or Twyne's, as chosen in Settings.
 *
 * Pictures are kept where the old Scene bench kept them, so the ones made
 * there are here as well.
 */
import type { ConvexClient } from "convex/browser";
import type { AiSettings } from "../../types";
import type { AppError } from "../../types/application-errors";
import type {
  ScenePassage,
  ScenePicture,
  ScenePictureMode,
  SceneProposal,
  SceneReading,
  SceneReadingItem,
} from "../scene-bench";
import type { SetIdea } from "./model";
import { homeOf, type PageLine, type PageScene } from "./page";
import { onThisDevice, type SetStorage } from "./store";

const KEPT = "scene-bench:picture:";
const MODES: readonly ScenePictureMode[] = ["literal", "imagined"];

/** As much as one picture is made from, and as much as one is read against. */
export const MOST_DRAWN = 3_000;
export const MOST_READ = 12_000;

/** Sentences as they are written, paragraph by paragraph. */
const written = (lines: readonly PageLine[]): string =>
  lines.reduce(
    (text, line, i) =>
      i
        ? `${text}${line.block === lines[i - 1].block ? " " : "\n\n"}${line.text}`
        : line.text,
    "",
  );

/** The scene as far as this line: whole sentences, and the nearest that fit. */
export function soFar(
  folioId: string,
  { lines }: Pick<PageScene, "lines">,
  line: number,
  most = MOST_DRAWN,
): ScenePassage {
  const last = Math.max(0, Math.min(line, lines.length - 1));
  let first = last;
  while (first > 0 && written(lines.slice(first - 1, last + 1)).length <= most)
    first--;
  return {
    id: folioId,
    text: written(lines.slice(first, last + 1)).slice(0, most),
    sourceOffset: Math.max(0, lines[first]?.from ?? 0),
  };
}

/** The whole scene, or as much of it around this line as can be read at once. */
export function around(
  folioId: string,
  scene: Pick<PageScene, "lines">,
  line: number,
): ScenePassage {
  const { lines } = scene;
  let last = Math.max(0, Math.min(line, lines.length - 1));
  while (
    last < lines.length - 1 &&
    written(lines.slice(line, last + 2)).length <= MOST_READ / 2
  )
    last++;
  return soFar(folioId, scene, last, MOST_READ);
}

/** The line these words of the page are on now, or null when they are gone. */
export function lineOf(
  lines: readonly PageLine[],
  words: string,
): number | null {
  const text = words.trim();
  if (!text) return null;
  return (
    (
      lines.find((line) => line.text.includes(text)) ??
      lines.find((line) => text.includes(line.text.trim()))
    )?.n ?? null
  );
}

/** Whether these words are still on the page just as they were. */
export function stands(
  scene: Pick<PageScene, "lines">,
  passage: string,
): boolean {
  const flat = (text: string) => text.replace(/\s+/g, " ").trim();
  return flat(written(scene.lines)).includes(flat(passage));
}

export type ReadAs = SceneReadingItem["status"];

/** One question at a time, to one image model. */
export interface Model {
  draw: (
    passage: ScenePassage,
    mode: ScenePictureMode,
    ideas: readonly SetIdea[],
  ) => Promise<ScenePicture>;
  read: (picture: ScenePicture) => Promise<SceneReading | null>;
}

/** The model that is chosen in Settings. */
export const chosenModel = (
  settings: AiSettings,
  client: ConvexClient | null,
): Model => ({
  draw: async (passage, mode, ideas) =>
    (await import("../scene-media")).generateScenePicture({
      passage,
      mode,
      proposals: ideas.map(({ sense, text }) => ({
        dimension: sense as SceneProposal["dimension"],
        text,
        origin: "writer" as const,
      })),
      settings,
      client,
    }),
  read: async (picture) =>
    (await import("../scene-media")).readScenePicture(
      picture,
      settings,
      client,
    ),
});

export interface Imagined {
  /** The key it is kept under. */
  id: string;
  picture: ScenePicture;
}

/** What went wrong, in words that can be shown. The provider's own never are. */
async function said(error: unknown, operation: string): Promise<AppError> {
  const { normalizeApplicationError } = await import("../application-errors");
  return normalizeApplicationError(error, {
    source: "provider",
    metadata: { feature: "scene-image", operation },
  });
}

const bytesOf = (base64: string): Uint8Array => {
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

export async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let raw = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(raw);
}

export class Reader {
  made: Imagined[] = [];
  /** What the model is busy with: a new picture, or reading the one with this id. */
  busy: { with: string | null; since: number } | null = null;
  trouble: { with: string | null; says: string } | null = null;

  /** Pictures there was no room for. They are only here. */
  private loose = new Set<string>();
  private listeners = new Set<() => void>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    readonly folioId: string,
    private readonly storage: SetStorage = onThisDevice,
  ) {}

  listen(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /** One thing at a time, so that nothing is read while it is being written. */
  private turn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.last.then(work, work);
    this.last = next.catch(() => undefined);
    return next;
  }

  /** Read again each time: the live world beside the page may have added one. */
  load(): Promise<void> {
    return this.turn(async () => {
      const kept = await Promise.all(
        MODES.map((mode) =>
          this.storage.list<ScenePicture>(`${KEPT}${mode}:${this.folioId}:`),
        ),
      );
      this.made = [
        ...this.made.filter(({ id }) => this.loose.has(id)),
        ...kept
          .flat()
          .filter(
            ({ key, value }) =>
              !this.loose.has(key) &&
              typeof value?.passage?.text === "string" &&
              typeof value.base64 === "string" &&
              /^image\/[\w.+-]+$/.test(value.mediaType),
          )
          .map(({ key, value }) => ({ id: key, picture: value })),
      ].sort((a, b) => a.picture.createdAt - b.picture.createdAt);
      this.tell();
    }).catch(() => undefined);
  }

  /** The pictures whose words are, or were, in this scene. */
  of(pages: readonly PageScene[], order: number): Imagined[] {
    return this.made.filter(
      ({ picture }) => homeOf(pages, picture.passage.text) === order,
    );
  }

  find(id: string | null): Imagined | undefined {
    return id ? this.made.find((one) => one.id === id) : undefined;
  }

  /** As a file, for showing it and for saving it. */
  async picture(id: string): Promise<Blob | null> {
    const found = this.find(id)?.picture;
    return found
      ? new Blob([bytesOf(found.base64)], { type: found.mediaType })
      : null;
  }

  private async keep(picture: ScenePicture): Promise<string> {
    const { scenePassageKey } = await import("../scene-bench");
    const id = `${KEPT}${picture.mode}:${scenePassageKey(picture.passage)}`;
    this.made = [...this.made.filter((one) => one.id !== id), { id, picture }];
    this.loose.add(id);
    this.tell();
    await this.turn(() => this.storage.update<ScenePicture>(id, () => picture));
    this.loose.delete(id);
    return id;
  }

  /** A picture that was made elsewhere. False when there was no room for it. */
  take(picture: ScenePicture): Promise<boolean> {
    return this.keep(picture).then(
      () => true,
      () => false,
    );
  }

  /** Something asked of the model. Null when it came to nothing. */
  private async ask<T>(
    id: string | null,
    operation: string,
    work: () => Promise<T>,
  ): Promise<T | null> {
    if (this.busy) return null;
    this.busy = { with: id, since: Date.now() };
    this.trouble = null;
    this.tell();
    try {
      return await work();
    } catch (error) {
      this.trouble = { with: id, says: (await said(error, operation)).message };
      return null;
    } finally {
      this.busy = null;
      this.tell();
    }
  }

  /** A picture from the words alone. It is kept before it is read against them. */
  async draw(
    by: Model,
    passage: ScenePassage,
    mode: ScenePictureMode,
    ideas: readonly SetIdea[],
  ): Promise<string | null> {
    const picture = await this.ask(null, "generate", () =>
      by.draw(passage, mode, mode === "imagined" ? ideas : []),
    );
    if (!picture) return null;
    let id: string;
    try {
      id = await this.keep(picture);
    } catch {
      id = this.made.at(-1)!.id;
      this.trouble = {
        with: id,
        says: "There is no room on this device to keep this picture. Save it as a file before you leave.",
      };
      this.tell();
      return id;
    }
    void this.readMade(by, id);
    return id;
  }

  async readMade(by: Model, id: string): Promise<void> {
    const picture = this.find(id)?.picture;
    if (!picture) return;
    const reading = await this.read(by, id, picture);
    if (reading && this.find(id))
      await this.keep({ ...picture, reading }).catch(() => undefined);
  }

  /** What a picture has from the page, what it made up, and what it got wrong. */
  async read(
    by: Model,
    id: string,
    picture: ScenePicture,
  ): Promise<SceneReading | null> {
    const reading = await this.ask(id, "read", () => by.read(picture));
    if (!reading && !this.trouble && !this.busy) {
      this.trouble = {
        with: id,
        says: "No answer came back that could be used. The picture is still here, and can be read again.",
      };
      this.tell();
    }
    return reading;
  }

  async remove(id: string): Promise<void> {
    await this.turn(() => this.storage.update(id, () => null));
    this.loose.delete(id);
    this.made = this.made.filter((one) => one.id !== id);
    this.tell();
  }
}

const readers = new Map<string, Reader>();

/** One for a manuscript, so that leaving the room does not lose what is asked. */
export function readerFor(folioId: string): Reader {
  const found = readers.get(folioId) ?? new Reader(folioId);
  readers.set(folioId, found);
  return found;
}
