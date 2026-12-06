import p5 from "p5/core";
import accessibility from "p5/accessibility";
import depthUrl from "~/media/hero-garden-depth.png?url";
import { createGardenDepthWarp } from "./garden-print-depth";
import type { PrintSpot } from "./garden-print-riso";
import { createPrintPointer, type PrintPointer } from "./garden-print-pointer";
import { mirrorGardenMargins } from "./garden-print-margins";
import {
  advanceGardenPlayhead,
  gardenInkWeights,
  type GardenPrintControls,
  type GardenPlayhead,
} from "./garden-print-timeline";

// The modular 2D renderer calls these hooks when setting pixel density.
accessibility(p5);

type DrawPass = (
  ctx: CanvasRenderingContext2D,
  angle: number,
  pointer: PrintPointer,
) => void;
const turn = Math.PI * 2;
const inkColors = ["#e77851", "#b69a78", "#f2ddbc"];
const folioInks = ["#a64028", "#584448", "#837263"];
const typecase = [".:·", "+×/", "x*‡", "#%&"];

// White is nearest. Reuse each plate’s decoded map when the hero re-enters view.
const depthImages = new Map<string, Promise<HTMLImageElement>>();
function loadDepthImage(url: string) {
  let pending = depthImages.get(url);
  if (!pending) {
    const image = new Image();
    image.src = url;
    pending = image
      .decode()
      .then(() => image)
      .catch((error) => {
        depthImages.delete(url);
        throw error;
      });
    depthImages.set(url, pending);
  }
  return pending;
}

function surface(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("A 2D canvas is required to render the engraving");
  return ctx;
}

function registration(
  photo: HTMLImageElement,
  width: number,
  height: number,
): DrawPass {
  // Separate the red and cyan inks of the already typeset plate.
  const plates = ["#ff0000", "#00ffff"].map((channel) => {
    const plate = surface(width, height);
    plate.drawImage(photo, 0, 0, width, height);
    plate.globalCompositeOperation = "multiply";
    plate.fillStyle = channel;
    plate.fillRect(0, 0, width, height);
    return plate.canvas;
  });
  // Feather the extra displacement so only ink near the pointer peels away.
  const lensSize = 192;
  const lens = surface(lensSize, lensSize);
  const mask = lens.createRadialGradient(96, 96, 8, 96, 96, 96);
  mask.addColorStop(0, "#000");
  mask.addColorStop(1, "transparent");

  return (ctx, angle, pointer) => {
    const dx = Math.min(9, width * 0.012) * (0.62 + 0.38 * Math.cos(angle));
    const dy = 3 * Math.sin(angle);
    ctx.drawImage(plates[0], -dx, dy);
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(plates[1], dx, -dy);
    ctx.globalCompositeOperation = "source-over";

    if (!pointer.strength) return;
    const { x, y, radius, strength } = pointer;
    const scale = lensSize / (2 * radius);
    lens.clearRect(0, 0, lensSize, lensSize);
    lens.save();
    lens.scale(scale, scale);
    lens.translate(radius - x, radius - y);
    const pull = radius * 0.16 * strength;
    lens.drawImage(plates[0], -dx - pull, dy + 0.36 * pull);
    lens.globalCompositeOperation = "lighter";
    lens.drawImage(plates[1], dx + pull, -dy - 0.36 * pull);
    lens.restore();
    lens.globalCompositeOperation = "destination-in";
    lens.fillStyle = mask;
    lens.fillRect(0, 0, lensSize, lensSize);
    lens.globalCompositeOperation = "source-over";
    ctx.globalAlpha = Math.min(1, strength);
    ctx.drawImage(lens.canvas, x - radius, y - radius, 2 * radius, 2 * radius);
    ctx.globalAlpha = 1;
  };
}

function pressure(dx: number, dy: number, pointer: PrintPointer) {
  if (!pointer.strength) return 0;
  const reach = Math.max(
    0,
    1 - (dx * dx + dy * dy) / (pointer.radius * pointer.radius),
  );
  return reach * reach * pointer.strength;
}

