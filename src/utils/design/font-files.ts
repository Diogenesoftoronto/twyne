/** Where the typefaces that travel with Twyne are served from. */
export const FONT_URLS = new Map(
  Object.entries(
    import.meta.glob("../../assets/typst/*.{otf,ttf}", {
      eager: true,
      import: "default",
      query: "?url",
    }) as Record<string, string>,
  ).map(([path, url]) => [path.split("/").at(-1)!, url]),
);

export async function fetchFont(name: string): Promise<Uint8Array> {
  const url = FONT_URLS.get(name);
  const response = url ? await fetch(url) : null;
  if (!response?.ok)
    throw new Error(
      "A typeface could not be loaded. Check your connection and try again.",
    );
  return new Uint8Array(await response.arrayBuffer());
}
