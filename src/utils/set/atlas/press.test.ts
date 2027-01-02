import { describe, expect, test } from "bun:test";
import { buildSet, emptyStaging } from "../build";
import { newRoom, type SetPlan } from "../model";
import { settleSets } from "../settle";
import { shelfKey, type SetStorage } from "../store";
import { posed, unposed, viewsRound, type Camera } from "../view";
import {
  FRAME,
  type AtlasFault,
  type AtlasOperation,
  type AtlasRequests,
} from "./contract";
import { Press, type Answer, type AtlasLine } from "./press";
import {
  beside,
  beyondJob,
  lensJob,
  paintJob,
  worldJob,
  type For,
  type Print,
} from "./prints";
import { shotOf } from "./shot";

const plan: SetPlan = {
  walls: newRoom({ x: 0, y: 0 }, { x: 6, y: 4 }),
  openings: [],
  pieces: [],
  roof: 2.7,
};
const set = buildSet(plan, emptyStaging());
const camera: Camera = {
  at: { x: 5, y: 2, z: 1.6 },
  heading: 270,
  pitch: 0,
  fov: 54,
  ...FRAME,
};
const at: For = {
  scope: "folio:f",
  placeId: "office",
  stateId: null,
  who: "mara",
  clock: 960,
  day: { month: 10, day: 25 },
};

const memory = () => {
  const kept = new Map<string, unknown>();
  let full = false;
  const storage: SetStorage = {
    load: async <T>(key: string) =>
      (structuredClone(kept.get(key)) as T) ?? null,
    update: async <T>(key: string, change: (before: T | null) => T | null) => {
      if (full) throw new Error("QuotaExceededError");
      const next = change((structuredClone(kept.get(key)) as T) ?? null);
      if (next === null) kept.delete(key);
      else kept.set(key, structuredClone(next));
    },
    list: async <T>(prefix: string) =>
      [...kept]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, value: value as T })),
  };
  return {
    storage,
    kept,
    fill: (is = true) => (full = is),
    shelf: () => kept.get(shelfKey("folio:f")) as Press["shelf"] | undefined,
  };
};

const good = <T>(value: T): Answer<T> => ({ ok: true, value });
const bad = (fault: AtlasFault): Answer<never> => ({ ok: false, fault });
const never = () => new Promise<never>(() => {});

/** World Labs as it promises to behave: one number, one job, one charge. */
class Works {
  assets = 0;
  charged: string[] = [];
  requests: { task: string; request: unknown; key: string }[] = [];
  stops: string[] = [];
  looks = 0;
  /** Whether it is still at it. */
  busy = false;
  end: AtlasFault | null = null;
  private jobs = new Map<string, AtlasOperation>();

  line(over: Partial<AtlasLine> = {}): AtlasLine {
    return {
      bring: async () => good({ assetId: `asset_${++this.assets}` }),
      send: async (task, request, key) => {
        this.requests.push({ task, request, key });
        if (!this.jobs.has(key)) {
          this.charged.push(key);
          this.jobs.set(key, {
            id: `op_${this.jobs.size + 1}`,
            done: false,
            fault: null,
            result: this.answer(task, request),
          });
        }
        const { id } = this.jobs.get(key)!;
        return good({ id, done: false, fault: null, result: null });
      },
      look: async (id) => {
        this.looks++;
        const job = [...this.jobs.values()].find((one) => one.id === id);
        if (!job) return bad("gone");
        if (this.busy)
          return good({ id, done: false, fault: null, result: null });
        return good({
          id,
          done: true,
          fault: this.end,
          result: this.end ? null : job.result,
        });
      },
      stop: async (id, key) => {
        this.stops.push(`${id}:${key}`);
        this.busy = false;
        return good(null);
      },
      fetch: async ({ assetId }) => good(new Blob([`bytes of ${assetId}`])),
      ...over,
    };
  }

  private answer(task: string, request: unknown): AtlasOperation["result"] {
    const file = (name: string) => ({ assetId: name, url: null });
    if (task === "posedImages2Splats")
      return { frames: [], words: null, splats: file("splats") };
    if (task === "images2PosedRGBD")
      return {
        frames: [
          {
            image: file("photo"),
            depth: file("photo_depth"),
            camera: posed({
              ...camera,
              at: { x: 0, y: 0, z: 0 },
              heading: 0,
              pitch: -6,
              fov: 48,
            }),
          },
        ],
        words: null,
        splats: null,
      };
    const chisel = request as AtlasRequests["atlasChisel"];
    return {
      frames: (chisel.targetFrames ?? [{ camera: posed(camera) }]).map(
        (target, n) => ({
          image: file(`painted_${n}`),
          camera: target.camera,
          depth: chisel.returnDepth ? file(`depth_${n}`) : null,
        }),
      ),
      words: chisel.prompt,
      splats: null,
    };
  }
}