/** Read the photograph once, sampling at the centres of a rotated print grid. */
function sampleInk(
  photo: HTMLImageElement,
  width: number,
  height: number,
  pitch: number,
  angle: number,
  onLightPaper: boolean,
) {
  const sample = surface(Math.ceil(width / 4), Math.ceil(height / 4));
  const { width: sw, height: sh } = sample.canvas;
  sample.drawImage(photo, 0, 0, sw, sh);
  const { data } = sample.getImageData(0, 0, sw, sh);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cols = Math.ceil((width * cos + height * sin) / (2 * pitch));
  const rows = Math.ceil((width * sin + height * cos) / (2 * pitch));
  const marks = [];
  for (let row = -rows; row <= rows; row++) {
    for (let col = -cols; col <= cols; col++) {
      const x = width / 2 + pitch * (col * cos - row * sin);
      const y = height / 2 + pitch * (row * cos + col * sin);
      if (x < 0 || x >= width || y < 0 || y >= height) continue;
      const i =
        4 * (Math.floor((y * sh) / height) * sw + Math.floor((x * sw) / width));
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      const luma = (r + 2 * g + b) / 1020;
      const tone = onLightPaper ? 1 - luma : luma;
      if (tone < 0.14) continue;
      const hash = Math.sin(col * 127.1 + row * 311.7) * 43758.5453;
      marks.push({
        x,
        y,
        tone,
        seed: hash - Math.floor(hash),
        ink:
          r - g > 46 ? 0 : (onLightPaper ? tone >= 0.38 : tone < 0.57) ? 1 : 2,
      });
    }
  }
  return marks;
}

function scatter(
  photo: HTMLImageElement,
  width: number,
  height: number,
  paper: string | undefined,
): DrawPass {
  const inks = paper ? folioInks : inkColors;
  const size = Math.max(6, width / 108);
  const marks = sampleInk(
    photo,
    width,
    height,
    size * 0.85,
    0.025,
    Boolean(paper),
  );
  // Cache the twelve glyphs in each ink. Drift only changes their positions.
  const letters = typecase.join("");
  const cell = Math.ceil(size * 1.5);
  const atlas = surface(letters.length * cell, inks.length * cell);
  atlas.font = `${size}px monospace`;
  atlas.textAlign = "center";
  atlas.textBaseline = "middle";
  inks.forEach((ink, row) => {
    atlas.fillStyle = ink;
    for (let col = 0; col < letters.length; col++) {
      atlas.fillText(letters[col], (col + 0.5) * cell, (row + 0.5) * cell);
    }
  });
  const type = marks.map((mark) => ({
    x: mark.x,
    y: mark.y,
    motion: size * (0.45 + mark.seed * 2.5),
    angle: (mark.y / height) * 8 + mark.seed * 4,
    col: 3 * Math.min(3, Math.floor(mark.tone * 5)) + Math.floor(mark.seed * 3),
    row: mark.ink,
  }));
  return (ctx, angle, pointer) => {
    ctx.fillStyle = paper ?? "#100e0c";
    ctx.fillRect(0, 0, width, height);
    const lift = 0.55 + 0.45 * Math.sin(angle);
    for (const mark of type) {
      const drift = lift * mark.motion;
      const dx = mark.x - pointer.x,
        dy = mark.y - pointer.y;
      const push = pressure(dx, dy, pointer);
      const x =
        mark.x + drift * Math.sin(mark.angle + angle) + (dx - dy * 0.4) * push;
      const y = mark.y - drift + (dy + dx * 0.4) * push;
      ctx.drawImage(
        atlas.canvas,
        mark.col * cell,
        mark.row * cell,
        cell,
        cell,
        x - cell / 2,
        y - cell / 2,
        cell,
        cell,
      );
    }
  };
}

