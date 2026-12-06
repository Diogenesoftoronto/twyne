import { component$, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import herbariumUrl from "~/media/hero-herbarium-plate.webp?url";
import herbariumDepthUrl from "~/media/hero-herbarium-depth.png?url";
import collectionUrl from "~/media/hero-collection-plate.webp?url";
import collectionDepthUrl from "~/media/hero-collection-depth.png?url";
import impressionsUrl from "~/media/hero-impressions-plate.webp?url";
import impressionsDepthUrl from "~/media/hero-impressions-depth.png?url";
import distancesUrl from "~/media/hero-distances-plate.webp?url";
import distancesDepthUrl from "~/media/hero-distances-depth.png?url";
import antipodesUrl from "~/media/hero-astra-antipodes-plate.webp?url";
import antipodesDepthUrl from "~/media/hero-astra-antipodes-depth.png?url";
import observatoryUrl from "~/media/hero-astra-observatory-plate.webp?url";
import observatoryDepthUrl from "~/media/hero-astra-observatory-depth.png?url";
import printUrl from "~/media/hero-garden-type.webp?url";
import printDepthUrl from "~/media/hero-garden-depth.png?url";
import { MOTION_CHANGE_EVENT, REDUCED_MOTION_QUERY } from "~/utils/motion";
import { readGardenSettings } from "./garden-print-settings";
import type { PrintSpot } from "./garden-print-riso";
import type { GardenPrintControls } from "./garden-print-timeline";

interface HeroProof {
  artworkUrl: string;
  depthUrl: string;
  original?: boolean;
  paper?: string;
  poster?: boolean;
  spot?: PrintSpot;
  stock?: readonly [x: number, y: number, width: number, height: number];
}

export const HERO_ARTWORKS: readonly (readonly [string, HeroProof])[] = [
  [
    "herbarium",
    {
      artworkUrl: herbariumUrl,
      depthUrl: herbariumDepthUrl,
      paper: "#f2e6cd",
      spot: [0.18, 0.22, 0.115],
      poster: true,
    },
  ],
  [
    "collection",
    {
      artworkUrl: collectionUrl,
      depthUrl: collectionDepthUrl,
      spot: [0.17, 0.19, 0.1],
    },
  ],
  [
    "impressions",
    {
      artworkUrl: impressionsUrl,
      depthUrl: impressionsDepthUrl,
      paper: "#f1e4c9",
      spot: [0.17, 0.58, 0.13],
      poster: true,
    },
  ],
  [
    "distances",
    {
      artworkUrl: distancesUrl,
      depthUrl: distancesDepthUrl,
      spot: [0.206, 0.11, 0.13],
    },
  ],
  [
    "antipodes",
    {
      artworkUrl: antipodesUrl,
      depthUrl: antipodesDepthUrl,
      paper: "#f4e7ca",
      spot: [0.076, 0.27, 0.105],
    },
  ],
  [
    "observatory",
    {
      artworkUrl: observatoryUrl,
      depthUrl: observatoryDepthUrl,
      paper: "#e4e9dc",
      spot: [0.92, 0.09, 0.14],
    },
  ],
  [
    "original",
    { artworkUrl: printUrl, depthUrl: printDepthUrl, original: true },
  ],
];

const previewMedia = import.meta.env.DEV
  ? import.meta.glob<string>(
      [
        "/src/media/hero-{folio,night,athens,pressroom,macro}-plate.webp",
        "/src/media/hero-{folio,night,athens,pressroom,macro}-depth.png",
      ],
      { eager: true, import: "default", query: "?url" },
    )
  : {};

const previewProofs: ReadonlyMap<string, HeroProof> = new Map(
  import.meta.env.DEV
    ? [
        [
          "folio",
          {
            artworkUrl: previewMedia["/src/media/hero-folio-plate.webp"],
            depthUrl: previewMedia["/src/media/hero-folio-depth.png"],
            paper: "#eee6ce",
            spot: [0.514, 0.069, 0.063],
          },
        ],
        [
          "night",
          {
            artworkUrl: previewMedia["/src/media/hero-night-plate.webp"],
            depthUrl: previewMedia["/src/media/hero-night-depth.png"],
            spot: [0.821, 0.365, 0.13],
          },
        ],
        [
          "athens",
          {
            artworkUrl: previewMedia["/src/media/hero-athens-plate.webp"],
            depthUrl: previewMedia["/src/media/hero-athens-depth.png"],
            paper: "#f0dfc5",
            spot: [0.897, 0.822, 0.115],
          },
        ],
        [
          "pressroom",
          {
            artworkUrl: previewMedia["/src/media/hero-pressroom-plate.webp"],
            depthUrl: previewMedia["/src/media/hero-pressroom-depth.png"],
            paper: "#f5e4c8",
            spot: [0.144, 0.224, 0.095],
            stock: [922, 158, 246, 482],
          },
        ],
        [
          "macro",
          {
            artworkUrl: previewMedia["/src/media/hero-macro-plate.webp"],
            depthUrl: previewMedia["/src/media/hero-macro-depth.png"],
            paper: "#ead9bd",
            spot: [0.214, 0.34, 0.16],
            stock: [903, 662, 265, 128],
          },
        ],
      ]
    : [],
);

export function readHeroProof(url: URL): HeroProof | undefined {
  const name = url.searchParams.get("hero");
  const proof =
    HERO_ARTWORKS.find(([id]) => id === name)?.[1] ??
    previewProofs.get(name ?? "");
  if (!proof) return;
  const treatment = url.searchParams.get("print");
  if (treatment === "classic") return { ...proof, spot: undefined };
  if (treatment === "poster" || treatment === "overlay") {
    return { ...proof, poster: treatment === "poster" };
  }
  return proof;
}

/** The same printed plate underlies the live artwork and its static reading. */
export const HeroArtwork = component$(
  (props: Partial<GardenPrintControls> & { proof?: HeroProof }) => {
    const artworkUrl = props.proof?.artworkUrl ?? printUrl;
    const plate = useSignal<HTMLDivElement>();
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(
      async ({ cleanup }) => {
        const proof = props.proof;
        const el = plate.value;
        const print = el?.querySelector("img");
        const layer = el?.querySelector<HTMLElement>(".hero-engraving__type");
        if (!el || !print || !layer) return;
        const lifetime = new AbortController();
        cleanup(() => lifetime.abort());
        try {
          await print.decode();
        } catch {
          return;
        }
        if (lifetime.signal.aborted || !el.isConnected) return;
        el.setAttribute("data-developed", "");
        if (!("IntersectionObserver" in window)) return;

        const reduced = window.matchMedia(REDUCED_MOTION_QUERY);
        let inView = false;
        let running: AbortController | undefined;
        const saved = readGardenSettings();
        const controls = (): GardenPrintControls => ({
          settings: props.settings ?? saved,
          paused: props.paused ?? false,
          replay: props.replay ?? 0,
        });
        const head = { progress: 0, replay: props.replay ?? 0 };

        const start = async (session: AbortController) => {
          try {
            const { animateGardenPrint } = await import(
              "./garden-print-sketch"
            );
            if (!session.signal.aborted) {
              animateGardenPrint(
                layer,
                print,
                session.signal,
                controls,
                head,
                proof?.original ? undefined : proof,
              );
            }
          } catch {
            session.abort(); // The server-rendered print stays in place.
          }
        };
        const sync = () => {
          if (
            !inView ||
            document.hidden ||
            reduced.matches ||
            document.documentElement.dataset.motion !== "full"
          ) {
            running?.abort();
            running = undefined;
          } else if (!running && !lifetime.signal.aborted) {
            running = new AbortController();
            void start(running);
          }
        };
        const observer = new IntersectionObserver((entries) => {
          inView = entries[entries.length - 1].isIntersecting;
          sync();
        });
        observer.observe(el);
        const { signal } = lifetime;
        window.addEventListener(MOTION_CHANGE_EVENT, sync, { signal });
        reduced.addEventListener("change", sync, { signal });
        document.addEventListener("visibilitychange", sync, { signal });
        signal.addEventListener(
          "abort",
          () => {
            observer.disconnect();
            running?.abort();
          },
          { once: true },
        );
      },
      { strategy: "document-ready" },
    );

    return (
      <div
        ref={plate}
        class="landing-hero__photo hero-engraving"
        aria-hidden="true"
        style={{ "--engraving": `url("${artworkUrl}")` }}
      >
        <img
          src={artworkUrl}
          width={1200}
          height={800}
          alt=""
          fetchPriority="high"
          decoding="async"
        />
        <span class="hero-engraving__type" />
      </div>
    );
  },
);
