import { component$ } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import "./folio-binder.css";

interface FolioBinderProps {
  folioId: string | null;
  current: "house" | "brief" | "draft";
  hasBrief: boolean | null;
}

export function draftHref(folioId: string | null) {
  return folioId ? `/editor/?folio=${encodeURIComponent(folioId)}` : "/editor/";
}

/** The folio’s shared navigation between Brief, House, and Desk. */
export const FolioBinder = component$<FolioBinderProps>((props) => {
  const query = props.folioId
    ? `?folio=${encodeURIComponent(props.folioId)}`
    : "";
  const sections = [
    {
      id: "brief",
      label: "Brief",
      href: `/dossier/${props.hasBrief ? "refine" : "create"}/${query}`,
    },
    {
      id: "house",
      label: "House",
      href: `/house/${query || "?scope=house"}`,
    },
    // An unfiled piece has no manuscript yet, so it has no desk to land on.
    ...(props.folioId
      ? [{ id: "draft", label: "Desk", href: draftHref(props.folioId) }]
      : []),
  ];
  return (
    <nav
      aria-label="Folio binder"
      class="folio-binder"
      data-current={props.current}
    >
      {sections.map((section) =>
        section.id === props.current ? (
          <span
            key={section.id}
            class="folio-binder__tab"
            data-tab={section.id}
            aria-current="page"
          >
            {section.label}
          </span>
        ) : section.id === "brief" && props.hasBrief === null ? (
          <span
            key={section.id}
            class="folio-binder__tab"
            role="link"
            data-tab={section.id}
            aria-disabled="true"
            aria-busy="true"
            title="Opening brief…"
          >
            {section.label}
          </span>
        ) : (
          <Link
            key={section.id}
            class="folio-binder__tab"
            data-tab={section.id}
            href={section.href}
          >
            {section.label}
          </Link>
        ),
      )}
    </nav>
  );
});
