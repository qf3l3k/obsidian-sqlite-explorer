import { App, PluginSettingTab, Setting } from "obsidian";
import type { SqlitePlugin } from "../main";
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
  }

  // The settings would cover the database. Obsidian has no documented way to
  // close them, so this does nothing if a later version changes it.
  private closeSettings(): void {
    (this.app as App & { setting?: { close?: () => void } }).setting?.close?.();
  }
}
