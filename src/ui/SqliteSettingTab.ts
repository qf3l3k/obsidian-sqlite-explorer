import { App, PluginSettingTab, Setting } from "obsidian";
import type { SqlitePlugin } from "../main";

export class SqliteSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: SqlitePlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "SQLite POC" });

    new Setting(containerEl)
      .setName("Preview row limit")
      .setDesc("Used for SELECT * FROM <table> LIMIT n")
      .addSlider((slider) =>
        slider
          .setLimits(1, 100, 1)
          .setValue(this.plugin.settings.previewLimit)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.previewLimit = value;
            await this.plugin.saveSettings();
          })
      );
  }
}
