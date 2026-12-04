export const EDITOR_VIEW_PREFERENCES_KEY = "twyne:editor:view:v1";
export type DeskHeaderLayout = "wordmark" | "compact";

export interface EditorViewPreferences {
  zenMode: boolean;
  compositorOpen: boolean;
  deskHeaderLayout: DeskHeaderLayout;
}
export const DEFAULT_EDITOR_VIEW_PREFERENCES: EditorViewPreferences = {
  zenMode: true,
  compositorOpen: false,
  deskHeaderLayout: "wordmark",
};

/** Device-local presentation only; never stores manuscript or account data. */
export function loadEditorViewPreferences(
  storage: Pick<Storage, "getItem">,
): EditorViewPreferences {
  try {
    const saved = JSON.parse(
      storage.getItem(EDITOR_VIEW_PREFERENCES_KEY) ?? "null",
    );
    return {
      zenMode: typeof saved?.zenMode === "boolean" ? saved.zenMode : true,
      compositorOpen:
        typeof saved?.compositorOpen === "boolean"
          ? saved.compositorOpen
          : false,
      deskHeaderLayout:
        saved?.deskHeaderLayout === "compact" ? "compact" : "wordmark",
    };
  } catch {
    return { ...DEFAULT_EDITOR_VIEW_PREFERENCES };
  }
}

export function saveEditorViewPreferences(
  storage: Pick<Storage, "getItem" | "setItem">,
  preferences: Partial<EditorViewPreferences>,
): void {
  try {
    storage.setItem(
      EDITOR_VIEW_PREFERENCES_KEY,
      JSON.stringify({ ...loadEditorViewPreferences(storage), ...preferences }),
    );
  } catch {
    // Tools stay available when private browsing or quota prevents persistence.
  }
}
