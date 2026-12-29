import { lowCauseway } from "../../utils/story/fixtures/low-causeway";
import type { StoryInput } from "../../utils/story/model";
import type { Shelf } from "../../utils/story/shelf";
import { chapterFromHtml, type ChapterText } from "../../utils/story/text";
import { StoryTable, tell } from "./story-desk";

interface Step {
  say: string;
  shelf: Shelf;
}

/**
 * A finished mystery to look at and take apart. It is kept in memory only, and
 * put away without a trace.
 */
export class ExampleTable extends StoryTable {
  readonly title: string;
  override whole = true;
  private chapters: ChapterText[];
  private done: Step[] = [];
  private undone: Step[] = [];

  constructor() {
    super();
    const { title, chapters, names, file } = lowCauseway();
    this.title = title;
    this.chapters = chapters.map((c) =>
      chapterFromHtml(c.folio, c.title, c.html),
    );
    this.shelf = { file, names };
  }

  input(): StoryInput {
    return { ...this.shelf, chapters: this.chapters };
  }

  async change(
    say: string | null,
    make: (shelf: Shelf) => Partial<Shelf> | null,
  ): Promise<Shelf> {
    const set = make(this.shelf);
    if (!set) return this.shelf;
    if (say !== null) {
      this.done.push({ say, shelf: this.shelf });
      this.undone = [];
    }
    return this.hang({ ...this.shelf, ...set });
  }

  private hang(shelf: Shelf): Shelf {
    this.shelf = shelf;
    this.built = null;
    tell("story");
    return shelf;
  }
  private async step(from: Step[], to: Step[]) {
    const last = from.pop();
    if (!last) return;
    to.push({ say: last.say, shelf: this.shelf });
    this.hang(last.shelf);
  }
  undo() {
    return this.step(this.done, this.undone);
  }
  redo() {
    return this.step(this.undone, this.done);
  }
  steps() {
    return {
      undo: this.done[this.done.length - 1]?.say,
      redo: this.undone[this.undone.length - 1]?.say,
    };
  }

  /* It has no manuscript to light, or to go back to. */
  light() {}
  goTo() {
    return null;
  }
  select() {}
  async readAll() {}
}
