import { findParameterNames } from "../sqlite/sqlValidation";

export interface QueryRunnerPanelOptions {
  sql: string;
  /** Text entered for each parameter, by lowercase name. Changed in place. */
  parameterInputs: Map<string, string>;
  error: string | null;
  onChange: (value: string) => void;
  onRun: () => Promise<void>;
  onReset: () => Promise<void>;
  onSave: () => void;
  onShowSaved: () => void;
}

export function renderQueryRunnerPanel(
  container: HTMLElement,
  { sql, parameterInputs, error, onChange, onRun, onReset, onSave, onShowSaved }: QueryRunnerPanelOptions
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
  const runOnShortcut = (event: KeyboardEvent): void => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void onRun();
    }
  };
  textarea.onkeydown = runOnShortcut;

  const parametersEl = panel.createDiv({ cls: "sqlite-parameters" });
  let shownNames = "";
  const renderParameters = (): void => {
    const names = uniqueParameterNames(textarea.value);
    // Typing elsewhere in the query leaves the fields alone.
    if (names.join() === shownNames) return;
    shownNames = names.join();

    parametersEl.empty();
    for (const name of names) {
      const label = parametersEl.createEl("label", { cls: "sqlite-parameter" });
      label.createEl("span", { text: `:${name}`, cls: "sqlite-parameter-name" });
      const input = label.createEl("input", { attr: { type: "text", placeholder: "Value" } });
      input.value = parameterInputs.get(name) ?? "";
      input.oninput = () => {
        parameterInputs.set(name, input.value);
      };
      input.onkeydown = (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        void onRun();
      };
    }
  };
  textarea.oninput = () => {
    onChange(textarea.value);
    renderParameters();
  };
  renderParameters();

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

/** Lists the parameters of a query. SQL does not tell `:Name` and `:name` apart here. */
export function uniqueParameterNames(sql: string): string[] {
  return [...new Set(findParameterNames(sql).map((name) => name.toLowerCase()))];
}

/**
 * Turns the text entered for a parameter into its value.
 *
 * Numbers have to be passed as such, because SQLite never considers a text equal
 * to a calculated number. Text such as `007` or `1.50` stays as it was typed.
 */
export function readParameterInput(text: string): string | number {
  const value = Number(text);
  return Number.isFinite(value) && String(value) === text ? value : text;
}
