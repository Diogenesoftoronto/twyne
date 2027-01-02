/**
 * Who reads a picture a writer files as reference.
 *
 * Reading the words off a picture or a scanned page takes a model that can
 * see, so unlike every other reference the picture leaves this device. This
 * module decides where it goes, the same way the rest of the room does: the
 * writer's own provider when they have one, otherwise Twyne's hosted model on
 * a signed-in account. With neither there is no reader, and the Insert sheet
 * says so instead of sending the picture anywhere.
 *
 * Both paths use the model configured for reading pictures (the
 * `scene-reading` feature), so a writer who has already chosen a model that
 * can see does not have to choose again.
 */

import type { ConvexClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import {
  hasConfiguredAiProvider,
  resolveFeatureConfig,
  runClientSceneReading,
} from "./ai-client";
import { loadAiSettingsFromIdb } from "./idb";
import { prompt } from "./prompts";
import type { PictureReader } from "./reference-intake";

/** Where a picture goes to be read, for the sheet to name before it is sent. */
export type PictureDestination = "provider" | "credit";

export interface PictureReading {
  read: PictureReader;
  destination: PictureDestination;
}

const hostedReferenceText = makeFunctionReference<
  "action",
  { about: string; imageBase64: string; mediaType: string },
  { text: string }
>("sceneMedia:referenceText");

export const referencePictureSystem = () => prompt("reference-picture-system");

/** What the reader is told about the picture; never the picture's contents. */
export function referencePicturePrompt(about: {
  name: string;
  page?: number;
  pages?: number;
}): string {
  const where =
    about.page && about.pages
      ? `, page ${about.page} of ${about.pages}`
      : about.page
        ? `, page ${about.page}`
        : "";
  return `Transcribe this picture. It is "${about.name.slice(0, 200)}"${where}.`;
}

/**
 * The reader for this writer, or null when nothing here can read a picture.
 * Resolved when the sheet opens so the destination can be shown first.
 */
export async function pictureReaderFor(
  client: ConvexClient | null | undefined,
  signedIn: boolean,
): Promise<PictureReading | null> {
  const settings = await loadAiSettingsFromIdb();
  if (
    settings &&
    hasConfiguredAiProvider(settings) &&
    resolveFeatureConfig(settings, "scene-reading")
  ) {
    return {
      destination: "provider",
      read: (picture, about) =>
        runClientSceneReading(
          {
            system: referencePictureSystem(),
            prompt: referencePicturePrompt(about),
            image: picture,
          },
          settings,
        ),
    };
  }
  if (!signedIn || !client) return null;
  return {
    destination: "credit",
    read: async (picture, about) => {
      try {
        const result = await client.action(hostedReferenceText, {
          about: referencePicturePrompt(about),
          imageBase64: picture.base64,
          mediaType: picture.mediaType,
        });
        return result.text;
      } catch {
        return null;
      }
    },
  };
}
