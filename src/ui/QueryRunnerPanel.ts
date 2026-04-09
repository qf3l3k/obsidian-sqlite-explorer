export interface QueryRunnerPanelOptions {
  sql: string;
  error: string | null;
  onChange: (value: string) => void;
  onRun: () => Promise<void>;
  onReset: () => Promise<void>;
}

export function renderQueryRunnerPanel(
  container: HTMLElement,
  { sql, error, onChange, onRun, onReset }: QueryRunnerPanelOptions
): void {
  const panel = container.createDiv({ cls: "sqlite-query-runner" });
  const header = panel.createDiv({ cls: "sqlite-query-runner-header" });
  header.createEl("h4", {
    text: "Query Runner",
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
  textarea.placeholder = "SELECT * FROM my_table LIMIT 25";
  textarea.oninput = () => {
    onChange(textarea.value);
  };

  const actions = panel.createDiv({ cls: "sqlite-query-runner-actions" });
  const runButton = actions.createEl("button", {
    text: "Run",
    cls: "sqlite-query-run"
  });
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

  panel.createEl("p", {
    text: "Allowed: a single SELECT statement, or WITH leading to SELECT.",
    cls: "sqlite-muted"
  });

  if (error) {
    panel.createEl("p", {
      text: error,
      cls: "sqlite-query-error"
    });
  }
}
