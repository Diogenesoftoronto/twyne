/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
const modules =
  typeof import.meta.glob === "function" ? import.meta.glob("./**/*.ts") : {};
test.skipIf(!Object.keys(modules).length)(
  "three accounts release only the approved revision with current house rules and styling",
  async () => {
    const t = convexTest(schema, modules);
    const [author, editor, publisher, other] = [
      "author",
      "editor",
      "publisher",
      "other",
    ].map((handle) => t.withIdentity({ tokenIdentifier: "test|" + handle }));
    for (const [i, user] of [author, editor, publisher].entries())
      await user.mutation(api.profiles.claimHandle, {
        handle: ["writera", "editora", "publishera"][i],
      });
    const style = {
      theme: "linen" as const,
      required: ["reed bed"],
      banned: ["swamp"],
    };
    await author.mutation(api.published.saveStyle, style);
    const base = {
      folioId: "manuscript",
      title: "Field report",
      editor: "editora",
      publisher: "publishera",
    };
    await expect(
      author.mutation(api.published.submitReview, {
        ...base,
        content: "swamp",
      }),
    ).rejects.toThrow(/Missing required term/);
    const content = "<p>The <b>reed</b> bed beside the marsh.</p>";
    const id = await author.mutation(api.published.submitReview, {
      ...base,
      content,
    });
    expect(
      (
        await editor.query(api.published.reviewPage, {
          role: "editor",
          paginationOpts: { cursor: null, numItems: 25 },
        })
      ).page[0]._id,
    ).toBe(id);
    await expect(
      other.query(api.published.readReview, { id }),
    ).rejects.toThrow();
    const outgoing = { folioId: base.folioId, title: base.title, content };
    await expect(
      author.query(api.published.checkExternalRelease, outgoing),
    ).rejects.toThrow(/Release this revision/);
    expect(
      await author.query(api.published.checkManuscript, {
        title: "A",
        content: "<p>SWAMP</p>",
      }),
    ).toEqual(["Missing required term: reed bed", "Banned phrase: swamp"]);
    const decide = {
      id,
      revision: 1,
      note: "",
      decision: "published" as const,
    };
    await expect(
      publisher.mutation(api.published.decideReview, decide),
    ).rejects.toThrow();
    await editor.mutation(api.published.decideReview, {
      ...decide,
      decision: "changes requested",
      note: "Name the plant.",
    });
    await author.mutation(api.published.submitReview, { ...base, content });
    await expect(
      editor.mutation(api.published.decideReview, {
        ...decide,
        decision: "approved",
      }),
    ).rejects.toThrow(/revision/);
    expect(
      (await editor.query(api.published.readReview, { id })).text,
    ).toContain("reed bed");
    await editor.mutation(api.published.decideReview, {
      ...decide,
      revision: 2,
      decision: "approved",
    });
    await expect(
      author.mutation(api.published.publish, {
        folioId: base.folioId,
        title: base.title,
        content,
      }),
    ).rejects.toThrow(/review desk/);
    await author.mutation(api.published.saveStyle, {
      ...style,
      banned: ["marsh"],
    });
    await expect(
      publisher.mutation(api.published.decideReview, {
        ...decide,
        revision: 2,
      }),
    ).rejects.toThrow(/Banned phrase/);
    await author.mutation(api.published.saveStyle, style);
    await publisher.mutation(api.published.decideReview, {
      ...decide,
      revision: 2,
    });
    await author.query(api.published.checkExternalRelease, outgoing);
    await expect(
      author.query(api.published.checkExternalRelease, {
        ...outgoing,
        content: content + "after approval",
      }),
    ).rejects.toThrow();
    const released = (
      await author.query(api.published.reviewPage, {
        role: "author",
        paginationOpts: { cursor: null, numItems: 25 },
      })
    ).page[0];
    expect(
      await t.query(api.published.getByHandleAndSlug, {
        handle: "writera",
        slug: released.slug!,
      }),
    ).toMatchObject({ content, theme: "linen" });
    await expect(
      t.mutation(api.published.requestReaders, {}),
    ).rejects.toThrow();
    await author.mutation(api.published.requestReaders, {});
    await author.mutation(api.published.requestReaders, {});
    expect((await author.query(api.published.desk, {})).readerRequested).toBe(
      true,
    );
    expect((await other.query(api.published.desk, {})).readerRequested).toBe(
      false,
    );
  },
);
