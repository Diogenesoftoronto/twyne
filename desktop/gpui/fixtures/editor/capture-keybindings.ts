/**
 * Writes the web editor's shortcut reference (names, descriptions, groups and
 * chords) into `assets/editor/keybindings.json`, which the native dialog reads.
 * Run from the repository root:
 *   bun desktop/gpui/fixtures/editor/capture-keybindings.ts
 */
import { EDITOR_KEYBINDINGS, keybindingList } from "../../../../src/utils/keybindings";

const chords = new Map<string, string[]>();
for (const { commandId, shortcut } of EDITOR_KEYBINDINGS)
  chords.set(commandId, [...(chords.get(commandId) ?? []), shortcut]);

const entries = keybindingList("linux").map((entry, index) => ({
  id: entry.commandId,
  label: entry.label,
  description: entry.description,
  group: entry.group,
  chords: chords.get(entry.commandId),
  linux: entry.shortcuts,
  mac: keybindingList("mac")[index].shortcuts,
}));

await Bun.write(
  new URL("../../assets/editor/keybindings.json", import.meta.url),
  `${JSON.stringify(entries, null, 2)}\n`,
);
console.log(`${entries.length} commands`);