const setUp = async (over: Partial<AtlasLine> = {}) => {
  const disk = memory();
  const works = new Works();
  const waits: number[] = [];
  /** Twyne opened again, on the same device. */
  const open = async (line: AtlasLine | null = works.line(over)) => {
    const press = new Press("folio:f", disk.storage, (ms) => {
      waits.push(ms);
      return new Promise((done) => setTimeout(done));
    });
    await press.load();
    press.start(line);
    return press;
  };
  return { disk, works, waits, open, press: await open() };
};
const painting = () => paintJob(at, [shotOf(set, camera)!], "A bare room.");
const settle = () => new Promise((done) => setTimeout(done, 5));
/** Until it has been taken on over there, or is done there. */
const until = async (press: Press, what: "operationId" | "result") => {
  while (!press.shelf.jobs[0]?.[what]) await settle();
};

describe("one painted view", () => {
  test("goes out with its depth and its words, and comes home with its camera", async () => {
    const { press, works, disk } = await setUp();
    expect(await press.send(painting())).toBe(true);
    await press.quiet();
    const [{ task, request }] = works.requests;
    expect(task).toBe("atlasChisel");
    expect(request).toMatchObject({
      targetFrames: [
        {
          camera: posed(camera),
          depth: { logDepthAsset: { assetId: "asset_1" } },
        },
      ],
      contextFrames: [],
      prompt: "A bare room.",
      enhancePrompt: false,
      // One view has nothing to measure a depth against.
      returnDepth: false,
    });
    const { prints, jobs } = disk.shelf()!;
    expect(jobs).toEqual([]);
    expect(prints).toHaveLength(1);
    expect(prints[0]).toMatchObject({
      placeId: "office",
      who: "mara",
      camera,
      words: "A bare room.",
      from: "plan",
    });
    expect(await (await press.picture(prints[0].file))!.text()).toBe(
      "bytes of painted_0",
    );
    // The depth it was painted from can be drawn again any time.
    expect(
      [...disk.kept.keys()].filter((key) => key.includes("depth")),
    ).toEqual([]);
    expect(press.news?.end).toBe("done");
  });

  test("is written down before it is sent", async () => {
    const seen: unknown[] = [];
    const { press, disk } = await setUp({
      send: async () => {
        seen.push(disk.shelf()?.jobs[0]);
        return never();
      },
    });
    const { job, files } = painting();
    await press.send({ job, files });
    await settle();
    expect(seen).toEqual([
      expect.objectContaining({
        id: job.id,
        sendKey: job.sendKey,
        sentAt: expect.any(Number),
        operationId: null,
      }),
    ]);
  });

  test("is not sent when it cannot be written down", async () => {
    const { press, works, disk } = await setUp();
    disk.fill();
    expect(await press.send(painting())).toBe(false);
    await press.quiet();
    expect(works.requests).toEqual([]);
    expect(press.shelf.jobs).toEqual([]);
  });

  test("closed while it was going out, it goes again as the same job", async () => {
    const { works, disk, open, press } = await setUp();
    press.rest();
    // World Labs takes the job, and Twyne is closed before the answer arrives.
    const first = await open({
      ...works.line(),
      send: async (...job) => {
        await works.line().send(...job);
        return never();
      },
    });
    await first.send(painting());
    await settle();
    first.rest();
    expect(disk.shelf()!.jobs[0].operationId).toBeNull();

    const second = await open();
    await second.quiet();
    expect(works.requests).toHaveLength(2);
    expect(works.requests[1]).toEqual(works.requests[0]);
    expect(works.charged).toHaveLength(1);
    expect(disk.shelf()!.prints).toHaveLength(1);
  });

  test("closed while it was being painted, it is asked after and not sent", async () => {
    const { works, disk, open, press } = await setUp();
    press.rest();
    const first = await open({ ...works.line(), look: never });
    await first.send(painting());
    await until(first, "operationId");
    first.rest();
    expect(disk.shelf()!.jobs[0].operationId).toBe("op_1");

    const second = await open();
    await second.quiet();
    expect(works.requests).toHaveLength(1);
    expect(disk.shelf()!.prints).toHaveLength(1);
  });

  test("closed while it was being fetched, only the fetching is done again", async () => {
    const { works, disk, open, press } = await setUp();
    press.rest();
    const first = await open({ ...works.line(), fetch: never });
    await first.send(painting());
    await until(first, "result");
    first.rest();
    const looks = works.looks;
    const second = await open();
    await second.quiet();
    expect(works.looks).toBe(looks);
    expect(works.requests).toHaveLength(1);
    expect(disk.shelf()!.prints).toHaveLength(1);
  });

  test("two windows on the same job make one picture", async () => {
    const { works, disk, open, press } = await setUp();
    press.rest();
    const first = await open({ ...works.line(), look: never });
    await first.send(painting());
    await until(first, "operationId");
    const [second, third] = [await open(), await open()];
    await Promise.all([second.quiet(), third.quiet()]);
    expect(works.charged).toHaveLength(1);
    expect(disk.shelf()!.prints).toHaveLength(1);
    expect(disk.shelf()!.jobs).toEqual([]);
  });

  test("does nothing while the room is shut", async () => {
    const { works, open, press } = await setUp();
    press.rest();
    await press.send(painting());
    await settle();
    expect(works.assets + works.requests.length + works.looks).toBe(0);
    const later = await open();
    await later.quiet();
    expect(works.charged).toHaveLength(1);
  });
});

