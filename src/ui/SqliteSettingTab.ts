import { App, Notice, Platform, PluginSettingTab, Setting } from "obsidian";
import type { SqlitePlugin } from "../main";
import { toExternalPath } from "../sqlite/externalPath";
import type { ExternalDatabaseEntry } from "../state/ExternalDatabaseStore";
import { ConfirmModal } from "./ConfirmModal";
import { ExternalDatabaseModal } from "./ExternalDatabaseModal";
import { SavedQueriesModal } from "./SavedQueriesModal";

export class SqliteSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: SqlitePlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Defaults")
      .setHeading();

    new Setting(containerEl)
      .setName("Rows per page")
      .setDesc("How many rows the database browser shows at a time.")
      .addSlider((slider) =>
        slider
          .setLimits(10, 500, 10)
          .setValue(this.plugin.settings.previewLimit)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.previewLimit = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Max query result rows")
      .setDesc("Hard cap for rows rendered from custom queries and sqlite-query blocks.")
      .addSlider((slider) =>
        slider
          .setLimits(10, 5000, 10)
          .setValue(this.plugin.settings.maxQueryResultRows)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.maxQueryResultRows = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Saved queries")
      .setDesc("Open, rename or delete the queries you saved in the database browser.")
      .addButton((button) =>
        button.setButtonText("Saved queries").onClick(() => {
          new SavedQueriesModal(this.plugin, { onOpenQuery: () => this.closeSettings() }).open();
        })
      );

    this.renderExternalDatabases(containerEl);
  }

  private renderExternalDatabases(containerEl: HTMLElement): void {
    const { externalDatabases, settings } = this.plugin;
    new Setting(containerEl)
      .setName("External databases (desktop only)")
      .setHeading();

    const intro = new Setting(containerEl)
      .setName("Databases outside the vault")
      .setDesc(
        Platform.isDesktopApp
          ? "Read large databases without putting them in your vault. The names are part of the plugin's settings, the file locations stay on this computer. Phones and tablets cannot open these databases."
          : "These only work in the desktop version of Obsidian. This device cannot open them."
      );
    if (Platform.isDesktopApp) {
      intro.addButton((button) =>
        button.setButtonText("Add database").onClick(() => {
          new ExternalDatabaseModal(this.plugin, null, () => this.display()).open();
        })
      );
    }

    for (const entry of externalDatabases.list()) this.renderExternalDatabase(containerEl, entry);

    if (!Platform.isDesktopApp) return;
    new Setting(containerEl)
      .setName("Time limit for external databases")
      .setDesc("Seconds a query may take. Obsidian is frozen while it runs.")
      .addSlider((slider) =>
        slider
          .setLimits(5, 120, 5)
          .setValue(settings.externalTimeLimit)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.externalTimeLimit = value;
            await this.plugin.saveSettings();
          })
      );
  }

  private renderExternalDatabase(containerEl: HTMLElement, entry: ExternalDatabaseEntry): void {
    const { externalDatabases } = this.plugin;
    const setting = new Setting(containerEl).setName(entry.name);
    if (!Platform.isDesktopApp) return;

    const location = externalDatabases.getLocation(entry);
    setting
      .setDesc(location ?? "No file chosen on this computer yet.")
      .addExtraButton((button) =>
        button.setIcon("pencil").setTooltip("Edit").onClick(() => {
          new ExternalDatabaseModal(this.plugin, entry, () => this.display()).open();
        })
      )
      .addExtraButton((button) =>
        button.setIcon("trash-2").setTooltip("Remove").onClick(() => {
          new ConfirmModal(this.app, {
            title: "Remove external database?",
            message: `Notes and saved queries can no longer use "${entry.name}". The database file is not changed.`,
            confirmLabel: "Remove",
            onConfirm: async () => {
              await externalDatabases.remove(entry);
              new Notice(`Removed "${entry.name}".`);
              this.display();
            }
          }).open();
        })
      )
      .addButton((button) =>
        button.setButtonText("Open").setDisabled(!location).onClick(async () => {
          this.closeSettings();
          await this.plugin.openDatabase(toExternalPath(entry.name));
        })
      );
  }

  // The settings would cover the database. Obsidian has no documented way to
  // close them, so this does nothing if a later version changes it.
  private closeSettings(): void {
    (this.app as App & { setting?: { close?: () => void } }).setting?.close?.();
  }
}
