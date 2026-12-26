import { Keymap, type App, type HoverParent, type TFile } from "obsidian";
import type { SqlValue } from "sql.js";
import { formatCellAsText } from "../ui/exportHelpers";
import { unwrapLink } from "./wikiLink";

/**
 * Links result values to notes, for the columns named in a block's `links` field.
 * Values without a matching note are left alone, so no broken links appear.
 */
export class NoteLinks {
  private readonly linkedColumns: Set<number>;

  /**
   * @param columnNames - Columns to link, not case-sensitive
   * @param resultColumns - Columns of the query result
   * @param sourcePath - Note containing the block, used to pick the closest match
   * @param hoverParent - Owner of the hover previews
   * @throws {Error} If a column is not part of the result
   */
  constructor(
    private readonly app: App,
    columnNames: string[],
    resultColumns: string[],
    private readonly sourcePath: string,
    private readonly hoverParent: HoverParent
  ) {
    const available = resultColumns.map((column) => column.toLowerCase());
    for (const name of columnNames) {
      if (!available.includes(name.toLowerCase())) {
        throw new Error(`Cannot link column "${name}". The query returns: ${resultColumns.join(", ")}.`);
      }
    }

    const wanted = new Set(columnNames.map((name) => name.toLowerCase()));
    this.linkedColumns = new Set(available.flatMap((column, index) => (wanted.has(column) ? [index] : [])));
  }

  /** Adds a link to the element, or returns false if the value has no matching note. */
  renderLink(container: HTMLElement, value: SqlValue, columnIndex: number): boolean {
    const match = this.findNote(value, columnIndex);
    if (!match) return false;

    const { file, text } = match;
    const { workspace } = this.app;
    const link = container.createEl("a", {
      text,
      cls: "internal-link",
      href: file.path,
      attr: { "data-href": file.path }
    });

    // Obsidian handles internal links itself in some views but not in others.
    // Stopping the event here avoids opening the note twice.
    link.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      void workspace.openLinkText(file.path, this.sourcePath, Keymap.isModEvent(event));
    };
    link.onmouseover = (event) => {
      event.stopPropagation();
      workspace.trigger("hover-link", {
        event,
        source: "preview",
        hoverParent: this.hoverParent,
        targetEl: link,
        linktext: file.path,
        sourcePath: this.sourcePath
      });
    };
    return true;
  }

  /** Formats a value for a snapshot, using the user's preferred link format. */
  toMarkdown(value: SqlValue, columnIndex: number): string {
    const match = this.findNote(value, columnIndex);
    if (!match) return formatCellAsText(value);

    const { file, text } = match;
    const createLink = (alias?: string): string =>
      this.app.fileManager
        .generateMarkdownLink(file, this.sourcePath, undefined, alias)
        // Attachments would otherwise be embedded instead of linked.
        .replace(/^!/, "");

    const plainLink = createLink();
    return plainLink === `[[${text}]]` ? plainLink : createLink(text);
  }

  private findNote(value: SqlValue, columnIndex: number): { file: TFile; text: string } | null {
    if (!this.linkedColumns.has(columnIndex) || value === null || value instanceof Uint8Array) return null;

    const text = unwrapLink(`${value}`).trim();
    // An empty link would resolve to the note containing the block.
    if (!text) return null;

    const file = this.app.metadataCache.getFirstLinkpathDest(text, this.sourcePath);
    return file ? { file, text } : null;
  }
}
