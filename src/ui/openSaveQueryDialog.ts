import { Notice, type App } from "obsidian";
import type { SavedQueryStore } from "../state/SavedQueryStore";
import { QueryNameModal } from "./QueryNameModal";

export interface SaveQueryOptions {
  databasePath: string;
  sql: string;
  initialName?: string;
  onSaved?: (name: string) => void;
}

/** Asks for a name and saves the query under it, after a warning if that replaces another one. */
export function openSaveQueryDialog(
  app: App,
  savedQueries: SavedQueryStore,
  { databasePath, sql, initialName = "", onSaved }: SaveQueryOptions
): void {
  new QueryNameModal(app, {
    title: "Save query",
    initialName,
    submitLabel: "Save",
    check: (name) => savedQueries.find(databasePath, name)
      ? { message: "This replaces the saved query with the same name, also in notes that use it.", submitLabel: "Replace" }
      : {},
    onSubmit: async (name) => {
      await savedQueries.save(databasePath, name, sql);
      onSaved?.(name.trim());
      new Notice(`Saved "${name.trim()}".`);
    }
  }).open();
}
