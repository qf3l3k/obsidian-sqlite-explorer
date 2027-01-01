import { Modal, Notice, Platform, Setting } from "obsidian";
import { formatSavedQueryBlock } from "../blocks/formatSqliteQueryBlock";
import type { SqlitePlugin } from "../main";
import type { SavedQuery } from "../state/SavedQueryStore";
import { ConfirmModal } from "./ConfirmModal";
import { QueryNameModal } from "./QueryNameModal";

export interface SavedQueriesOptions {
  /** Queries of this database are listed first. */
  databasePath?: string;
  /** Called before a query opens, for example to close the settings. */
  onOpenQuery?: () => void;
}

/** Lists all saved queries, to open or manage them. */
export class SavedQueriesModal extends Modal {
  private filter = "";
  private readonly inputEl: HTMLInputElement;
  private readonly listEl: HTMLElement;

  constructor(private readonly plugin: SqlitePlugin, private readonly options: SavedQueriesOptions = {}) {
    super(plugin.app);
    this.setTitle("Saved queries");

    this.inputEl = this.contentEl.createEl("input", {
      cls: "sqlite-saved-filter",
      attr: { type: "search", placeholder: "Search by name or database...", "aria-label": "Search saved queries" }
    });
    this.inputEl.oninput = () => {
      this.filter = this.inputEl.value.trim().toLowerCase();
      this.renderList();
    };
    this.inputEl.onkeydown = (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      const first = this.getSections().flatMap(({ queries }) => queries).find((query) => this.isAvailable(query));
      if (first) void this.openQuery(first);
    };
    this.listEl = this.contentEl.createDiv({ cls: "sqlite-saved-list" });
  }

  override onOpen(): void {
    this.renderList();
    // On a phone, the keyboard would cover the list.
    if (!Platform.isMobile) this.inputEl.focus();
  }

  private getSections(): { title: string; queries: SavedQuery[] }[] {
    const { databasePath } = this.options;
    const queries = this.plugin.savedQueries.list().filter((query) =>
      `${query.name}\n${query.databasePath}`.toLowerCase().includes(this.filter)
    );
    const isCurrent = (query: SavedQuery): boolean => query.databasePath === databasePath;
    return [
      { title: "This database", queries: queries.filter(isCurrent) },
      { title: databasePath ? "Other databases" : "", queries: queries.filter((query) => !isCurrent(query)) }
    ].filter((section) => section.queries.length > 0);
  }

  private renderList(): void {
    this.listEl.empty();
    const sections = this.getSections();
    if (sections.length === 0) {
      this.listEl.createEl("p", {
        text: this.filter
          ? "No saved query matches."
          : "No saved queries yet. Open a database, choose Query, and save the query you wrote.",
        cls: "sqlite-muted"
      });
      return;
    }

    for (const { title, queries } of sections) {
      if (title) new Setting(this.listEl).setName(title).setHeading();
      for (const query of queries) this.renderQuery(query);
    }
  }

  private renderQuery(query: SavedQuery): void {
    const { name, databasePath, createdAt } = query;
    const isAvailable = this.isAvailable(query);
    const created = new Date(createdAt).toLocaleDateString();

    new Setting(this.listEl)
      .setName(name)
      .setDesc(`${databasePath}${isAvailable ? "" : " (not available here)"} · ${created}`)
      .addExtraButton((button) => button.setIcon("pencil").setTooltip("Rename").onClick(() => this.rename(query)))
      .addExtraButton((button) =>
        button.setIcon("copy").setTooltip("Copy as note block").onClick(async () => {
          try {
            await navigator.clipboard.writeText(formatSavedQueryBlock(databasePath, name));
            new Notice("Copied. Paste it into a note to show the result there.");
          } catch (error) {
            new Notice(`Copy failed: ${error instanceof Error ? error.message : "Unknown error."}`);
          }
        })
      )
      .addExtraButton((button) => button.setIcon("trash-2").setTooltip("Delete").onClick(() => this.delete(query)))
      .addButton((button) =>
        button.setButtonText("Open").setDisabled(!isAvailable).onClick(() => this.openQuery(query))
      );
  }

  private isAvailable({ databasePath }: SavedQuery): boolean {
    return this.plugin.isDatabaseAvailable(databasePath);
  }

  private async openQuery(query: SavedQuery): Promise<void> {
    this.close();
    this.options.onOpenQuery?.();
    await this.plugin.openSavedQuery(query);
  }

  private rename({ databasePath, name }: SavedQuery): void {
    const { savedQueries } = this.plugin;
    new QueryNameModal(this.app, {
      title: "Rename query",
      initialName: name,
      submitLabel: "Rename",
      check: (newName) => {
        const other = savedQueries.find(databasePath, newName);
        return other && other.name !== name
          ? { message: "Another query for this database already has this name.", isBlocked: true }
          : newName.trim() === name ? {} : { message: `Notes with "query: ${name}" need the new name.` };
      },
      onSubmit: async (newName) => {
        await savedQueries.rename(databasePath, name, newName);
        this.renderList();
      }
    }).open();
  }

  private delete({ databasePath, name }: SavedQuery): void {
    new ConfirmModal(this.app, {
      title: "Delete saved query?",
      message: `"${name}" will be removed from your saved queries, and notes can no longer use it. The database is not changed.`,
      confirmLabel: "Delete",
      onConfirm: async () => {
        await this.plugin.savedQueries.delete(databasePath, name);
        this.renderList();
      }
    }).open();
  }
}
