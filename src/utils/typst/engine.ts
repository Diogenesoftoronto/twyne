/**
 * The typesetter itself: Typst's compiler and renderer with the fonts a job
 * asks for. Only workers import this.
 */
import {
  createTypstCompiler,
  createTypstFontBuilder,
  type TypstWorld,
} from "@myriaddreamin/typst.ts/compiler";
import {
  disableDefaultFontAssets,
  withAccessModel,
  withPackageRegistry,
} from "@myriaddreamin/typst.ts/options.init";
import { MemoryAccessModel } from "@myriaddreamin/typst.ts/fs/memory";
import {
  createTypstRenderer,
  type RenderSession,
} from "@myriaddreamin/typst.ts/renderer";
import compilerWasmUrl from "@myriaddreamin/typst-ts-web-compiler/wasm?url";
import rendererWasmUrl from "@myriaddreamin/typst-ts-renderer/wasm?url";
import { BASE_FILES } from "../design/faces";
import { fetchFont } from "../design/font-files";
import { cutPage } from "./cut-page";
import { TwynePackageRegistry } from "./packages";
import type {
  PageSize,
  TypstCompileRequest,
  TypstDiagnostic,
  TypstFailure,
} from "./protocol";

class TypesettingError extends Error {
  damaged: string[] = [];
  constructor(
    message: string,
    readonly diagnostics: TypstDiagnostic[] = [],
  ) {
    super(message);
  }
}

/** What a worker answers when a job fails. */
export function failure(error: unknown, otherwise: string): TypstFailure {
  const { diagnostics, damaged } =
    error instanceof TypesettingError ? error : new TypesettingError("");
  return {
    type: "error",
    message: error instanceof Error ? error.message : otherwise,
    diagnostics,
    damaged,
  };
}

interface Diagnosed {
  diagnostics?: (TypstDiagnostic & { severity: string })[];
}

/** Throw what went wrong, in the compiler's words and places. */
function check(result: Diagnosed & { result?: unknown }): void {
  const all = result.diagnostics ?? [];
  if (!result.result) {
    const errors = all.filter((item) => item.severity === "error");
    throw new TypesettingError(
      errors
        .map((item) => item.message)
        .filter(Boolean)
        .join("; ") || "The typesetter could not create a PDF.",
      errors.map(({ package: from, path, range, message }) => ({
        package: from,
        path,
        range,
        message,
      })),
    );
  }
}

/** What the compiler says of a picture it cannot read. */
const BAD_PICTURE =
  /failed to (?:decode|parse|load) (?:image|SVG)|unknown image format|file is too large|not valid utf-8/i;

const NO_GLYPH =
  /missing glyph|no glyph|does not contain.*glyph|no font found for|no font.*supports.*character/i;

/** The PDF, unless some of the writer's text is missing from it. */
function whole(result: Diagnosed & { result?: Uint8Array }): Uint8Array {
  check(result);
  if (result.diagnostics?.some((item) => NO_GLYPH.test(item.message)))
    throw new TypesettingError(
      "The bundled fonts cannot display part of this manuscript. Use PDF… to export it with your editor fonts.",
    );
  return result.result!;
}

export interface Typeset {
  vector: Uint8Array;
  sizes: PageSize[];
}

export class Engine {
  private readonly compiler = createTypstCompiler();
  private readonly files = new MemoryAccessModel();
  private readonly registry = new TwynePackageRegistry(this.files);
  private readonly renderer = createTypstRenderer();
  private readonly fonts = new Map<string, Uint8Array>();
  private readonly pictures = new Set<string>();
  private ready: Promise<void> | null = null;
  private drawing: Promise<void> | null = null;

  private start() {
    return (this.ready ??= this.compiler.init({
      getModule: () => compilerWasmUrl,
      beforeBuild: [
        // Or the library fetches a set of faces from a public server first.
        disableDefaultFontAssets(),
        withAccessModel(this.files),
        withPackageRegistry(this.registry),
      ],
    }));
  }

  /** Add what is missing. Faces stay in the case for the next job. */
  private async setFonts(request: TypstCompileRequest) {
    const wanted = [...new Set([...BASE_FILES, ...(request.fonts ?? [])])];
    const missing = wanted.filter((name) => !this.fonts.has(name));
    const own = (request.ownFonts ?? []).filter(
      (font) => !this.fonts.has(font.path),
    );
    if (!missing.length && !own.length) return;
    const loaded = await Promise.all(missing.map(fetchFont));
    missing.forEach((name, index) => this.fonts.set(name, loaded[index]));
    for (const font of own) this.fonts.set(font.path, font.bytes);
    const builder = createTypstFontBuilder();
    await builder.init({ getModule: () => compilerWasmUrl });
    for (const bytes of this.fonts.values()) await builder.addFontData(bytes);
    await builder.build((resolver) => {
      this.compiler.setFonts(resolver);
      return Promise.resolve();
    });
  }

