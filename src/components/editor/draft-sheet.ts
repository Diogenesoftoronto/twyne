/**
 * The draft sheet: the saved manuscript, editable before the editor arrives.
 *
 * Opening /editor/ needs about two megabytes of editing code (ProseMirror,
 * the manuscript's extensions, the compositor). On a phone that takes
 * seconds, while the writer's words are already on the device. The inline
 * script below runs as soon as the editor page's HTML is parsed: it reads the
 * active folio straight from IndexedDB and lays it out as a plain
 * contenteditable sheet with the manuscript's typography, so the writer can
 * read and type at once.
 *
 * When the real editor mounts it adopts the sheet (`takeDraftSheet`): edits
 * typed into the sheet become the editor's initial content and are saved as
 * an ordinary edit, the caret moves to the same character, and the sheet is
 * removed in the same task, so no keystroke falls between the two. If the
 * page is left first, sheet edits go to the crash mirror the editor already
 * recovers on its next open.
 *
 * The sheet lives outside Qwik's tree (appended to <body>) so hydration and
 * re-rendering never touch it.
 */
import type { Folio } from "../../types";
import { writeCrashMirror } from "../../utils/crash-mirror";

export const DRAFT_SHEET_ID = "twyne-draft-sheet";

export interface DraftSheetHandle {
  folioId: string;
  el: HTMLElement;
  wrap: HTMLElement;
  dirty: boolean;
}

/** A real editor built early by manuscript-boot.ts, awaiting adoption. */
export interface EarlyEditorHandle {
  folioId: string;
  editor: import("@tiptap/core").Editor;
  wrap: HTMLElement;
  dirty: boolean;
  bind: (bindings: import("./manuscript-editor").ManuscriptBindings) => void;
}

declare global {
  interface Window {
    __twyneEarlyEditor?: EarlyEditorHandle;
    __twyneBootManuscript?: () => void;
    __twyneWorkspaceBoot?: WorkspaceBoot;
    __twyneDraftSheet?: DraftSheetHandle;
    /** Set when the real editor has mounted; the sheet must not appear after. */
    __twyneEditorMounted?: boolean;
  }
}

/**
 * Self-contained ES2017 for an inline <script>; it must not import anything.
 * `defaultGeometry` (canvas custom properties for the default layout) sizes
 * the sheet until the editor has recorded the folio's own geometry.
 * Mirrors the route's folio choice (active folio, else the first) and the
 * crash-mirror rule (a newer emergency copy wins). Does nothing for shared
 * links, an empty drawer, or when IndexedDB is unavailable.
 */
const GEOMETRY_KEY = "twyne:draft-sheet-geometry";

