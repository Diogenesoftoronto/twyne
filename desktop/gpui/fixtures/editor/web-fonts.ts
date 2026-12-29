/**
 * The web app takes its typefaces from a font service. Recorders and
 * photographs use the native app's own copies of the same faces instead, so
 * measurements are of the real letters and nothing leaves this machine.
 */
import type { BrowserContext } from "@playwright/test";

const folder = new URL("../../assets/fonts/", import.meta.url);
const faces: [family: string, file: string, weight: string, style: string][] = [
  ["Lora", "lora-Lora-wght.ttf", "400 700", "normal"],
  ["Lora", "lora-Lora-Italic-wght.ttf", "400 700", "italic"],
  ["Libre Baskerville", "librebaskerville-LibreBaskerville-wght.ttf", "400 700", "normal"],
  ["Libre Baskerville", "librebaskerville-LibreBaskerville-Italic-wght.ttf", "400 700", "italic"],
  ["DM Sans", "dmsans-DMSans-opsz-wght.ttf", "100 1000", "normal"],
  ["DM Sans", "dmsans-DMSans-Italic-opsz-wght.ttf", "100 1000", "italic"],
  ["Fraunces", "fraunces-Fraunces-SOFT-WONK-opsz-wght.ttf", "100 900", "normal"],
  ["Fraunces", "fraunces-Fraunces-Italic-SOFT-WONK-opsz-wght.ttf", "100 900", "italic"],
  ["Special Elite", "specialelite-SpecialElite-Regular.ttf", "400", "normal"],
];

export async function serveFonts(context: BrowserContext): Promise<void> {
  const css = faces
    .map(
      ([family, file, weight, style]) =>
        `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:block;src:url("https://fonts.gstatic.com/twyne/${file}") format("truetype")}`,
    )
    .join("\n");
  await context.route("https://fonts.googleapis.com/**", (route) =>
    route.fulfill({ contentType: "text/css", headers: { "access-control-allow-origin": "*" }, body: css }),
  );
  await context.route("https://fonts.gstatic.com/twyne/*", (route) => {
    const file = new URL(route.request().url()).pathname.split("/").pop()!;
    return route.fulfill({
      contentType: "font/ttf",
      headers: { "access-control-allow-origin": "*" },
      path: new URL(file, folder).pathname,
    });
  });
}