  /** Run a job and use what it made. A bad picture is reported by its path. */
  private async compile<T, U>(
    request: TypstCompileRequest,
    run: (world: TypstWorld) => Promise<T>,
    use: (made: T) => U,
  ): Promise<U> {
    await this.start();
    await this.setFonts(request);
    for (const [spec, bytes] of request.packages ?? [])
      this.registry.archives.set(spec, bytes);
    for (const asset of request.assets) {
      this.compiler.mapShadow(asset.path, asset.bytes);
      this.pictures.add(asset.path);
    }
    this.compiler.addSource("/main.typ", request.source);
    const made = await this.compiler.runWithWorld(
      { mainFilePath: "/main.typ", inputs: {} },
      run,
    );
    try {
      return use(made);
    } catch (error) {
      if (error instanceof TypesettingError && BAD_PICTURE.test(error.message))
        error.damaged = await this.damaged(request.source);
      throw error;
    }
  }

  /** The compiler does not say which picture it means, so ask it of each. */
  private async damaged(source: string): Promise<string[]> {
    const found: string[] = [];
    for (const path of this.pictures) {
      if (!source.includes(path)) continue;
      this.compiler.addSource("/picture.typ", `#image("${path}")`);
      const alone: Diagnosed & { result?: unknown } =
        await this.compiler.runWithWorld(
          { mainFilePath: "/picture.typ", inputs: {} },
          (world) => world.vector({ diagnostics: "full" }),
        );
      if (!alone.result) found.push(path);
    }
    return found;
  }

  pdf(request: TypstCompileRequest): Promise<Uint8Array> {
    return this.compile(
      request,
      (world) => world.pdf({ diagnostics: "full" }),
      whole,
    );
  }

  /** A PDF and a drawing of the same pages, from one reading of the piece. */
  async proof(
    request: TypstCompileRequest,
  ): Promise<{ pdf: Uint8Array; svg: string; sizes: PageSize[] }> {
    const { pdf, vector } = await this.compile(
      request,
      async (world) => ({
        pdf: await world.pdf({ diagnostics: "full" }),
        vector: await world.vector({ diagnostics: "full" }),
      }),
      (made) => {
        check(made.vector);
        return { pdf: whole(made.pdf), vector: made.vector.result! };
      },
    );
    return {
      pdf,
      svg: await this.svg(vector),
      sizes: await this.sizes(vector),
    };
  }

  async typeset(
    request: TypstCompileRequest,
    query?: string,
  ): Promise<Typeset & { found: unknown[] }> {
    const { vector, found } = await this.compile(
      request,
      async (world) => {
        const vector = await world.vector({ diagnostics: "full" });
        return {
          vector,
          found:
            query && vector.result
              ? await world.query<unknown[]>({
                  selector: query,
                  field: "value",
                })
              : [],
        };
      },
      ({ vector, found }) => {
        check(vector);
        return { vector: vector.result!, found };
      },
    );
    return { vector, sizes: await this.sizes(vector), found };
  }

  private sizes(vector: Uint8Array): Promise<PageSize[]> {
    return this.session(vector, (session) =>
      Promise.resolve(
        session
          .retrievePagesInfo()
          .map(({ width, height }) => ({ width, height })),
      ),
    );
  }

  private async session<T>(
    vector: Uint8Array,
    use: (session: RenderSession) => Promise<T>,
  ): Promise<T> {
    await (this.drawing ??= this.renderer.init({
      getModule: () => rendererWasmUrl,
    }));
    return this.renderer.runWithSession(
      { format: "vector", artifactContent: vector },
      use,
    );
  }

  /** The whole document as one drawing. */
  svg(vector: Uint8Array): Promise<string> {
    return this.session(vector, (session) =>
      session.renderSvg({
        data_selection: { body: true, defs: true, css: true, js: false },
      }),
    );
  }

  /** One page on its own, or the top of it, without drawing the others. */
  page(
    { vector, sizes }: Typeset,
    index: number,
    height = sizes[index].height,
  ): Promise<string> {
    const size = { width: sizes[index].width, height };
    const top = sizes
      .slice(0, index)
      .reduce((sum, page) => sum + page.height, 0);
    return this.session(vector, (session) =>
      Promise.resolve(
        cutPage(
          session.renderSvgDiff({
            window: {
              lo: { x: 0, y: top + 1 },
              hi: { x: size.width, y: top + size.height - 1 },
            },
          }),
          top,
          size,
        ),
      ),
    );
  }
}
