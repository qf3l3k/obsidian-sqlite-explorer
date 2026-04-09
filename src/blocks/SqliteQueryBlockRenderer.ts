import { MarkdownRenderChild, Notice, type MarkdownPostProcessorContext, normalizePath } from "obsidian";
import type SqlitePlugin from "../main";
import { parseSqliteQueryBlock } from "./sqliteQueryBlockParser";
import { renderQueryResult } from "../ui/QueryResultRenderer";
import { embedSqliteQuerySnapshot } from "./sqliteQueryEmbed";

export class SqliteQueryBlockRenderer extends MarkdownRenderChild {
  private cancelled = false;

  constructor(
    containerEl: HTMLElement,
    private readonly plugin: SqlitePlugin,
    private readonly rawSource: string,
    private readonly ctx: MarkdownPostProcessorContext
  ) {
    super(containerEl);
  }

  override onload(): void {
    void this.render();
  }

  override onunload(): void {
    this.cancelled = true;
    super.onunload();
  }

  async render(): Promise<void> {
    // Guard against the refresh button being clicked after the component unloads.
    if (this.cancelled) return;

    this.containerEl.empty();
    this.containerEl.addClass("sqlite-poc-block");

    try {
      const block = parseSqliteQueryBlock(this.rawSource);
      const resolvedSource = this.resolveSource(block.source);
      const header = this.containerEl.createDiv({ cls: "sqlite-poc-block-header" });
      header.createEl("span", {
        text: resolvedSource,
        cls: "sqlite-poc-block-source"
      });
      header.createEl("span", {
        text: block.view,
        cls: "sqlite-poc-meta-pill"
      });

      const refreshButton = header.createEl("button", {
        text: "Refresh",
        cls: "sqlite-poc-block-refresh"
      });
      refreshButton.onclick = async () => {
        await this.render();
      };

      // Acquiring the session reads the database file from disk — this is the
      // only await in render(), so it is the only point where onunload() can
      // fire and set cancelled while we are suspended. The registry shares one
      // open session across all blocks that reference the same database file.
      const session = await this.plugin.sessionRegistry.acquire(resolvedSource);

      if (this.cancelled) {
        this.plugin.sessionRegistry.release(resolvedSource);
        return;
      }

      try {
        const result = session.runReadOnlyQuery(block.sql, this.plugin.settings.maxQueryResultRows);
        const embedButton = header.createEl("button", {
          text: "Embed",
          cls: "sqlite-poc-block-embed"
        });
        embedButton.onclick = async () => {
          try {
            const section = this.ctx.getSectionInfo(this.containerEl);
            if (!section) {
              throw new Error("Could not locate the sqlite-query block in the note.");
            }

            await embedSqliteQuerySnapshot(
              this.plugin.app,
              this.ctx.sourcePath,
              section,
              block,
              resolvedSource,
              result
            );
            new Notice("Embedded static SQLite query snapshot into the note.");
          } catch (error) {
            new Notice(error instanceof Error ? error.message : String(error));
          }
        };

        const body = this.containerEl.createDiv({ cls: "sqlite-poc-block-body" });
        if (result.truncated) {
          body.createEl("p", {
            text: `Showing first ${result.rows.length} rows. Increase the max query result rows setting to render more.`,
            cls: "sqlite-poc-muted sqlite-poc-block-note"
          });
        }
        renderQueryResult(body, result, block.view);
      } finally {
        this.plugin.sessionRegistry.release(resolvedSource);
      }
    } catch (error) {
      if (this.cancelled) return;
      const message = error instanceof Error ? error.message : String(error);
      this.containerEl.createEl("div", {
        text: message,
        cls: "sqlite-poc-query-error"
      });
    }
  }

  private resolveSource(source: string): string {
    if (source.startsWith("/")) {
      return source.slice(1);
    }

    const noteFolder = this.ctx.sourcePath.includes("/")
      ? this.ctx.sourcePath.slice(0, this.ctx.sourcePath.lastIndexOf("/"))
      : "";

    return normalizePath(noteFolder ? `${noteFolder}/${source}` : source);
  }
}
