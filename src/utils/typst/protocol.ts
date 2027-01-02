export interface TypstAssetBytes {
  path: string;
  bytes: Uint8Array;
}

export interface TypstCompileRequest {
  source: string;
  assets: TypstAssetBytes[];
  /** Font files by name, from `src/assets/typst`. */
  fonts?: readonly string[];
  /** Fonts the House keeps on this device; `path` is the name a face gives. */
  ownFonts?: readonly TypstAssetBytes[];
  /** Prefetched Typst Universe archives, keyed `name:version`. */
  packages?: [string, Uint8Array][];
}

/** A compiler error. `range` is `line:column-line:column`, zero-based, in `path`. */
export interface TypstDiagnostic {
  package: string;
  path: string;
  range: string;
  message: string;
}

export interface TypstFailure {
  type: "error";
  message: string;
  diagnostics?: TypstDiagnostic[];
  /** Paths of the pictures that could not be read. */
  damaged?: string[];
}

export interface PageSize {
  width: number;
  height: number;
}

export type TypstCompileResponse =
  | { type: "progress"; message: string }
  | {
      type: "pdf";
      bytes: Uint8Array;
      svg?: string;
      pageSizes?: PageSize[];
    }
  | TypstFailure;

/* ── The composing room's press, which stays warm ──────────────────────── */

export type PressRequest = { id: number } & (
  | {
      /** Typeset a piece and keep it, so its pages can be drawn one by one. */
      type: "set";
      /** A newer job in the same lane replaces one that has not started. */
      lane: string;
      job: TypstCompileRequest;
    }
  | { type: "page"; set: number; index: number }
  /** One small sheet, drawn at once and not kept. */
  | {
      type: "specimen";
      job: TypstCompileRequest;
      page: number;
      /** Draw only this much of the page, in points from its head. */
      height?: number;
    }
  /** Forget the specimens nobody is waiting for any more. */
  | { type: "drop" }
  | { type: "pdf"; job: TypstCompileRequest }
);

export type PressResponse = { id: number } & (
  | { type: "set"; sizes: PageSize[]; marks: unknown[]; ms: number }
  | { type: "drawn"; svg: string }
  | { type: "pdf"; bytes: Uint8Array }
  | { type: "replaced" }
  | TypstFailure
);