function halftone(
  photo: HTMLImageElement,
  width: number,
  height: number,
  paper: string | undefined,
): DrawPass {
  const inks = paper ? folioInks : inkColors;
  const pitch = Math.max(4, width / 146);
  const marks = sampleInk(
    photo,
    width,
    height,
    pitch,
    Math.PI / 8,
    Boolean(paper),
  );
  const byInk = inks.map((_, ink) =>
    marks
      .filter((mark) => mark.ink === ink)
      .map((dot) => ({
        x: dot.x,
        y: dot.y,
        radius: pitch * Math.sqrt(dot.tone),
        angle:
          Math.hypot((dot.x - width / 2) / width, (height - dot.y) / height) *
          1.5 *
          turn,
      })),
  );
  return (ctx, angle, pointer) => {
    ctx.fillStyle = paper ?? "#12100e";
    ctx.fillRect(0, 0, width, height);
    for (const [ink, dots] of byInk.entries()) {
      ctx.fillStyle = inks[ink];
      ctx.beginPath();
      for (const dot of dots) {
        const push = pressure(dot.x - pointer.x, dot.y - pointer.y, pointer);
        const bloom = 0.5 + 0.5 * Math.cos(dot.angle - angle);
        const radius = dot.radius * (0.32 + 0.34 * bloom + 0.52 * push);
        ctx.moveTo(dot.x + radius, dot.y);
        ctx.arc(dot.x, dot.y, radius, 0, turn);
      }
      ctx.fill();
    }
  };
}

/** Loose flecks of type make the brush visible even over the dark paper. */
function drawHoverInk(
  ctx: CanvasRenderingContext2D,
  pointer: PrintPointer,
  angle: number,
  amount: number,
  inks: string[],
) {
  if (!pointer.strength || !amount) return;
  const count = amount * 9;
  ctx.save();
  ctx.font = `${Math.max(7, pointer.radius * 0.085)}px monospace`;
  for (let i = 0; i < count; i++) {
    const direction = i * 2.4 + 0.24 * Math.sin(angle + i);
    const distance = pointer.radius * (0.12 + 0.37 * (i / count));
    const alpha = pointer.strength * (0.45 + 0.18 * Math.sin(angle + i));
    ctx.globalAlpha = Math.min(1, alpha * Math.min(1, count - i));
    ctx.fillStyle = inks[i % inks.length];
    ctx.fillText(
      "·+×:‡"[i % 5],
      pointer.x + distance * Math.cos(direction),
      pointer.y + distance * Math.sin(direction),
    );
  }
  ctx.restore();
}

