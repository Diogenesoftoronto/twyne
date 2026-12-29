/**
 * A stand-in for World Labs' Atlas, for tests. It keeps to what the public
 * documents promise (https://docs.atlas.worldlabs.ai, 29 December 2026) and
 * refuses what they say is refused, so a request that passes here is a request
 * the documents allow. It never talks to World Labs.
 *
 * It paints from the depth it is given and builds worlds from the same depth,
 * so a camera that is mirrored, turned or moved shows in the result.
 */
import { gunzipSync, gzipSync, unzlibSync, zlibSync } from "fflate";

export const GOOD_KEY = "wlt-test-key-good-0001";
export const POOR_KEY = "wlt-test-key-poor-0002";
export const NARROW_KEY = "wlt-test-key-narrow-0003";
const BASE = "/api/v2";

type Json = Record<string, unknown>;
interface Asset {
  id: string;
  type: string;
  bytes: Uint8Array;
}
interface Camera {
  intrinsics: Record<"fx" | "fy" | "cx" | "cy" | "width" | "height", number>;
  extrinsics: { position: number[]; quaternion: number[] };
}
interface Seen {
  width: number;
  height: number;
  /** Planar depth in metres, 0 where there is nothing. */
  z: Float32Array;
  rgb: Uint8Array;
}
interface Operation {
  id: string;
  task: string;
  body: string;
  readyAt: number;
  response: Json | null;
  error: Json | null;
  cancelled: boolean;
}

class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(code);
  }
}
const wrong = (what: string) => new Refusal(422, `INVALID: ${what}`);

/** Only these fields, as the documents list them. */
function only(value: unknown, allowed: string, needed = ""): Json {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw wrong("not an object");
  const names = allowed.split(" ");
  for (const name of Object.keys(value))
    if (!names.includes(name)) throw wrong(`extra field ${name}`);
  for (const name of needed.split(" ").filter(Boolean))
    if ((value as Json)[name] === undefined) throw wrong(`missing ${name}`);
  return value as Json;
}
const all = (value: unknown, least: number, most: number): unknown[] => {
  if (!Array.isArray(value) || value.length < least || value.length > most)
    throw wrong("wrong number of entries");
  return value;
};
const real = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw wrong("not a number");
  return value;
};