describe("when something goes wrong", () => {
  test("no credit: the same job goes again once there is some", async () => {
    let poor = true;
    const { press, works, disk } = await setUp();
    const { send } = works.line();
    press.rest();
    press.start({
      ...works.line(),
      send: (...job) => (poor ? Promise.resolve(bad("credit")) : send(...job)),
    });
    const { job, files } = painting();
    await press.send({ job, files });
    await press.quiet();
    expect(disk.shelf()!.jobs[0]).toMatchObject({
      fault: "credit",
      operationId: null,
    });
    expect(disk.shelf()!.prints).toEqual([]);
    poor = false;
    await press.again(job.id);
    await press.quiet();
    expect(works.charged).toEqual([job.sendKey]);
    expect(disk.shelf()!.prints).toHaveLength(1);
  });

  test("a busy or broken line is waited out, for as long as it asks", async () => {
    let times = 0;
    const { press, works, waits } = await setUp();
    const { send } = works.line();
    press.rest();
    press.start({
      ...works.line(),
      send: async (...job) =>
        ++times === 1
          ? { ok: false, fault: "busy", after: 7_000 }
          : times === 2
            ? bad("down")
            : send(...job),
    });
    const { job, files } = painting();
    await press.send({ job, files });
    await press.quiet();
    expect(waits.slice(0, 2)).toEqual([7_000, 3_000]);
    expect(works.requests.map(({ key }) => key)).toEqual([job.sendKey]);
    expect(press.shelf.prints).toHaveLength(1);
  });

  test("it gives up sending after a while, and keeps the job", async () => {
    const { press, waits } = await setUp({
      send: async () => bad("unreachable"),
    });
    await press.send(painting());
    await press.quiet();
    expect(waits).toEqual([1_500, 3_000, 6_000, 12_000, 24_000]);
    expect(press.shelf.jobs[0].fault).toBe("unreachable");
  });

  test("it does not give up on a job that is under way there", async () => {
    let times = 0;
    const { press, works } = await setUp();
    const { look } = works.line();
    press.rest();
    press.start({
      ...works.line(),
      look: (id) =>
        ++times <= 20 ? Promise.reject(new Error("offline")) : look(id),
    });
    await press.send(painting());
    await press.quiet();
    expect(times).toBeGreaterThan(20);
    expect(press.shelf.prints).toHaveLength(1);
    expect(press.strain.size).toBe(0);
  });

  test("a job that failed there stays failed until it is sent as a new one", async () => {
    const { press, works, disk } = await setUp();
    works.end = "throttled";
    const { job, files } = painting();
    await press.send({ job, files });
    await press.quiet();
    expect(disk.shelf()!.jobs[0]).toMatchObject({ fault: "throttled" });
    works.end = null;
    await press.anew(job.id);
    await press.quiet();
    expect(works.charged).toHaveLength(2);
    expect(new Set(works.charged).size).toBe(2);
    // It was brought there the first time, and needs no bringing again.
    expect(works.assets).toBe(1);
    expect(disk.shelf()!.prints).toHaveLength(1);
  });

  test("a finished picture that has no room here can be fetched later", async () => {
    const { press, works, disk } = await setUp();
    press.rest();
    press.start({
      ...works.line(),
      fetch: async () => {
        disk.fill();
        return good(new Blob(["big"]));
      },
    });
    const { job, files } = painting();
    await press.send({ job, files });
    await press.quiet();
    expect(press.shelf.jobs[0].fault).toBe("full");
    disk.fill(false);
    press.rest();
    press.start(works.line());
    await press.again(job.id);
    await press.quiet();
    expect(works.charged).toHaveLength(1);
    expect(disk.shelf()!.prints).toHaveLength(1);
  });
});

