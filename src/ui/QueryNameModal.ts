import { Modal, Notice, type App } from "obsidian";

export interface QueryNameOptions {
  title: string;
  initialName: string;
  submitLabel: string;
  /** Says what submitting this name would do, or why it is not possible. */
  check: (name: string) => { message?: string; submitLabel?: string; isBlocked?: boolean };
  onSubmit: (name: string) => Promise<void>;
}

/** Asks for the name of a saved query. */
export class QueryNameModal extends Modal {
  constructor(app: App, private readonly options: QueryNameOptions) {
    super(app);
  }

  override onOpen(): void {
    const { title, initialName, submitLabel, check, onSubmit } = this.options;
    this.setTitle(title);

    const form = this.contentEl.createEl("form", { cls: "sqlite-name-form" });
    const input = form.createEl("input", {
      attr: { type: "text", placeholder: "Name", "aria-label": "Name", enterkeyhint: "done" }
    });
    input.value = initialName;
    const message = form.createEl("p", { cls: "sqlite-muted" });
    const submitButton = form.createEl("button", { cls: "mod-cta", attr: { type: "submit" } });

    const update = (): void => {
      const result = check(input.value);
      message.setText(result.message ?? "");
      submitButton.setText(result.submitLabel ?? submitLabel);
      submitButton.disabled = !input.value.trim() || result.isBlocked === true;
    };
    input.oninput = update;
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (submitButton.disabled) return;
      try {
        await onSubmit(input.value);
        this.close();
      } catch (error) {
        new Notice(error instanceof Error ? error.message : "The query could not be saved.");
      }
    };

    update();
    input.focus();
    input.select();
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