export function draftSheetScript(
  defaultGeometry: Record<string, string>,
  preloads: readonly string[] = [],
  boot = "",
  bootDeps: readonly string[] = [],
) {
  return `(function(){
var GEOMETRY=${JSON.stringify(defaultGeometry)},PRELOADS=${JSON.stringify(preloads)},BOOT=${JSON.stringify(boot)},BOOT_DEPS=${JSON.stringify(bootDeps)};
var h2=false;try{var nav=performance.getEntriesByType("navigation")[0];h2=!!nav&&/^h[23]/.test(nav.nextHopProtocol||"")}catch(e){}
function link(href){var l=document.createElement("link");l.rel="modulepreload";l.href=href;document.head.appendChild(l)}
var fetching=false,booted=false,rest=false;
function preloadRest(){if(rest||!h2)return;rest=true;var skip={};for(var b=0;b<BOOT_DEPS.length;b++)skip[BOOT_DEPS[b]]=1;
for(var p=0;p<PRELOADS.length;p++)if(!skip[PRELOADS[p]])link(PRELOADS[p])}
function fetchBoot(){if(fetching||!h2||!BOOT)return;fetching=true;
for(var d=0;d<BOOT_DEPS.length;d++)link(BOOT_DEPS[d]);
import(BOOT).then(tryBoot).catch(preloadRest);setTimeout(preloadRest,2500)}
function tryBoot(){if(booted||!window.__twyneBootManuscript||!window.__twyneDraftSheet)return;booted=true;
try{window.__twyneBootManuscript()}catch(e){}setTimeout(preloadRest,0)}
try{
if(window.__twyneDraftSheet||!window.indexedDB||/[?&](?:shared|folio)=/.test(location.search))return;
var req=indexedDB.open("twyne");
req.onupgradeneeded=function(){try{req.transaction.abort()}catch(e){}};
req.onerror=function(){};
req.onsuccess=function(){
var db=req.result;db.onversionchange=function(){db.close()};
var need=["meta","folios","folio-content"];
for(var i=0;i<need.length;i++)if(!db.objectStoreNames.contains(need[i])){db.close();return}
var t=db.transaction(need,"readonly"),active=null,activeRaw=null,folios=null;
var done=function(){
if(active===null||folios===null)return;
if(!folios.length){db.close();return}
fetchBoot();
var id=null;for(var j=0;j<folios.length;j++)if(folios[j].id===active)id=active;
if(!id)id=folios[0].id;
var g=t.objectStore("folio-content").get(id);
g.onsuccess=function(){db.close();
window.__twyneWorkspaceBoot={folios:folios,activeFolioId:typeof activeRaw==="string"?activeRaw:null,folioId:id,html:g.result&&typeof g.result.html==="string"?g.result.html:""};
try{mount(id,g.result)}catch(e){}};
};
var m=t.objectStore("meta").get("active-folio-id");
m.onsuccess=function(){activeRaw=m.result&&m.result.value;active=activeRaw||"";done()};
var f=t.objectStore("folios").getAll();
f.onsuccess=function(){folios=f.result||[];done()};
};
function clean(html){
var tpl=document.createElement("template");tpl.innerHTML=html;
var bad=tpl.content.querySelectorAll("script,iframe,object,embed,style,link,meta,form");
for(var i=0;i<bad.length;i++)bad[i].remove();
var all=tpl.content.querySelectorAll("*");
for(var k=0;k<all.length;k++){var el=all[k];for(var a=el.attributes.length-1;a>=0;a--){var n=el.attributes[a].name,v=el.attributes[a].value;
if(/^on/i.test(n)||/^\\s*javascript:/i.test(v)||n==="contenteditable")el.removeAttribute(n)}}
return tpl.innerHTML;
}
function mount(id,record){
if(window.__twyneDraftSheet||window.__twyneEditorMounted||document.getElementById("${DRAFT_SHEET_ID}"))return;
var html=record&&typeof record.html==="string"?record.html:"";
try{var mirror=JSON.parse(localStorage.getItem("twyne:draft-crash-mirror")||"null");
if(mirror&&mirror.folioId===id&&typeof mirror.html==="string"&&(!record||mirror.savedAt>=record.updatedAt))html=mirror.html}catch(e){}
var wrap=document.createElement("div");
wrap.setAttribute("data-draft-sheet","");
wrap.style.cssText="position:fixed;inset:0;z-index:30;overflow:auto;contain:strict;background:var(--color-paper-soft,#fbf5e8)";
var page=document.createElement("div");
var geometry=GEOMETRY,zen=true,paged=false;
try{var saved=JSON.parse(localStorage.getItem("${GEOMETRY_KEY}")||"null");
if(saved&&saved.folioId===id&&saved.vars){geometry=saved.vars;zen=saved.zen!==false;paged=saved.paginated===true}}catch(e){}
page.className="mx-auto twyne-editor page-canvas relative"+(zen?" zen-mode":"")+(paged?" is-paginated":"");
page.style.cssText="max-width:var(--doc-width,48rem);margin-top:37px;padding:max(var(--ornament-clearance,0px),var(--doc-pad-y,2.5rem)) max(var(--ornament-clearance,0px),var(--doc-pad-right,3rem)) max(var(--ornament-clearance,0px),var(--doc-pad-bottom,4rem)) max(var(--ornament-clearance,0px),var(--doc-pad-left,3rem))";
for(var name in geometry)if(/^--(doc|page)-/.test(name))page.style.setProperty(name,geometry[name]);
if(paged)page.style.width="var(--page-w)";
var el=document.createElement("div");
el.id="${DRAFT_SHEET_ID}";el.className="ProseMirror";
el.setAttribute("contenteditable","true");el.setAttribute("role","textbox");
el.setAttribute("aria-multiline","true");el.setAttribute("aria-label","Manuscript");
el.spellcheck=true;
el.innerHTML=clean(html)||"<p><br></p>";
var css=document.createElement("style");
css.textContent="#${DRAFT_SHEET_ID}>*{content-visibility:auto;contain-intrinsic-size:auto 3.6em}";
wrap.appendChild(css);
page.appendChild(el);wrap.appendChild(page);document.body.appendChild(wrap);
var handle={folioId:id,el:el,wrap:wrap,dirty:false};
window.__twyneDraftSheet=handle;
var timer=0;
var save=function(){timer=0;if(!handle.dirty||window.__twyneDraftSheet!==handle)return;
try{localStorage.setItem("twyne:draft-crash-mirror",JSON.stringify({folioId:id,html:el.innerHTML,savedAt:Date.now()}))}catch(e){}};
el.addEventListener("input",function(){handle.dirty=true;if(!timer)timer=setTimeout(save,800)});
addEventListener("pagehide",save);
document.addEventListener("visibilitychange",function(){if(document.visibilityState==="hidden")save()});
if(window.performance&&performance.mark)performance.mark("twyne:draft-sheet");
tryBoot();if(!h2||!BOOT)requestAnimationFrame(function(){setTimeout(preloadRest,0)});
}
}catch(e){}
})();`;
}

