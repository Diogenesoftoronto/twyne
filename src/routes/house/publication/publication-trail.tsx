import { component$ } from "@qwik.dev/core";

export function layoutReturnHref(folio: string) {
  return (
    "/house/publication/" +
    (folio ? "?folio=" + encodeURIComponent(folio) : "") +
    "#layout-studies"
  );
}

export const PublicationTrail = component$<{
  folio: string;
  gallery?: boolean;
}>(({ folio, gallery }) => {
  const query = folio ? "?folio=" + encodeURIComponent(folio) : "";
  return (
    <nav class="publication-trail" aria-label="Breadcrumb">
      <ol>
        <li>
          <a href={"/house/" + (query || "?scope=house")}>House</a>
        </li>
        <li>
          {gallery ? (
            <a href={layoutReturnHref(folio)}>Publication desk</a>
          ) : (
            <span aria-current="page">Publication desk</span>
          )}
        </li>
        {gallery && (
          <li>
            <span aria-current="page">House style layouts</span>
          </li>
        )}
      </ol>
    </nav>
  );
});
