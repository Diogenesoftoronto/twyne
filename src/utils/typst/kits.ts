/**
 * Piece types ("kits"). A kit chooses which editorial roles the slash menu
 * offers. How each piece type looks before a design is chosen lives with the
 * other designs, in `src/utils/design/templates.ts`.
 */
export type KitId = "essay" | "technical" | "paper" | "play";

export interface Kit {
  id: KitId;
  label: string;
  description: string;
  /** Kit-gated command ids this kit enables (see `kitGated` in the registry). */
  roles: readonly string[];
}

const SHARED_ROLES = [
  "role.subtitle",
  "role.kicker",
  "role.standfirst",
  "role.epigraph",
  "role.scene-break",
] as const;

export const KITS: Record<KitId, Kit> = {
  essay: {
    id: "essay",
    label: "Essay",
    description: "Long-form prose with the standard editorial look.",
    roles: SHARED_ROLES,
  },
  technical: {
    id: "technical",
    label: "Technical",
    description:
      "Sans-serif body, light code blocks with line numbers and highlighting.",
    roles: [...SHARED_ROLES, "paragraph.code-block", "code.highlight-lines"],
  },
  paper: {
    id: "paper",
    label: "Paper",
    description:
      "Numbered headings, an abstract, and a compact scholarly text.",
    roles: [...SHARED_ROLES, "role.abstract"],
  },
  play: {
    id: "play",
    label: "Play",
    description: "Monospaced script layout with character cues and directions.",
    roles: [...SHARED_ROLES, "role.character-cue", "role.stage-direction"],
  },
};

export const KIT_IDS = Object.keys(KITS) as KitId[];

export function resolveKit(id: string | null | undefined): Kit {
  return (id && (KITS as Record<string, Kit>)[id]) || KITS.essay;
}
