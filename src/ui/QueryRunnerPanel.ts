export interface QueryRunnerPanelOptions {
  sql: string;
  error: string | null;
  onChange: (value: string) => void;
  onRun: () => Promise<void>;
  onReset: () => Promise<void>;
  onSave: () => void;
  onShowSaved: () => void;
}

export function renderQueryRunnerPanel(
  container: HTMLElement,
  { sql, error, onChange, onRun, onReset, onSave, onShowSaved }: QueryRunnerPanelOptions
): void {
  const panel = container.createDiv({ cls: "sqlite-query-runner" });
  const header = panel.createDiv({ cls: "sqlite-query-runner-header" });
  header.createEl("h4", {
    text: "Query runner",
    cls: "sqlite-query-runner-title"
  });
  header.createEl("span", {
    text: "Read-only",
    cls: "sqlite-query-runner-badge"
  });

  const textarea = panel.createEl("textarea", {
    cls: "sqlite-query-editor"
  });
  textarea.value = sql;
  textarea.rows = 6;
  textarea.spellcheck = false;
  textarea.placeholder = "Select * from my_table limit 25";
  textarea.oninput = () => {
    onChange(textarea.value);
  };
  textarea.onkeydown = (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void onRun();
    }
  };

  const actions = panel.createDiv({ cls: "sqlite-query-runner-actions" });
  const runButton = actions.createEl("button", {
    text: "Run",
    cls: "sqlite-query-run"
  });
  runButton.setAttr("title", "Run query with Cmd+Enter or Ctrl+Enter.");
  runButton.onclick = async () => {
    await onRun();
  };

  const resetButton = actions.createEl("button", {
    text: "Reset",
    cls: "sqlite-query-reset"
  });
  resetButton.onclick = async () => {
    await onReset();
  };

  const saveButton = actions.createEl("button", { text: "Save", cls: "sqlite-query-save" });
  saveButton.setAttr("title", "Save this query under a name.");
  saveButton.onclick = onSave;

  const savedButton = actions.createEl("button", { text: "Saved queries", cls: "sqlite-query-saved" });
  savedButton.setAttr("title", "Open or manage your saved queries.");
  savedButton.onclick = onShowSaved;

  if (error) {
    panel.createEl("p", {
      text: error,
      cls: "sqlite-query-error"
    });
  }

  panel.createEl("p", {
    text: "Allowed: a single select statement, or with leading to select. Run with Ctrl+Enter or Cmd+Enter.",
    cls: "sqlite-muted"
  });
}