/**
 * Remember the canvas geometry the editor applied for a folio, so the next
 * draft sheet lays the text out at the same measure and the hand-over does
 * not reflow the page.
 */
export function rememberDraftSheetGeometry(
  folioId: string | null | undefined,
  vars: Record<string, string>,
  view: { zen: boolean; paginated: boolean },
): void {
  if (typeof window === "undefined" || !folioId) return;
  try {
    localStorage.setItem(
      GEOMETRY_KEY,
      JSON.stringify({ folioId, vars, ...view }),
    );
  } catch {
    // Storage may be denied; the sheet falls back to the default layout.
  }
}

/** Characters of text before the caret, if the caret is inside `root`. */
export function caretTextOffset(root: HTMLElement): number | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.endContainer)) return null;
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.endContainer, range.endOffset);
  return before.toString().length;
}

/** What the draft-sheet script read from IndexedDB, for the editor route. */
export interface WorkspaceBoot {
  folios: Folio[];
  activeFolioId: string | null;
  folioId: string;
  /** The stored manuscript for `folioId` (before any crash-mirror copy). */
  html: string;
}

/** The draft sheet's IndexedDB read, without consuming it. */
export function peekWorkspaceBoot(): WorkspaceBoot | null {
  if (typeof window === "undefined") return null;
  return window.__twyneWorkspaceBoot ?? null;
}

/**
 * Take the draft sheet's IndexedDB read (once), so the editor route can open
 * the workspace without reading the same records again on a busy main
 * thread. Null when the script did not run or has not finished.
 */
export function takeWorkspaceBoot(): WorkspaceBoot | null {
  if (typeof window === "undefined") return null;
  const boot = window.__twyneWorkspaceBoot ?? null;
  window.__twyneWorkspaceBoot = undefined;
  return boot;
}

export interface AdoptedDraftSheet {
  /** The sheet's HTML when the writer typed into it; otherwise null. */
  html: string | null;
  /** Text offset of the caret, when the sheet had focus. */
  caret: number | null;
  /** Remove the sheet. Call once the editor is in the document. */
  remove: () => void;
}

/**
 * Hand the sheet to the editor opening `folioId`. Returns null when there is
 * no sheet. A sheet for another folio is discarded (its edits kept in the
 * crash mirror) and null is returned.
 */
export function takeDraftSheet(
  folioId: string | null | undefined,
): AdoptedDraftSheet | null {
  if (typeof window === "undefined") return null;
  // From here on a late sheet (its IndexedDB read still pending) stays away.
  window.__twyneEditorMounted = true;
  const sheet = window.__twyneDraftSheet;
  if (!sheet) return null;
  if (!folioId || sheet.folioId !== folioId) {
    discardDraftSheet();
    return null;
  }
  window.__twyneDraftSheet = undefined;
  const focused = sheet.el.contains(document.activeElement);
  return {
    html: sheet.dirty ? sheet.el.innerHTML : null,
    caret: focused ? caretTextOffset(sheet.el) : null,
    remove: () => sheet.wrap.remove(),
  };
}

/** Remove the sheet without an editor, keeping any edits recoverable. */
export function discardDraftSheet(): void {
  if (typeof window === "undefined") return;
  const sheet = window.__twyneDraftSheet;
  if (!sheet) return;
  window.__twyneDraftSheet = undefined;
  if (sheet.dirty) writeCrashMirror(sheet.folioId, sheet.el.innerHTML);
  sheet.wrap.remove();
}

type TextDoc = {
  content: { size: number };
  descendants: (
    visit: (
      node: { isText: boolean; text?: string | null },
      pos: number,
    ) => boolean | void,
  ) => void;
};

/** Document position after `offset` characters of text (the sheet's caret). */
export function positionAtTextOffset(doc: TextDoc, offset: number): number {
  let seen = 0;
  let found: number | null = null;
  doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (!node.isText) return true;
    const length = node.text?.length ?? 0;
    if (seen + length >= offset) {
      found = pos + (offset - seen);
      return false;
    }
    seen += length;
    return true;
  });
  return found ?? Math.max(1, doc.content.size - 1);
}

/**
 * Hand the early editor (if manuscript-boot.ts built one) to TwyneEditor for
 * `folioId`. One for another folio is closed, its edits kept in the crash
 * mirror. Also marks the editor as mounted so no late sheet or boot appears.
 */
export function takeEarlyEditor(
  folioId: string | null | undefined,
): EarlyEditorHandle | null {
  if (typeof window === "undefined") return null;
  window.__twyneEditorMounted = true;
  const early = window.__twyneEarlyEditor;
  if (!early) return null;
  window.__twyneEarlyEditor = undefined;
  if (!folioId || early.folioId !== folioId) {
    if (early.dirty) writeCrashMirror(early.folioId, early.editor.getHTML());
    early.editor.destroy();
    early.wrap.remove();
    return null;
  }
  return early;
}
