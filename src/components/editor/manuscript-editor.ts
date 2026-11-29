/**
 * The manuscript editor's Tiptap configuration, shared by the two places an
 * editor can be built:
 *
 *  - TwyneEditor, when it mounts without an earlier editor to adopt;
 *  - manuscript-boot.ts, which builds the same editor as soon as the page's
 *    draft sheet is up, before the workspace UI has rendered, so the writer
 *    is in the real editor (schema, shortcuts, history) within moments.
 *
 * Everything the configuration needs from the component (image uploads, the
 * margin widgets' identities, saving on update) goes through late bindings,
 * so an early editor can be adopted by TwyneEditor without being rebuilt.
 */
import type { Editor, EditorOptions } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Highlight } from "@tiptap/extension-highlight";
import { Underline } from "@tiptap/extension-underline";
import { TextAlign } from "@tiptap/extension-text-align";
import { Link as TiptapLink } from "@tiptap/extension-link";
import { Typography } from "@tiptap/extension-typography";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import { TextStyleKit } from "@tiptap/extension-text-style";
import { Subscript } from "@tiptap/extension-subscript";
import { Superscript } from "@tiptap/extension-superscript";
import { InFlowAnchor } from "./extensions/in-flow-anchor";
import { CommentMark } from "./extensions/comment-mark";
import { PersonaNoteMark } from "./extensions/persona-note-mark";
import { SuggestionMark } from "./extensions/suggestion-mark";
import { MermaidDiagram } from "./extensions/mermaid-node";
import { InlineNoteNode } from "./extensions/inline-note-popover";
import { FindReplace } from "./extensions/find-replace";
import { Alternatives } from "./extensions/alternatives";
import { MathExtensions } from "./extensions/math";
import { SectionReorder } from "./extensions/section-reorder";
import { WetInk } from "./extensions/wet-ink";
import { RemoteCursors } from "./extensions/remote-cursors";
import { Indent } from "./extensions/indent";
import { MarkAnchorWidgets } from "./extensions/mark-anchor-widgets";
import {
  LivingDeskDecorations,
  QuickReview,
} from "./extensions/review-decorations";
import { PageBreakNode } from "./extensions/page-break-node";
import { EditorialRoles } from "./extensions/editorial-roles";
import { CodeBlockLines } from "./extensions/code-block-lines";
import { RawTypst, RawTypstInline } from "./extensions/raw-typst";
import { ParagraphFormat } from "./extensions/paragraph-format";
import { IlluminatedInitial } from "./extensions/illuminated-initial";
import { createTableCoreExtensions } from "./table-core";
import { TableCellFormat } from "./extensions/table-cell-format";
import { SlashCommand } from "./extensions/slash-command";
import { ImageNode } from "./extensions/image-node";
import type { ImageUploadAdapter } from "../../utils/image-upload";
import type { resolveOpeningInitial } from "../../types";

type AnchorIdentity = {
  personaId: string;
  name: string;
  color?: string;
  imageUrl?: string;
};

/** What the editor needs from its host component. */
export interface ManuscriptBindings {
  uploadAdapter: ImageUploadAdapter;
  onUploadError: (error: Error) => void;
  writer: () => AnchorIdentity;
  personas: () => AnchorIdentity[];
  onUpdate: (editor: Editor) => void;
}

const offline: ImageUploadAdapter = {
  mode: "offline",
  upload: () =>
    Promise.reject(
      new Error("The editor is still opening. Try again shortly."),
    ),
};

/**
 * Bindings that can be replaced after the editor exists. Until TwyneEditor
 * binds the real ones, uploads wait for it and updates are only reported to
 * `onEarlyUpdate` (the early editor uses that to keep a crash-mirror copy).
 */
export function createLateBindings(
  onEarlyUpdate: (editor: Editor) => void = () => {},
) {
  let current: ManuscriptBindings = {
    uploadAdapter: offline,
    onUploadError: () => {},
    writer: () => ({ personaId: "writer", name: "You" }),
    personas: () => [],
    onUpdate: onEarlyUpdate,
  };
  const bindings: ManuscriptBindings = {
    uploadAdapter: {
      get mode() {
        return current.uploadAdapter.mode;
      },
      upload: (file, onProgress) =>
        current.uploadAdapter.upload(file, onProgress),
    } as ImageUploadAdapter,
    onUploadError: (error) => current.onUploadError(error),
    writer: () => current.writer(),
    personas: () => current.personas(),
    onUpdate: (editor) => current.onUpdate(editor),
  };
  return {
    bindings,
    bind: (next: ManuscriptBindings) => {
      current = next;
    },
  };
}

