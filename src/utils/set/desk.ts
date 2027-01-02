/**
 * One folio's sets, open on the desk. The room, the slip at the line and the
 * plan beside the page all look at the same one, so a chair moved in the room
 * has moved everywhere, and one step back undoes it everywhere.
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import { HOUSE_CHANGED_EVENT, loadHouseState } from "../house-store";
import {
  loadStoryNames,
  saveStoryNames,
  STORY_NAMES_CHANGED,
  storyScopeFor,
  type StoryName,
  type StoryNameKind,
  type StoryNamesChanged,
  type StoryScope,
} from "../story/names";
import {
  newId,
  PERSON_HEIGHT,
  type SetIdea,
  type SetPerson,
  type SetPlace,
  type SetScene,
} from "./model";
import {
  homeOf,
  matchScenes,
  pageScenes,
  wordsFor,
  type PageScene,
} from "./page";
import { dayOnPage } from "./days";
import { clockOnPage, openStage, type Stage } from "./stage";
import type { Units } from "./say";
import { settleSets } from "./settle";
import {
  emptyState,
  loadBenchIdeas,
  loadState,
  onThisDevice,
  saveDifference,
  usedElsewhere,
  type BenchIdeas,
  type SetState,
  type SetStorage,
} from "./store";

export const SET_CHANGED = "twyne:set-changed";
export interface SetChanged {
  scope: StoryScope;
  folioId: string;
}

const UNITS_KEY = "set-units";
const STEPS_BACK = 120;
const RUN_MS = 1200;

export interface Edit {
  places?: SetPlace[];
  people?: SetPerson[];
  ways?: SetState["ways"];
  scenes?: SetScene[];
  gone?: string[];
}

function laid(state: SetState, edit: Edit): SetState {
  const gone = new Set(edit.gone);
  const over = <T extends { id: string }>(
    items: T[],
    changed: T[] = [],
  ): T[] => {
    if (!changed.length && !items.some((item) => gone.has(item.id)))
      return items;
    const next = new Map(changed.map((item) => [item.id, item]));
    const kept = items
      .filter((item) => !gone.has(item.id))
      .map((item) => {
        const replacement = next.get(item.id);
        next.delete(item.id);
        return replacement ?? item;
      });
    return [...kept, ...next.values()];
  };
  return {
    places: over(state.places, edit.places),
    people: over(state.people, edit.people),
    ways: over(state.ways, edit.ways),
    scenes: over(state.scenes, edit.scenes),
  };
}

export class SetDesk {
  state: SetState = emptyState();
  names: StoryName[] = [];
  scope: StoryScope;
  units: Units = "metres";
  pages: PageScene[] = [];
  /** Stagings whose words are not on the page now. */
  loose: SetScene[] = [];
  ready = false;
  /** Set when something could not be kept. */
  trouble: string | null = null;
  version = 0;

  private kept = emptyState();
  private bench: BenchIdeas[] = [];
  private byOrder = new Map<number, SetScene>();
  private fresh = new Map<string, SetScene>();
  private stages = new Map<number, { from: unknown[]; stage: Stage }>();
  private past: { label: string; state: SetState }[] = [];
  private future: { label: string; state: SetState }[] = [];
  private run: { of: string; at: number } | null = null;
  private listeners = new Set<() => void>();
  private writing: Promise<void> = Promise.resolve();
  private opening: Promise<void> | null = null;

  constructor(
    readonly folioId: string,
    private readonly storage: SetStorage = onThisDevice,
  ) {
    this.scope = `folio:${folioId}`;
  }

  listen(listener: () => void): () => void {
    if (!this.listeners.size && typeof window !== "undefined") {
      window.addEventListener(STORY_NAMES_CHANGED, this.namesChanged);
      window.addEventListener(HOUSE_CHANGED_EVENT, this.reopen);
      if (this.ready) this.catchUp();
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size || typeof window === "undefined") return;
      window.removeEventListener(STORY_NAMES_CHANGED, this.namesChanged);
      window.removeEventListener(HOUSE_CHANGED_EVENT, this.reopen);
    };
  }

  private tell(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }

  private namesChanged = (event: Event): void => {
    const { scope, names } = (event as CustomEvent<StoryNamesChanged>).detail;
    if (scope !== this.scope) return;
    this.names = names;
    this.tell();
  };

  /** What changed while nobody was looking: the names, and whose folio it is. */
  private catchUp(): void {
    const { scope } = this;
    void loadStoryNames(scope).then((names) => {
      if (scope !== this.scope) return;
      this.names = names;
      this.tell();
    });
    this.reopen();
  }

  private reopen = (): void => {
    void loadHouseState().then((house) => {
      if (storyScopeFor(house, this.folioId) !== this.scope) void this.again();
    });
  };

  open(): Promise<void> {
    this.opening ??= this.lay();
    return this.opening;
  }

  /** Read it all again, when something else has written to it. */
  again(): Promise<void> {
    this.opening = this.lay();
    return this.opening;
  }

  private async lay(): Promise<void> {
    if (this.ready) {
      await this.save();
      // What could not be written is only here, so it stays in hand.
      if (this.kept !== this.state) return;
    }
    const before = this.state;
    const scope = await settleSets(
      await loadHouseState(),
      this.folioId,
      this.storage,
    );
    const [state, names, bench, units] = await Promise.all([
      loadState(scope, this.folioId, this.storage),
      loadStoryNames(scope),
      loadBenchIdeas(this.folioId, this.storage),
      this.storage.load<Units>(UNITS_KEY),
    ]);
    // Something was moved while this was being read.
    if (this.state !== before) return this.lay();
    this.scope = scope;
    this.state = this.kept = state;
    this.names = names;
    this.bench = bench;
    this.units = units === "feet" ? "feet" : "metres";
    this.past = [];
    this.future = [];
    this.ready = true;
    this.match();
    this.tell();
  }

  /** Take in the manuscript as it stands. Cheap when nothing has changed. */
  read(doc: PmNode): void {
    const pages = pageScenes(doc);
    if (pages === this.pages) return;
    this.pages = pages;
    this.match();
    this.tell();
  }

  private match(): void {
    const { byOrder, loose } = matchScenes(this.pages, this.state.scenes);
    this.byOrder = byOrder;
    this.loose = loose;
  }

  /* ── Reading ──────────────────────────────────────────────────── */

  place(id: string | null): SetPlace | null {
    return this.state.places.find((place) => place.id === id) ?? null;
  }

  /** How many other chapters have a scene set in this place. */
  elsewhere(id: string): Promise<number> {
    return usedElsewhere(this.scope, this.folioId, id, this.storage);
  }

  /** A place kept earlier that this scene names, or is headed by. */
  private placeNamed(page: PageScene): SetPlace | null {
    const text =
      `${page.heading ?? ""}\n${page.lines.map((line) => line.text).join(" ")}`.toLocaleLowerCase();
    let best: { place: SetPlace; at: number } | null = null;
    for (const place of this.state.places) {
      const name = this.names.find((entry) => entry.id === place.nameId);
      for (const form of [
        place.name,
        ...(name ? [name.name, ...name.aliases] : []),
      ]) {
        const at = text.indexOf(form.toLocaleLowerCase().replace(/^the /, ""));
        if (at >= 0 && (!best || at < best.at)) best = { place, at };
      }
    }
    return best?.place ?? null;
  }

  /** The staging of a stretch of the page, or a new one nobody has saved yet. */
  scene(order: number): SetScene | null {
    const kept = this.byOrder.get(order);
    if (kept) return kept;
    const page = this.pages[order];
    if (!page?.lines.length) return null;
    const opening = wordsFor(this.folioId, page.lines[0]);
    const key = `${order}:${opening.quote}`;
    let scene = this.fresh.get(key);
    if (!scene || (scene.placeId === null && this.placeNamed(page))) {
      const place = this.placeNamed(page);
      const before = [...this.byOrder]
        .filter(([at]) => at < order)
        .sort((p, q) => q[0] - p[0])[0]?.[1];
      const day = dayOnPage(
        page.lines.map((line) => line.narration),
        place?.sky.latitude,
      ) ??
        before?.day ?? { month: 6, day: 21 };
      scene = {
        id: scene?.id ?? newId("scene"),
        folioId: this.folioId,
        placeId: place?.id ?? null,
        stateId: null,
        opening,
        order,
        day,
        clock: clockOnPage(page.lines, place, day) ?? 12 * 60,
        noise: "room",
        moments: [],
        left: [],
        ideas: [],
        updatedAt: 0,
      };
      this.fresh.set(key, scene);
    }
    return scene;
  }

  stage(order: number): Stage | null {
    const scene = this.scene(order);
    const page = this.pages[order];
    if (!scene || !page) return null;
    const place = this.place(scene.placeId);
    const from = [
      scene,
      place,
      page,
      this.names,
      this.state.people,
      this.units,
    ];
    const known = this.stages.get(order);
    if (known && known.from.every((part, i) => part === from[i]))
      return known.stage;
    const stage = openStage({
      scene,
      place,
      lines: page.lines,
      names: this.names,
      people: Object.fromEntries(
        this.state.people.map((person) => [person.id, person]),
      ),
      units: this.units,
    });
    this.stages.set(order, { from, stage });
    return stage;
  }

  /** The writer's ideas for a scene, with those kept from the Scene bench. */
  ideas(order: number): SetIdea[] {
    const scene = this.scene(order);
    if (!scene || !this.pages[order]) return [];
    const old = this.bench
      .filter(({ passage }) => homeOf(this.pages, passage) === order)
      .flatMap(({ ideas }) => ideas)
      .filter((idea) => !scene.left.includes(`idea|${idea.id}`));
    return [...scene.ideas, ...old];
  }

  /* ── Changing ─────────────────────────────────────────────────── */

  get canUndo(): string | null {
    return this.past[this.past.length - 1]?.label ?? null;
  }
  get canRedo(): string | null {
    return this.future[this.future.length - 1]?.label ?? null;
  }

  /**
   * Changes of the same `run` that follow each other closely, such as an arrow
   * key held down, are taken back in one step.
   */
  commit(label: string, edit: Edit, run?: string): void {
    const now = Date.now();
    const goesOn =
      !!run &&
      this.run?.of === run &&
      now - this.run.at < RUN_MS &&
      this.past.length > 0;
    this.run = run ? { of: run, at: now } : null;
    if (!goesOn) {
      this.past.push({ label, state: this.state });
      if (this.past.length > STEPS_BACK) this.past.shift();
    }
    this.future = [];
    this.put(laid(this.state, edit));
  }

  /** Tie a place to its entry on the list of names. Not a step to take back. */
  annotate(placeId: string, nameId: string): void {
    const tie = (state: SetState): SetState => ({
      ...state,
      places: state.places.map((place) =>
        place.id === placeId ? { ...place, nameId } : place,
      ),
    });
    this.past = this.past.map((step) => ({ ...step, state: tie(step.state) }));
    this.future = this.future.map((step) => ({
      ...step,
      state: tie(step.state),
    }));
    this.put(tie(this.state));
  }

  undo(): void {
    const step = this.past.pop();
    if (!step) return;
    this.run = null;
    this.future.push({ label: step.label, state: this.state });
    this.put(step.state);
  }

  redo(): void {
    const step = this.future.pop();
    if (!step) return;
    this.run = null;
    this.past.push({ label: step.label, state: this.state });
    this.put(step.state);
  }

  private put(state: SetState): void {
    this.state = state;
    this.match();
    this.tell();
    void this.save();
  }

  /** Write what has not been written. Waits its turn, and says when it fails. */
  save(): Promise<void> {
    this.writing = this.writing.then(async () => {
      const [from, to] = [this.kept, this.state];
      if (from === to) return;
      try {
        await saveDifference(
          this.scope,
          this.folioId,
          from,
          to,
          this.storage,
          this.names,
        );
        this.kept = to;
        if (this.trouble) {
          this.trouble = null;
          this.tell();
        }
        if (typeof window !== "undefined")
          window.dispatchEvent(
            new CustomEvent<SetChanged>(SET_CHANGED, {
              detail: { scope: this.scope, folioId: this.folioId },
            }),
          );
      } catch {
        this.trouble =
          "The set could not be saved on this device. It is still here until you close Twyne.";
        this.tell();
      }
    });
    return this.writing;
  }

  setUnits(units: Units): void {
    this.units = units;
    void this.storage.update(UNITS_KEY, () => units).catch(() => {});
    this.tell();
  }

  person(id: string): SetPerson {
    return (
      this.state.people.find((person) => person.id === id) ?? {
        id,
        height: PERSON_HEIGHT,
      }
    );
  }

  /** Put a name on the story's own list, so every tool knows it. */
  async addName(kind: StoryNameKind, name: string): Promise<string> {
    const known = this.names.find(
      (entry) => entry.kind === kind && entry.name === name,
    );
    if (known) return known.id;
    const entry: StoryName = {
      id: newId(kind),
      kind,
      name,
      aliases: [],
      updatedAt: Date.now(),
    };
    // Read again first: another room may have added to the list since.
    this.names = await saveStoryNames(this.scope, [
      ...(await loadStoryNames(this.scope)),
      entry,
    ]);
    this.tell();
    return entry.id;
  }
}

const desks = new Map<string, SetDesk>();

export function setDesk(folioId: string): SetDesk {
  let desk = desks.get(folioId);
  if (!desk) desks.set(folioId, (desk = new SetDesk(folioId)));
  return desk;
}
