import { Modal, type App } from "obsidian";
import type { QueryResult } from "../sqlite/SqliteService";
import { renderCell } from "./QueryResultRenderer";

export interface RowDetailsOptions {
  title: string;
  result: Pick<QueryResult, "columns" | "rows">;
  columnTypes: Map<string, string>;
  /** Index of the row to show first. */
  rowIndex: number;
  /** Number of the first row in `result`, which is more than 1 on later pages. */
  firstRowNumber: number;
}

/** Shows all values of one row below each other, without shortening them. */
export class RowDetailsModal extends Modal {
  private rowIndex: number;
  private readonly fieldsEl: HTMLElement;
  private readonly previousButton: HTMLButtonElement;
  private readonly nextButton: HTMLButtonElement;

  constructor(app: App, private readonly options: RowDetailsOptions) {
    super(app);
    this.rowIndex = options.rowIndex;

    this.fieldsEl = this.contentEl.createDiv({ cls: "sqlite-row-fields" });
    const nav = this.contentEl.createDiv({ cls: "sqlite-row-nav" });
    this.previousButton = nav.createEl("button", { text: "Previous" });
    this.nextButton = nav.createEl("button", { text: "Next" });
    this.previousButton.onclick = () => this.move(-1);
    this.nextButton.onclick = () => this.move(1);
    this.scope.register([], "ArrowLeft", () => this.move(-1));
    this.scope.register([], "ArrowRight", () => this.move(1));
  }

  override onOpen(): void {
    this.renderRow();
  }

  // Returns false, which tells Obsidian that the key press was handled.
  private move(step: number): false {
    const target = this.rowIndex + step;
    if (target >= 0 && target < this.options.result.rows.length) {
      this.rowIndex = target;
      this.renderRow();
    }
    return false;
  }

  private renderRow(): void {
    const { title, result, columnTypes, firstRowNumber } = this.options;
    this.setTitle(`${title} · row ${(firstRowNumber + this.rowIndex).toLocaleString()}`);
    this.previousButton.disabled = this.rowIndex === 0;
    this.nextButton.disabled = this.rowIndex === result.rows.length - 1;

    this.fieldsEl.empty();
    this.fieldsEl.scrollTop = 0;
    const list = this.fieldsEl.createEl("dl");
    for (const [index, column] of result.columns.entries()) {
      const label = list.createEl("dt", { text: column });
      const type = columnTypes.get(column);
      if (type) label.createEl("span", { text: type.toLowerCase(), cls: "sqlite-row-type" });
      renderCell(list.createEl("dd"), result.rows[this.rowIndex][index]);
    }
  }
}