export function animateGardenPrint(
  host: HTMLElement,
  print: HTMLImageElement,
  signal: AbortSignal,
  readControls: () => GardenPrintControls,
  head: GardenPlayhead,
  plate?: {
    paper?: string;
    poster?: boolean;
    depthUrl: string;
    spot?: PrintSpot;
    stock?: readonly [x: number, y: number, width: number, height: number];
  },
) {
  const width = Math.min(1080, host.clientWidth);
  if (!width || signal.aborted) return;
  const height = Math.round((width * print.naturalHeight) / print.naturalWidth);
  const effects = {
    registration: registration(print, width, height),
    scatter: scatter(print, width, height, plate?.paper),
    halftone: halftone(print, width, height, plate?.paper),
  };
  const riso = plate?.spot && {
    lightPaper: !!plate.paper,
    spot: plate.spot,
    poster: plate.poster,
  };
  const layer = surface(width, height);
  const readPointer = createPrintPointer(
    host,
    width,
    height,
    signal,
    Boolean(plate),
  );
  let requestedDepth = false;
  let depthWarp: ReturnType<typeof createGardenDepthWarp>;
  let depthMix = 0;
  const sketch = new p5((p) => {
    let drawMargins: (() => void) | undefined;
    let previousFrame = 0;
    let paintedProgress = -1;
    let paintedPointer = false;
    let paintedSettings: GardenPrintControls["settings"] | undefined;
    p.loadingAnimation();
    p.setup = () => {
      p.createCanvas(width, height);
      p.pixelDensity(1);
      p.frameRate(24);
      const ctx = p.drawingContext as CanvasRenderingContext2D;
      ctx.canvas.style.width = "100%";
      ctx.canvas.style.height = "100%";
      drawMargins = mirrorGardenMargins(host, ctx.canvas, signal);
      previousFrame = performance.now();
    };
    p.draw = () => {
      if (signal.aborted || !host.isConnected) {
        p.noLoop();
        return;
      }
      const now = performance.now();
      const controls = readControls();
      const { settings } = controls;
      const progress = advanceGardenPlayhead(
        head,
        controls,
        now - previousFrame,
      );
      previousFrame = now;
      const angle = progress * turn;
      const pointer = readPointer(p.deltaTime, settings);
      if (
        paintedProgress === progress &&
        paintedSettings === settings &&
        !paintedPointer &&
        !pointer.strength
      )
        return;
      paintedProgress = progress;
      paintedSettings = settings;
      paintedPointer = pointer.strength > 0;
      const useRiso = Boolean(riso && depthWarp);
      const weights = gardenInkWeights(progress, settings);
      if (useRiso) weights[settings.order.indexOf("registration")] = 0;
      // The photographic detail carries the new ink separations.
      const effectOpacity = useRiso ? 0.18 : plate ? 0.42 : 1;
      const ctx = p.drawingContext as CanvasRenderingContext2D;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = "lighter";
      // Reducing an ink reveals the typeset plate underneath it.
      const plateWeight =
        1 - effectOpacity * weights.reduce((sum, weight) => sum + weight, 0);
      if (plateWeight > 0.00001) {
        ctx.globalAlpha = plateWeight;
        ctx.drawImage(print, 0, 0, width, height);
      }
      for (const [i, effect] of settings.order.entries()) {
        if (!weights[i]) continue;
        layer.clearRect(0, 0, width, height);
        effects[effect](layer, angle, pointer);
        ctx.globalAlpha = weights[i] * effectOpacity;
        ctx.drawImage(layer.canvas, 0, 0);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      const movingDepth = settings.depth > 0 && pointer.strength > 0;
      if ((riso || movingDepth) && !requestedDepth) {
        requestedDepth = true;
        void loadDepthImage(plate?.depthUrl ?? depthUrl)
          .then((depth) => {
            if (!signal.aborted) {
              depthWarp = createGardenDepthWarp(
                depth,
                width,
                height,
                signal,
                riso,
              );
              paintedProgress = -1;
            }
          })
          .catch(() => {
            /* The ink interaction also works on a flat print. */
          });
      }
      if (depthWarp && (riso || movingDepth)) {
        if (movingDepth) {
          depthMix += (1 - depthMix) * (1 - Math.exp(-p.deltaTime / 180));
        }
        const gain = depthMix * pointer.strength * settings.depth;
        const shiftX =
          (1 - (2 * pointer.x) / width) * Math.min(14, width * 0.018) * gain;
        const shiftY =
          (1 - (2 * pointer.y) / height) * Math.min(9, height * 0.018) * gain;
        const frame = depthWarp(
          ctx.canvas,
          shiftX,
          shiftY,
          riso && {
            ...pointer,
            registration:
              settings.registration * (0.82 + 0.18 * Math.cos(angle)),
          },
        );
        if (frame !== ctx.canvas) ctx.drawImage(frame, 0, 0);
      }
      drawHoverInk(
        ctx,
        pointer,
        angle,
        settings.flecks,
        plate?.paper ? folioInks : inkColors,
      );
      // Keep the complete licensed-stock comps and their credits legible.
      if (useRiso && plate?.stock) {
        const [x, y, w, h] = plate.stock;
        const sx = width / print.naturalWidth;
        const sy = height / print.naturalHeight;
        ctx.drawImage(print, x, y, w, h, x * sx, y * sy, w * sx, h * sy);
      }
      drawMargins?.();
    };
    window.addEventListener(
      "resize",
      () => {
        paintedProgress = -1;
      },
      { signal },
    );
  }, host);
  signal.addEventListener("abort", () => void sketch.remove(), { once: true });
}
