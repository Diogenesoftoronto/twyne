import { parseFragment, serialize, type DefaultTreeAdapterTypes } from "parse5";
import { v } from "convex/values";

export const publicationTheme = v.union(
  v.literal("paper"),
  v.literal("midnight"),
  v.literal("linen"),
);
export const styleFields = {
  required: v.array(v.string()),
  banned: v.array(v.string()),
  theme: publicationTheme,
};

const blocks = new Set(
  "p div h1 h2 h3 h4 h5 h6 li br tr td blockquote".split(" "),
);
const forbidden = new Set(
  "script style iframe object embed form input button template link meta base textarea audio video noscript".split(
    " ",
  ),
);
type HtmlNode = DefaultTreeAdapterTypes.ChildNode;

export function sanitizeHtml(html: string) {
  const root = parseFragment(html);
  function clean(children: HtmlNode[]): HtmlNode[] {
    return children.filter((node) => {
      if (!("tagName" in node)) return node.nodeName === "#text";
      if (
        node.namespaceURI !== "http://www.w3.org/1999/xhtml" ||
        forbidden.has(node.tagName)
      )
        return false;
      node.attrs = node.attrs.filter((attribute) => {
        const { name, value } = attribute;
        if (name === "style") {
          // Retain the editor's inline typography and table dimensions on reading pages.
          attribute.value = value
            .split(";")
            .map((part) => part.trim())
            .filter(
              (part) =>
                /^(?:text-align|text-indent|line-height|font-(?:size|style|weight|family)|color|background-color|text-decoration|vertical-align|width|height)\s*:\s*[\w\s#.,%'"()-]+$/i.test(
                  part,
                ) && !/url\s*\(|expression\s*\(/i.test(part),
            )
            .join("; ");
          return !!attribute.value;
        }
        if (name === "href" || name === "src") {
          const url = value.replace(/[\u0000-\u0020]/g, "");
          return (
            !/^[a-z][a-z0-9+.-]*:/i.test(url) ||
            /^(https?:|mailto:)/i.test(url) ||
            (node.tagName === "img" &&
              /^data:image\/(png|jpeg|gif|webp);base64,/i.test(url))
          );
        }
        return (
          [
            "alt",
            "title",
            "id",
            "lang",
            "dir",
            "colspan",
            "rowspan",
            "start",
            "class",
          ].includes(name) || name.startsWith("data-")
        );
      });
      node.childNodes = clean(node.childNodes);
      return true;
    });
  }
  root.childNodes = clean(root.childNodes);
  return serialize(root);
}
export function manuscriptText(html: string) {
  function text(node: HtmlNode): string {
    if ("value" in node) return node.value;
    if (!("tagName" in node) || forbidden.has(node.tagName)) return "";
    const content = node.childNodes.map(text).join("");
    return blocks.has(node.tagName) ? "\n" + content + "\n" : content;
  }
  return parseFragment(html)
    .childNodes.map(text)
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function styleFindings(
  text: string,
  rules: { required: string[]; banned: string[] },
) {
  const normalized = text.normalize("NFKC").replace(/\s+/gu, " ");
  const contains = (term: string) =>
    new RegExp(
      "(?<![\\p{L}\\p{M}\\p{N}_])" +
        term
          .normalize("NFKC")
          .trim()
          .replace(/\s+/gu, " ")
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
        "(?![\\p{L}\\p{M}\\p{N}_])",
      "iu",
    ).test(normalized);
  return [
    ...rules.required
      .filter((term) => !contains(term))
      .map((term) => "Missing required term: " + term),
    ...rules.banned.filter(contains).map((term) => "Banned phrase: " + term),
  ];
}
