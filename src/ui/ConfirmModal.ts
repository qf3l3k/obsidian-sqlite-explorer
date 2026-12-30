import { Modal, Setting, type App } from "obsidian";

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

/** Asks before doing something that cannot be undone. */
export class ConfirmModal extends Modal {
  constructor(app: App, { title, message, confirmLabel, onConfirm }: ConfirmOptions) {
    super(app);
    this.setTitle(title);
    this.contentEl.createEl("p", { text: message });
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((button) =>
        button.setButtonText(confirmLabel).setWarning().onClick(async () => {
          this.close();
          await onConfirm();
        })
      );
  }
}