/* ── Pictures ───────────────────────────────────────────────────── */

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crcOf = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export function rgbPng(width: number, height: number, rgb: Uint8Array) {
  const chunk = (name: string, body: Uint8Array): Uint8Array => {
    const out = new Uint8Array(body.length + 12);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    out.set(new TextEncoder().encode(name), 4);
    out.set(body, 8);
    view.setUint32(out.length - 4, crcOf(out.subarray(4, out.length - 4)));
    return out;
  };
  const head = new Uint8Array(13);
  new DataView(head.buffer).setUint32(0, width);
  new DataView(head.buffer).setUint32(4, height);
  head.set([8, 2, 0, 0, 0], 8);
  const rows = new Uint8Array((width * 3 + 1) * height);
  for (let v = 0; v < height; v++)
    rows.set(
      rgb.subarray(v * width * 3, (v + 1) * width * 3),
      v * (width * 3 + 1) + 1,
    );
  const parts = [
    new Uint8Array(SIGNATURE),
    chunk("IHDR", head),
    chunk("IDAT", zlibSync(rows, { level: 1 })),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** A grey PNG of 8 or 16 bits, read strictly. */
function readGrey(png: Uint8Array): {
  width: number;
  height: number;
  white: number;
  grey: Uint16Array;
} {
  if (SIGNATURE.some((byte, i) => png[i] !== byte)) throw wrong("not a PNG");
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let [width, height, bits] = [0, 0, 0];
  const packed: Uint8Array[] = [];
  for (let at = 8; at < png.length; ) {
    const size = view.getUint32(at);
    const name = new TextDecoder().decode(png.subarray(at + 4, at + 8));
    const body = png.subarray(at + 8, at + 8 + size);
    if (
      view.getUint32(at + 8 + size) !==
      crcOf(png.subarray(at + 4, at + 8 + size))
    )
      throw wrong(`bad checksum in ${name}`);
    if (name === "IHDR") {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      bits = body[8];
      if (body[9] !== 0 || ![8, 16].includes(bits) || body[12])
        throw wrong("depth has to be 8 or 16 bits of grey");
    } else if (name === "IDAT") packed.push(body);
    at += size + 12;
  }
  const whole = new Uint8Array(packed.reduce((n, part) => n + part.length, 0));
  packed.reduce((at, part) => (whole.set(part, at), at + part.length), 0);
  const rows = unzlibSync(whole);
  const each = bits / 8;
  const stride = width * each;
  if (rows.length !== (stride + 1) * height) throw wrong("depth is cut short");
  const grey = new Uint16Array(width * height);
  for (let v = 0; v < height; v++) {
    const start = v * (stride + 1);
    const filter = rows[start];
    for (let i = 0; i < stride; i++) {
      const at = start + 1 + i;
      const left = i >= each ? rows[at - each] : 0;
      const up = v ? rows[at - stride - 1] : 0;
      const corner = v && i >= each ? rows[at - stride - 1 - each] : 0;
      const p = left + up - corner;
      const [a, b, c] = [left, up, corner].map((n) => Math.abs(p - n));
      const add = [
        0,
        left,
        up,
        (left + up) >> 1,
        a <= b && a <= c ? left : b <= c ? up : corner,
      ][filter];
      rows[at] = (rows[at] + add) & 255;
    }
    for (let u = 0; u < width; u++)
      grey[v * width + u] =
        each === 2
          ? (rows[start + 1 + u * 2] << 8) | rows[start + 2 + u * 2]
          : rows[start + 1 + u];
  }
  return { width, height, white: 2 ** bits - 1, grey };
}

/** Paint a depth: warm where it is near, blue where it is far, lit from the left. */
function paint(width: number, height: number, z: Float32Array): Uint8Array {
  const rgb = new Uint8Array(width * height * 3);
  for (let v = 0; v < height; v++)
    for (let u = 0; u < width; u++) {
      const i = v * width + u;
      const here = z[i];
      const grain = ((u * 7 + v * 13 + ((u * v) % 11)) % 17) - 8;
      if (!here) {
        rgb.set([196 + grain, 208 + grain, 214 + grain], i * 3);
        continue;
      }
      const right = z[i + (u < width - 1 ? 1 : 0)] || here;
      const down = z[i + (v < height - 1 ? width : 0)] || here;
      const slope = ((right - here) / here) * 900;
      const fall = ((down - here) / here) * 900;
      const light = Math.max(
        0.25,
        Math.min(1.1, 0.72 + slope * 0.2 - fall * 0.12),
      );
      const far = Math.min(1, Math.log1p(here) / Math.log1p(14));
      rgb.set(
        [
          [214, 118],
          [158, 128],
          [104, 146],
        ].map(([near, away]) =>
          Math.max(
            0,
            Math.min(255, (near + (away - near) * far) * light + grain),
          ),
        ),
        i * 3,
      );
    }
  return rgb;
}

/* ── Worlds ─────────────────────────────────────────────────────── */

const turnedBy = ([x, y, z, w]: number[], [a, b, c]: number[]): number[] => {
  const [ux, uy, uz] = [
    y * c - z * b + w * a,
    z * a - x * c + w * b,
    x * b - y * a + w * c,
  ];
  return [
    a + 2 * (y * uz - z * uy),
    b + 2 * (z * ux - x * uz),
    c + 2 * (x * uy - y * ux),
  ];
};

/** Splats where the depths say there is something, as an SPZ of version 2. */
export function worldFrom(frames: { seen: Seen; camera: Camera }[]) {
  const step = 8;
  const points: { at: number[]; size: number; rgb: number[] }[] = [];
  for (const { seen, camera } of frames) {
    const { fx, fy, cx, cy } = camera.intrinsics;
    const { position, quaternion } = camera.extrinsics;
    for (let v = step / 2; v < seen.height; v += step)
      for (let u = step / 2; u < seen.width; u += step) {
        const i = v * seen.width + u;
        const z = seen.z[i];
        if (!z || z > 40) continue;
        const [x, y, back] = turnedBy(quaternion, [
          ((u - cx) / fx) * z,
          (-(v - cy) / fy) * z,
          -z,
        ]);
        points.push({
          at: [x + position[0], y + position[1], back + position[2]],
          size: (z / fx) * step * 0.62,
          rgb: [...seen.rgb.subarray(i * 3, i * 3 + 3)],
        });
      }
  }
  const n = points.length;
  const FRACTION = 12;
  const out = new Uint8Array(16 + n * 19);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x5053474e, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, n, true);
  out[13] = FRACTION;
  const [alphas, colours, scales, turns] = [9, 10, 13, 16].map(
    (k) => 16 + n * k,
  );
  const byte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  points.forEach(({ at, size, rgb }, i) => {
    at.forEach((value, k) => {
      const fixed = Math.round(value * 2 ** FRACTION);
      for (let b = 0; b < 3; b++)
        out[16 + i * 9 + k * 3 + b] = (fixed >> (8 * b)) & 255;
    });
    out[alphas + i] = 250;
    rgb.forEach((value, k) => {
      const dc = (value / 255 - 0.5) / 0.282095;
      out[colours + i * 3 + k] = byte(dc * 0.15 * 255 + 127.5);
      out[scales + i * 3 + k] = byte((Math.log(size) + 10) * 16);
      out[turns + i * 3 + k] = 128;
    });
  });
  return { spz: gzipSync(out, { level: 1 }), count: n };
}

/** How many splats an SPZ says it has. */
export const splatsIn = (spz: Uint8Array): number =>
  new DataView(gunzipSync(spz).buffer).getUint32(8, true);

/* ── The service ────────────────────────────────────────────────── */

const GRIDS = ["1280x720", "720x1280", "960x720", "528x704"];

function cameraOf(value: unknown): Camera {
  const camera = only(value, "intrinsics extrinsics", "intrinsics extrinsics");
  const lens = only(
    camera.intrinsics,
    "fx fy cx cy width height",
    "fx fy cx cy width height",
  );
  Object.values(lens).forEach(real);
  const pose = only(
    camera.extrinsics,
    "position quaternion coordinateSystem",
    "position quaternion coordinateSystem",
  );
  all(pose.position, 3, 3).forEach(real);
  const turn = all(pose.quaternion, 4, 4).map(real);
  if (Math.abs(Math.hypot(...turn) - 1) > 1e-3) throw wrong("not a rotation");
  if (pose.coordinateSystem !== "rub") throw wrong("only rub is tested here");
  return value as Camera;
}
const sizeOf = ({ intrinsics: { width, height } }: Camera) =>
  `${width}x${height}`;
const apart = (cameras: Camera[]): boolean =>
  cameras.some(
    ({ extrinsics }) =>
      Math.hypot(
        ...extrinsics.position.map(
          (n, i) => n - cameras[0].extrinsics.position[i],
        ),
      ) > 0.01,
  );

export class Works {
  /** Where its files are read from. */
  origin = "https://works.test";
  /** Milliseconds a job takes. */
  takes = 0;
  /** Refuse the next requests that start a job. */
  refuse: {
    status: number;
    code: string;
    after?: number;
    times?: number;
  } | null = null;
  /** End the next job badly. */
  end: { code: number; reason: string } | null = null;
  /** Let browsers read the files. */
  open = true;
  /** Accept the next job and never say so. */
  mute = false;
  charged: { task: string; key: string }[] = [];
  log: string[] = [];
  requests: { task: string; key: string; request: Json }[] = [];
  private assets = new Map<string, Asset>();
  private seen = new Map<string, Seen>();
  private operations = new Map<string, Operation>();
  private sends = new Map<string, Operation>();
  private counted = 0;

  constructor(private readonly now: () => number = Date.now) {}

  fetch = async (input: Request | string | URL, init?: RequestInit) => {
    const request = new Request(input as Request, init);
    const url = new URL(request.url);
    try {
      return await this.answer(request, url);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      // The real one says more, and may repeat what it was sent.
      return Response.json(
        {
          code: error.code.startsWith("INVALID") ? undefined : error.code,
          detail: `${error.message} ${request.headers.get("wlt-api-key") ?? ""}`,
        },
        { status: error.status, headers: error.headers },
      );
    }
  };

  private async answer(request: Request, url: URL): Promise<Response> {
    if (url.pathname.startsWith("/files/")) return this.file(request, url);
    if (!url.pathname.startsWith(BASE)) throw new Refusal(404, "NOT_FOUND");
    const path = url.pathname.slice(BASE.length);
    this.log.push(`${request.method} ${path}`);
    const key = request.headers.get("wlt-api-key");
    if (![GOOD_KEY, POOR_KEY, NARROW_KEY].includes(key ?? ""))
      throw new Refusal(401, "UNAUTHENTICATED");
    const body = request.method === "POST" ? await request.text() : "";
    const task = /^\/tasks:(\w+)$/.exec(path)?.[1];
    if (task) return this.start(request, task, body, key!);
    if (path === "/assets" && body) return this.keep(JSON.parse(body));
    const asset = /^\/assets\/([\w-]+):createReadUrl$/.exec(path)?.[1];
    if (asset) {
      if (!this.assets.has(asset)) throw new Refusal(404, "NOT_FOUND");
      return Response.json({
        readUrl: this.link(asset),
        expiresAt: new Date(this.now() + 900_000).toISOString(),
      });
    }
    if (path === "/operations")
      return Response.json({ operations: [], nextPageToken: "" });
    const [, id, verb] = /^\/operations\/([\w-]+)(?::(\w+))?$/.exec(path) ?? [];
    const operation = this.operations.get(id ?? "");
    if (!operation) throw new Refusal(404, "NOT_FOUND");
    if (verb === "cancel") {
      const asked = only(JSON.parse(body), "requestId reason", "requestId");
      if (String(asked.requestId).length > 36) throw wrong("requestId");
      if (this.now() < operation.readyAt) {
        operation.cancelled = true;
        operation.readyAt = this.now();
        operation.response = null;
        operation.error = { code: 1, message: "Cancelled.", details: [] };
      }
    }
    return Response.json(this.shown(operation));
  }

  private shown({ id, task, readyAt, response, error }: Operation) {
    const done = this.now() >= readyAt;
    return {
      id,
      name: `accounts/acct_test/projects/project_test/operations/${id}`,
      ownerId: "acct_test",
      metadata: { task },
      done,
      response: done ? response : null,
      error: done ? error : null,
      createdAtSecs: 1_798_500_000,
      expiresAtSecs: 1_801_092_000,
    };
  }

  private link = (id: string) =>
    `${this.origin}/files/${id}?signature=${id.length}${id.slice(-3)}`;

  private file(request: Request, url: URL): Response {
    if (request.headers.has("wlt-api-key"))
      throw new Error("The key was sent along with a signed link.");
    const asset = this.assets.get(url.pathname.slice("/files/".length));
    this.log.push(`GET file ${asset?.id}`);
    if (!asset || url.search !== new URL(this.link(asset.id)).search)
      return new Response("", { status: 403 });
    const whole = asset.bytes.byteLength;
    const asked = /^bytes=(\d+)-(\d+)$/.exec(
      request.headers.get("range") ?? "",
    );
    const from = asked ? Number(asked[1]) : 0;
    if (from >= whole) return new Response("", { status: 416 });
    const to = asked ? Math.min(whole, Number(asked[2]) + 1) : whole;
    return new Response(asset.bytes.slice(from, to).buffer as ArrayBuffer, {
      status: asked ? 206 : 200,
      headers: {
        "Content-Type": asset.type,
        ...(asked
          ? { "Content-Range": `bytes ${from}-${to - 1}/${whole}` }
          : {}),
        ...(this.open ? { "Access-Control-Allow-Origin": "*" } : {}),
      },
    });
  }

  private add(bytes: Uint8Array, type: string): Asset {
    const asset = { id: `asset_test_${++this.counted}`, type, bytes };
    this.assets.set(asset.id, asset);
    return asset;
  }

  private keep(body: Json): Response {
    const { asset } = only(body, "asset", "asset");
    const given = only(asset, "displayName base64 unlisted type", "base64");
    const [, type, data] =
      /^data:([\w/+-]+);base64,(.+)$/.exec(String(given.base64)) ?? [];
    if (!data) throw wrong("base64 has to be a data URI");
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    if (bytes.length >= 10 * 1024 * 1024) throw wrong("10 MiB or more");
    const { id } = this.add(bytes, type);
    return Response.json(
      { id, state: "READY", mimeType: type },
      { status: 201 },
    );
  }

  private assetOf(value: unknown): Asset {
    const { assetId } = only(value, "assetId", "assetId");
    const asset = this.assets.get(String(assetId));
    if (!asset) throw new Refusal(404, "NOT_FOUND");
    return asset;
  }

  private start(
    request: Request,
    task: string,
    text: string,
    key: string,
  ): Response {
    const sendKey = request.headers.get("idempotency-key") ?? "";
    if (!sendKey || sendKey.length > 128) throw wrong("Idempotency-Key");
    if (this.refuse) {
      const { status, code, after, times = 1 } = this.refuse;
      this.refuse = times > 1 ? { ...this.refuse, times: times - 1 } : null;
      throw new Refusal(
        status,
        code,
        after === undefined ? {} : { "retry-after": String(after) },
      );
    }
    if (key === NARROW_KEY) throw new Refusal(403, "MISSING_SCOPE");
    if (key === POOR_KEY) throw new Refusal(402, "CREDITS_UNAVAILABLE");
    const before = this.sends.get(sendKey);
    if (before) {
      if (before.body !== text) throw new Refusal(409, "IDEMPOTENCY_CONFLICT");
      return Response.json(this.shown(before), { status: 201 });
    }
    const body = JSON.parse(text) as Json;
    const run = {
      atlasChisel: this.chisel,
      images2PosedRGBD: this.lens,
      atlasGenerate: this.beyond,
      posedImages2Splats: this.splats,
    }[task];
    if (!run) throw new Refusal(404, "UNKNOWN_TASK");
    const response = run(body);
    const operation: Operation = {
      id: `op_test_${this.sends.size + 1}`,
      task,
      body: text,
      readyAt: this.now() + this.takes,
      response: this.end ? null : response,
      error: this.end && {
        code: this.end.code,
        message: `Could not run ${text.slice(0, 80)}`,
        details: [{ "@type": "ErrorInfo", reason: this.end.reason }],
      },
      cancelled: false,
    };
    this.end = null;
    this.operations.set(operation.id, operation);
    this.sends.set(sendKey, operation);
    this.charged.push({ task, key: sendKey });
    this.requests.push({ task, key: sendKey, request: body });
    if (this.mute) {
      this.mute = false;
      throw new Refusal(504, "GATEWAY_TIMEOUT");
    }
    return Response.json(this.shown(operation), { status: 201 });
  }

  private out = (asset: Asset) => ({
    assetId: asset.id,
    url: this.link(asset.id),
  });

  private painted(z: Float32Array, camera: Camera, depth: boolean): Json {
    const { width, height } = camera.intrinsics;
    const rgb = paint(width, height, z);
    const image = this.add(rgbPng(width, height, rgb), "image/png");
    if (!depth) return { imageAsset: this.out(image), camera };
    const exr = this.add(
      new Uint8Array([0x76, 0x2f, 0x31, 0x01]),
      "image/x-exr",
    );
    this.seen.set(exr.id, { width, height, z, rgb });
    return {
      imageAsset: this.out(image),
      camera,
      depth: { depthAsset: this.out(exr) },
    };
  }

  private chisel = (body: Json): Json => {
    only(
      body,
      "targetFrames contextFrames prompt enhancePrompt returnDepth modelParameters voxelSize",
      "targetFrames prompt",
    );
    if (typeof body.prompt !== "string" || !body.prompt.trim())
      throw wrong("prompt");
    if (body.modelParameters) only(body.modelParameters, "seed numSteps");
    const looks = all(body.contextFrames ?? [], 0, 128).map((entry) => {
      const frame = only(entry, "imageAsset camera", "imageAsset camera");
      this.assetOf(frame.imageAsset);
      return cameraOf(frame.camera);
    });
    const targets = all(body.targetFrames, 1, 1440).map((entry) => {
      const frame = only(entry, "camera depth imageAsset maskAsset", "camera");
      const camera = cameraOf(frame.camera);
      if (sizeOf(camera) !== "1280x720") throw wrong("camera size");
      const depth = only(
        frame.depth,
        "logDepthAsset zMin zMax maskAsset depthAsset",
        "logDepthAsset zMin zMax",
      );
      const [zMin, zMax] = [real(depth.zMin), real(depth.zMax)];
      if (!(zMin > 0 && zMin <= zMax)) throw wrong("zMin and zMax");
      const asset = this.assetOf(depth.logDepthAsset);
      const { width, height, white, grey } = readGrey(asset.bytes);
      if (width !== 1280 || height !== 720) throw wrong("depth size");
      const z = Float32Array.from(grey, (p) =>
        p ? zMin * (zMax / zMin) ** (1 - p / white) : 0,
      );
      return { camera, z };
    });
    const depth = body.returnDepth === true;
    const cameras = targets.map(({ camera }) => camera);
    if (
      depth &&
      (targets.length < 2 || targets.length > 256 || !apart(cameras))
    )
      throw wrong("returnDepth needs views from different places");
    // Accepted, and fails when it runs.
    if (targets.length * 4 + looks.length > 128)
      this.end = { code: 3, reason: "INVALID_INPUT" };
    return {
      frames: targets.map(({ camera, z }) => this.painted(z, camera, depth)),
      promptUsed: body.prompt,
      requestId: "request_test",
    };
  };

  private lens = (body: Json): Json => {
    only(
      body,
      "frames targetResolution canonicalizeToFirstFrame refinePoses",
      "frames",
    );
    const size = (body.targetResolution ?? [1280, 720]) as number[];
    if (!GRIDS.includes(size.join("x"))) throw wrong("targetResolution");
    const [width, height] = size;
    return {
      frames: all(body.frames, 1, 64).map((entry) => {
        const image = this.assetOf(
          only(entry, "imageAsset", "imageAsset").imageAsset,
        );
        const camera: Camera & { extrinsics: Json } = {
          intrinsics: {
            fx: 700,
            fy: 700,
            cx: width / 2,
            cy: height / 2,
            width,
            height,
          },
          extrinsics: {
            position: [0, 0, 0],
            // Looking four degrees down.
            quaternion: [-Math.sin(Math.PI / 90), 0, 0, Math.cos(Math.PI / 90)],
            coordinateSystem: "rub",
          },
        };
        const { depth } = this.painted(
          new Float32Array(width * height).fill(3),
          camera,
          true,
        );
        return { imageAsset: this.out(image), camera, depth };
      }),
    };
  };

  private posed(entry: unknown): { camera: Camera; seen: Seen } {
    const frame = only(
      entry,
      "imageAsset camera depth",
      "imageAsset camera depth",
    );
    this.assetOf(frame.imageAsset);
    const depth = only(
      frame.depth,
      "depthAsset confidenceAsset maskAsset",
      "depthAsset",
    );
    const asset = this.assetOf(depth.depthAsset);
    const seen = this.seen.get(asset.id);
    if (asset.type !== "image/x-exr" || !seen)
      throw wrong("depthAsset has to be a linear EXR");
    return { camera: cameraOf(frame.camera), seen };
  }

  private beyond = (body: Json): Json => {
    only(
      body,
      "contextFrames targetCameras prompt enhancePrompt returnDepth modelParameters",
      "contextFrames targetCameras",
    );
    const from = all(body.contextFrames, 1, 128).map((entry) =>
      this.posed(entry),
    );
    const cameras = all(body.targetCameras, 1, 1500).map(cameraOf);
    const [size] = cameras.map(sizeOf);
    if (!GRIDS.includes(size) || cameras.some((one) => sizeOf(one) !== size))
      throw wrong("targetCameras size");
    const depth = body.returnDepth === true;
    if (depth && !apart([...from.map(({ camera }) => camera), ...cameras]))
      throw wrong("returnDepth needs a baseline");
    return {
      frames: cameras.map((camera) => {
        const { width, height } = camera.intrinsics;
        const [dx, , dz] = camera.extrinsics.position;
        // Nearer or further off, by how far it has been moved.
        const z = new Float32Array(width * height).map(
          (_, i) => 2 + ((i % width) / width) * 3 + Math.hypot(dx, dz) * 0.4,
        );
        return this.painted(z, camera, depth);
      }),
      promptUsed: body.prompt ?? "A place.",
      requestId: "request_test",
    };
  };

  private splats = (body: Json): Json => {
    only(body, "posedFrames refine prompt", "posedFrames");
    const draft = body.refine === false;
    const frames = all(body.posedFrames, 2, draft ? 32 : 512).map((entry) =>
      this.posed(entry),
    );
    const [size] = frames.map(({ camera }) => sizeOf(camera));
    if (
      !GRIDS.includes(size) ||
      frames.some(({ camera }) => sizeOf(camera) !== size)
    )
      throw wrong("one grid for all frames");
    const { spz, count } = worldFrom(frames);
    const file = this.out(this.add(spz, "application/octet-stream"));
    return draft
      ? { refinedSplats: {}, draftSplat: file }
      : { refinedSplats: { [String(count)]: file } };
  };
}