describe("stopping", () => {
  test("before it has gone, nothing goes", async () => {
    const { press, works, disk } = await setUp({ bring: never });
    const { job, files } = painting();
    await press.send({ job, files });
    await press.stop(job.id);
    expect(works.requests).toEqual([]);
    expect(disk.shelf()!.jobs).toEqual([]);
    expect(disk.kept.size).toBe(1);
  });

  test("after it has gone, World Labs is asked, and waited for", async () => {
    const { press, works } = await setUp();
    works.busy = true;
    works.end = "stopped";
    const { job, files } = painting();
    await press.send({ job, files });
    await until(press, "operationId");
    await press.stop(job.id);
    await press.quiet();
    expect(works.stops).toHaveLength(1);
    expect(works.stops[0].split(":")[1].length).toBeLessThanOrEqual(36);
    expect(press.shelf.jobs).toEqual([]);
    expect(press.news?.end).toBe("stopped");
  });

  test("too late: the picture is there, so it is kept", async () => {
    const { press, works } = await setUp();
    works.busy = true;
    const { job, files } = painting();
    await press.send({ job, files });
    await until(press, "operationId");
    await press.stop(job.id);
    await press.quiet();
    expect(press.shelf.prints).toHaveLength(1);
    expect(press.news?.end).toBe("done");
  });
});

describe("a room, and the world made of it", () => {
  const round = () =>
    paintJob(
      at,
      viewsRound(set, 8, FRAME).map((from) => shotOf(set, from)!),
      "A bare room.",
    );

  test("eight views come back with their depths and are built into a world", async () => {
    const { press, works, disk } = await setUp();
    await press.send(round());
    await press.quiet();
    const painted = press.shelf.prints;
    expect(works.assets).toBe(8);
    expect(painted).toHaveLength(8);
    expect(new Set(painted.map((print) => print.round)).size).toBe(1);
    expect(works.requests[0].request).toMatchObject({ returnDepth: true });

    await press.send(worldJob(at, painted, true)!);
    await press.quiet();
    const built = works.requests[1];
    expect(built.task).toBe("posedImages2Splats");
    const { posedFrames, refine } =
      built.request as AtlasRequests["posedImages2Splats"];
    expect(refine).toBe(false);
    expect(posedFrames).toHaveLength(8);
    expect(posedFrames[2]).toEqual({
      imageAsset: { assetId: "painted_2" },
      camera: posed(painted[2].camera),
      depth: { depthAsset: { assetId: "depth_2" } },
    });
    // Nothing more had to be brought there.
    expect(works.assets).toBe(8);
    const [world] = disk.shelf()!.worlds;
    expect(world).toMatchObject({ draft: true, round: painted[0].round });
    expect(world.taken).toHaveLength(8);
    expect(world.bytes).toBe("bytes of splats".length);
  });

  test("a second view can be painted to match the first", async () => {
    const { press, works } = await setUp();
    await press.send(painting());
    await press.quiet();
    const [first] = press.shelf.prints;
    await press.send(
      paintJob(at, [shotOf(set, camera)!], "A bare room.", [first]),
    );
    await press.quiet();
    expect(works.requests[1].request).toMatchObject({
      targetFrames: [{ depth: { logDepthAsset: { assetId: "asset_2" } } }],
      contextFrames: [
        { imageAsset: { assetId: "asset_3" }, camera: posed(first.camera) },
      ],
    });
  });

  test("pictures thrown away take their files with them", async () => {
    const { press, disk } = await setUp();
    await press.send(round());
    await press.quiet();
    await press.remove(press.shelf.prints.map(({ id }) => id));
    expect([...disk.kept.keys()]).toEqual([shelfKey("folio:f")]);
  });

  test("but not one that another chapter still has", async () => {
    const { press, disk } = await setUp();
    await press.send(round());
    await press.quiet();
    const [first, ...rest] = press.shelf.prints;
    disk.kept.set(shelfKey("folio:g"), { prints: [first] });
    await press.remove([first, ...rest].map(({ id }) => id));
    expect(press.shelf.prints).toEqual([]);
    expect([...disk.kept.keys()].sort()).toEqual(
      [first.file, shelfKey("folio:f"), shelfKey("folio:g")].sort(),
    );
  });

  test("a folio that joins a collection brings its pictures along", async () => {
    const { press, disk } = await setUp();
    await press.send(painting());
    await press.quiet();
    const [{ id }] = press.shelf.prints;
    await settleSets(
      { collections: [{ id: "novel", folioIds: ["f"] }] } as never,
      "f",
      disk.storage,
    );
    const together = new Press("collection:novel", disk.storage);
    await together.load();
    const [print] = together.shelf.prints;
    expect(print.id).toBe(id);
    expect(print.file).toStartWith("set-file:collection:novel:");
    expect(await together.picture(print.file)).not.toBeNull();
    expect([...disk.kept.keys()].some((key) => key.includes("folio:f"))).toBe(
      false,
    );
  });
});

