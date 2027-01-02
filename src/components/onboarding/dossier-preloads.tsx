import dossierCriticalPreloads from "virtual:dossier-critical-preloads";

/**
 * Fetches the dossier's bundles together while the skeleton is up, instead of
 * letting Qwik find them one render at a time.
 *
 * A script rather than plain links: a frame only runs once the stylesheet is
 * in, so waiting for one keeps these requests from delaying the skeleton.
 * Empty in dev and in the browser build, where it renders nothing.
 *
 * Inline function rather than `component$`, so it costs no bundle of its own.
 */
export const DossierPreloads = () =>
  dossierCriticalPreloads.length > 0 ? (
    <script
      dangerouslySetInnerHTML={`requestAnimationFrame(function(){setTimeout(function(){${JSON.stringify(
        dossierCriticalPreloads,
      )}.forEach(function(href){var link=document.createElement("link");link.rel="modulepreload";link.href=href;document.head.appendChild(link)})},0)})`}
    />
  ) : null;
