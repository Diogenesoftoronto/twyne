import type { RequestHandler } from "@qwik.dev/router";
import dossierCriticalPreloads from "virtual:dossier-critical-preloads";

/** The dossier's bundles, for routes that are about to open it in-app. */
export const onGet: RequestHandler = ({ cacheControl, json }) => {
  // The names change with every build, so a cached list could be a dead one.
  cacheControl("no-cache");
  json(200, dossierCriticalPreloads);
};