describe("a photograph of a real place", () => {
  const photograph: Print = {
    id: "photo",
    placeId: "office",
    stateId: null,
    from: "photograph",
    file: "set-file:folio:f:photo",
    camera: { ...camera, at: { x: 3, y: 4, z: 1.6 }, heading: 90, pitch: 0 },
    shape: null,
    words: "",
    who: null,
    clock: 600,
    day: at.day,
    round: null,
    held: null,
    madeAt: 0,
  };

  test("gets its lens and tilt from World Labs, and keeps its place on the plan", async () => {
    const { press, works } = await setUp();
    await press.pin(photograph, new Blob(["jpeg"]));
    await press.send(lensJob(at, photograph));
    await press.quiet();
    expect(works.requests[0]).toMatchObject({
      task: "images2PosedRGBD",
      request: {
        frames: [{ imageAsset: { assetId: "asset_1" } }],
        targetResolution: [1280, 720],
      },
    });
    const [print] = press.shelf.prints;
    expect(print.camera.at).toEqual({ x: 3, y: 4, z: 1.6 });
    expect(print.camera.heading).toBe(90);
    expect(print.camera.pitch).toBeCloseTo(-6, 3);
    expect(print.camera.fov).toBeCloseTo(48, 3);
    expect(print.held).toMatchObject({ image: "photo", depth: "photo_depth" });
    // Its own file is still the photograph.
    expect(await (await press.picture(print.file))!.text()).toBe("jpeg");
  });

  test("two metres to the right on the plan is two metres to the right in it", () => {
    // In its own world the photograph was taken from the origin, looking along −Z.
    const theirs = posed({ ...camera, at: { x: 0, y: 0, z: 0 }, heading: 0 });
    const held = { camera: theirs };
    // It looks east on the plan, so to its right is down the sheet.
    const right = beside(
      { camera: photograph.camera, held },
      { ...camera, at: { x: 3, y: 6, z: 1.6 }, heading: 90 },
    );
    expect(right.extrinsics.position[0]).toBeCloseTo(2, 5);
    expect(right.extrinsics.position[1]).toBeCloseTo(0, 5);
    expect(right.extrinsics.position[2]).toBeCloseTo(0, 5);
    expect(unposed(right).heading % 360).toBeCloseTo(0, 3);
    // Five metres on, half a metre lower, and turned to look back at it.
    const facing = beside(
      { camera: photograph.camera, held },
      { ...camera, at: { x: 8, y: 4, z: 1.1 }, heading: 270 },
    );
    expect(facing.extrinsics.position[0]).toBeCloseTo(0, 5);
    expect(facing.extrinsics.position[1]).toBeCloseTo(-0.5, 5);
    expect(facing.extrinsics.position[2]).toBeCloseTo(-5, 5);
    expect(unposed(facing).heading).toBeCloseTo(180, 3);
  });

  test("the view past it is asked for from its own depth", async () => {
    const { press, works } = await setUp();
    const held = {
      image: "photo",
      depth: "photo_depth",
      camera: posed({ ...camera, at: { x: 0, y: 0, z: 0 }, heading: 0 }),
    };
    expect(beyondJob(at, photograph, camera, "A bare room.")).toBeNull();
    await press.send(
      beyondJob(at, { ...photograph, held }, camera, "A bare room.")!,
    );
    await press.quiet();
    expect(works.requests[0]).toMatchObject({
      task: "atlasGenerate",
      request: {
        contextFrames: [
          {
            imageAsset: { assetId: "photo" },
            depth: { depthAsset: { assetId: "photo_depth" } },
          },
        ],
        returnDepth: false,
      },
    });
    expect(press.shelf.prints[0]).toMatchObject({
      from: "beyond",
      camera: { at: camera.at, heading: 270 },
    });
  });
});
