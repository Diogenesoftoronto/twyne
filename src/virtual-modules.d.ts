declare module "virtual:dossier-critical-preloads" {
  /** /build/ URLs both dossier routes need to render; empty outside SSR builds. */
  const hrefs: string[];
  export default hrefs;
}
declare module "virtual:editor-critical-preloads" {
  /** /build/ URLs the manuscript editor needs to render; empty outside SSR builds. */
  const hrefs: string[];
  export default hrefs;
  /** The manuscript-boot.ts chunk, or "" outside SSR builds. */
  export const boot: string;
  /** The boot chunk and its static imports. */
  export const bootDeps: string[];
}
