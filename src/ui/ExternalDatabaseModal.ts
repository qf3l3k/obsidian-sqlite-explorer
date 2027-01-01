import { Modal, Notice, Setting, type ButtonComponent, type TextComponent } from "obsidian";
import type { SqlitePlugin } from "../main";
import { getPathOfChosenFile } from "../sqlite/desktopFileSystem";
import { checkDatabaseFile } from "../sqlite/ExternalDatabaseReader";
import type { ExternalDatabaseEntry } from "../state/ExternalDatabaseStore";

/** Asks for the name and the file of an external database. */
export class ExternalDatabaseModal extends Modal {
  private name: string;
  private path: string;

  /**
   * @param current - The database to change. Null to add one
   * @param onSaved - Called after the database was saved
   */
  constructor(
    private readonly plugin: SqlitePlugin,
    private readonly current: ExternalDatabaseEntry | null,
    private readonly onSaved: () => void
  ) {
    super(plugin.app);
    this.name = current?.name ?? "";
    this.path = current ? plugin.externalDatabases.getLocation(current) ?? "" : "";
  }

  override onOpen(): void {
    const { current, contentEl } = this;
    this.setTitle(current ? "Edit external database" : "Add external database");

    let nameField: TextComponent | null = null;
    let pathField: TextComponent | null = null;
    let saveButton: ButtonComponent | null = null;
    const message = createEl("p", { cls: "sqlite-muted" });
    const update = (): void => {
      const problem = this.plugin.externalDatabases.getNameProblem(this.name, current);
      const isRenamed = current !== null && this.name.trim() !== current.name;
      message.setText(
        problem && this.name.trim() ? problem
          : isRenamed ? `Notes with "source: external:${current.name}" need the new name.`
            : this.name.trim() ? `In notes, use "source: external:${this.name.trim()}".` : ""
      );
      saveButton?.setDisabled(problem !== null || !this.path.trim());
    };

    new Setting(contentEl)
      .setName("Name")
      .setDesc("How your notes refer to this database.")
      .addText((text) => {
        nameField = text;
        text.setPlaceholder("Inventory").setValue(this.name).onChange((value) => {
          this.name = value;
          update();
        });
      });

    const chooser = contentEl.createEl("input", { cls: "sqlite-file-chooser", attr: { type: "file" } });
    chooser.onchange = () => {
      const file = chooser.files?.[0];
      // Allows choosing the same file again.
      const path = file ? getPathOfChosenFile(file) : null;
      chooser.value = "";
      if (!file) return;
      if (!path) {
        new Notice("Obsidian did not say where this file is. Enter its full path instead.");
        return;
      }
      this.path = path;
      pathField?.setValue(path);
      if (!this.name.trim()) {
        this.name = file.name.replace(/\.[^.]+$/, "");
        nameField?.setValue(this.name);
      }
      update();
    };

    new Setting(contentEl)
      .setName("File")
      .setDesc("The full path. It is only stored on this computer.")
      .setClass("sqlite-file-setting")
      .addText((text) => {
        pathField = text;
        text.setValue(this.path).onChange((value) => {
          this.path = value;
          update();
        });
      })
      .addButton((button) => button.setButtonText("Browse").onClick(() => chooser.click()));

    contentEl.append(message);
    new Setting(contentEl)
      .addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((button) => {
        saveButton = button;
        button.setButtonText(current ? "Save" : "Add").setCta().onClick(() => this.save());
      });
    update();
  }

  override onClose(): void {
    this.contentEl.empty();
  }

  private async save(): Promise<void> {
    try {
      const path = cleanPath(this.path);
      const { externalDatabases } = this.plugin;
      if (!externalDatabases.fileSystem) throw new Error("External databases only work in the desktop version of Obsidian.");
      checkDatabaseFile(externalDatabases.fileSystem, path);

      if (this.current) await this.plugin.updateExternalDatabase(this.current, this.name, path);
      else await externalDatabases.add(this.name, path);
      this.close();
      this.onSaved();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : "The database could not be saved.");
    }
  }
}

/** Accepts paths in quotes, which is how Windows copies them. */
function cleanPath(input: string): string {
  const path = input.trim().replace(/^"(.*)"$/, "$1");
  if (!/^(?:\/|[a-z]:[\\/]|\\\\)/i.test(path)) {
    throw new Error("Enter the full path of the file, starting with its drive or with a slash.");
  }
  return path;
}