/** Tiptap options for the manuscript; the caller adds element and content. */
export function manuscriptEditorOptions(
  bindings: ManuscriptBindings,
  openingInitial: ReturnType<typeof resolveOpeningInitial>,
): Partial<EditorOptions> {
  return {
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        // Replaced by CodeBlockLines, which adds highlighted lines.
        codeBlock: false,
        // Configured explicitly below so there is one extension name
        // and one command surface for each feature.
        link: false,
        underline: false,
        // `color: false` suppresses prosemirror-dropcursor's inline
        // background so the whole appearance comes from the stylesheet.
        // The default is a 1px `currentColor` hairline, which is nearly
        // invisible against body text — and this caret is the only thing
        // telling a writer where their dragged selection will land.
        dropcursor: {
          color: false,
          width: 2,
          class: "twyne-dropcursor",
        },
      }),
      ImageNode.configure({
        uploadAdapter: bindings.uploadAdapter,
        onUploadError: (error) => bindings.onUploadError(error),
      }),
      ...createTableCoreExtensions({ resizable: true }),
      TableCellFormat,
      Placeholder.configure({
        placeholder:
          "Begin writing from the brief. The room of editors is listening...",
      }),
      Highlight.configure({ multicolor: true }),
      Underline,
      Subscript,
      Superscript,
      // Line height is a paragraph property, not a character one — a
      // writer setting "double spaced" means the whole paragraph, not
      // the three words they had selected. The rest of the kit stays on
      // the default textStyle mark, where it belongs.
      TextStyleKit.configure({
        // TipTap 3.22's bundled LineHeight command always writes a
        // textStyle mark even when configured with paragraph types.
        // ParagraphFormat owns line height so a three-word selection
        // cannot make half a paragraph "double spaced".
        lineHeight: false,
      }),
      TextAlign.configure({
        types: ["heading", "paragraph"],
        alignments: ["left", "center", "right", "justify"],
      }),
      TiptapLink.configure({
        openOnClick: true,
        autolink: true,
        HTMLAttributes: {
          class: "editor-link",
          target: "_blank",
          rel: "noopener noreferrer",
        },
      }),
      Typography,
      IlluminatedInitial.configure({ settings: openingInitial }),
      TaskList.configure({
        HTMLAttributes: { class: "twyne-task-list" },
      }),
      TaskItem.configure({ nested: true }),
      CommentMark,
      PersonaNoteMark,
      SuggestionMark,
      MermaidDiagram,
      InlineNoteNode,
      RemoteCursors.configure({ cursors: [] }),
      MarkAnchorWidgets.configure({
        writer: () => bindings.writer(),
        personas: () => bindings.personas(),
      }),
      QuickReview,
      InFlowAnchor,
      LivingDeskDecorations,
      Indent,
      FindReplace,
      Alternatives,
      SlashCommand,
      ...MathExtensions,
      SectionReorder,
      WetInk,
      ParagraphFormat,
      PageBreakNode,
      ...EditorialRoles,
      CodeBlockLines,
      RawTypst,
      RawTypstInline,
    ],
    editorProps: {
      attributes: {
        class: "ProseMirror",
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const coords = { left: event.clientX, top: event.clientY };
        const pos = view.posAtCoords(coords);
        if (!pos) return false;

        const html = event.dataTransfer?.getData("text/html");
        if (html) {
          if (html.includes("<table") || html.includes("<img")) {
            const tempDiv = document.createElement("div");
            tempDiv.innerHTML = html;
            const img = tempDiv.querySelector("img");
            if (img?.src) {
              const node = view.state.schema.nodes.image.create({
                src: img.src,
                alt: img.alt || "",
              });
              const tr = view.state.tr.insert(pos.pos, node);
              view.dispatch(tr);
              return true;
            }
          }
        }

        return false;
      },
    },
    onUpdate: ({ editor }) => bindings.onUpdate(editor),
  };
}
