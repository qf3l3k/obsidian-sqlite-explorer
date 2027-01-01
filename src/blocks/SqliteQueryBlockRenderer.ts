import {
  MarkdownRenderChild,
  Notice,
  debounce,
  normalizePath,
  type HoverParent,
  type HoverPopover,
  type MarkdownPostProcessorContext
} from "obsidian";
import type SqlitePlugin from "../main";
import type { QueryResult, SqlParameters } from "../sqlite/SqliteService";
import { getExternalName, toExternalPath } from "../sqlite/externalPath";
import { validateReadOnlySql } from "../sqlite/sqlValidation";
import { renderQueryResult } from "../ui/QueryResultRenderer";
import { openSaveQueryDialog } from "../ui/openSaveQueryDialog";
import { NoteLinks } from "./noteLinks";
import { buildNoteParameters } from "./noteParameters";
import { parseSqliteQueryBlock, type SqliteQueryBlock } from "./sqliteQueryBlockParser";
import { embedSqliteQuerySnapshot } from "./sqliteQueryEmbed";

// Limits how often a busy database can trigger a new render.
const AUTO_REFRESH_INTERVAL_MS = 1000;
// Obsidian does not report changes outside the vault, so those files are checked.
const EXTERNAL_CHECK_INTERVAL_MS = 2000;

export class SqliteQueryBlockRenderer extends MarkdownRenderChild implements HoverParent {
  hoverPopover: HoverPopover | null = null;
  private cancelled = false;
  private latestRenderId = 0;
  private block: SqliteQueryBlock | null = null;
  private databasePath = "";
  private usedParameters: SqlParameters = new Map();

  constructor(
    containerEl: HTMLElement,
    private readonly plugin: SqlitePlugin,
    private readonly rawSource: string,
    private readonly ctx: MarkdownPostProcessorContext
  ) {
    super(containerEl);
  }

  override onload(): void {
    this.containerEl.addClass("sqlite-block");

    try {
      this.block = parseSqliteQueryBlock(this.rawSource);
    } catch (error) {
      this.renderError(error);
      return;
    }

    this.databasePath = this.resolveSource(this.block.source);
    if (this.block.refresh === "auto") {
      this.registerAutoRefresh();
    }
    this.registerPropertyRefresh();
    void this.render();
  }

  override onunload(): void {
    this.cancelled = true;
    super.onunload();
  }

  async render(): Promise<void> {
    const { block } = this;
    // Guard against the refresh button being clicked after the component unloads.
    if (this.cancelled || !block) return;

    const renderId = ++this.latestRenderId;
    let result: QueryResult | null = null;
    let links: NoteLinks | null = null;
    let failure: unknown = null;

    try {
      this.usedParameters = this.collectUsedParameters(block);
      result = await this.runQuery(block, this.usedParameters);
      links = new NoteLinks(this.plugin.app, block.links, result.columns, this.ctx.sourcePath, this);
    } catch (error) {
      failure = error;
    }

    // The block was unloaded, or a newer render started, while reading the file.
    if (this.cancelled || renderId !== this.latestRenderId) return;

    // Replace the old content only now, so refreshing does not flicker.
    const wasDataShown = this.containerEl.querySelector("details")?.open ?? false;
    this.containerEl.empty();
    const header = this.renderHeader(block);
    if (!result || !links) {
      this.renderError(failure);
      return;
    }

    this.renderSaveButton(header, block);
    this.renderEmbedButton(header, block, result, this.usedParameters, links);
    const body = this.containerEl.createDiv({ cls: "sqlite-block-body" });
    if (result.truncated) {
      body.createEl("p", {
        text: `Showing first ${result.rows.length} rows. Increase the max query result rows setting to render more.`,
        cls: "sqlite-muted sqlite-block-note"
      });
    }
    try {
      renderQueryResult(body, result, block.view, links);
    } catch (error) {
      // The result does not have the shape a chart needs.
      this.renderError(error);
    }
    const details = this.containerEl.querySelector("details");
    if (details) details.open = wasDataShown;
  }

  // The registry shares one open session across all blocks that reference the
  // same database file. Results are plain data, so it can be released right away.
  private async runQuery(block: SqliteQueryBlock, parameters: SqlParameters): Promise<QueryResult> {
    const { sessionRegistry, settings } = this.plugin;
    const session = await sessionRegistry.acquire(this.databasePath);
    try {
      return session.runReadOnlyQuery(block.sql, settings.maxQueryResultRows, parameters);
    } finally {
      sessionRegistry.release(this.databasePath);
    }
  }

  private registerAutoRefresh(): void {
    const externalName = getExternalName(this.databasePath);
    if (externalName !== null) {
      this.registerExternalAutoRefresh(externalName);
      return;
    }

    const refresh = debounce(() => void this.render(), AUTO_REFRESH_INTERVAL_MS);
    // In WAL mode, commits change only the -wal file until the next checkpoint.
    const watchedPaths = [this.databasePath, `${this.databasePath}-wal`];
    const onFileEvent = (file: { path: string }): void => {
      if (watchedPaths.includes(file.path)) refresh();
    };

    const { vault } = this.plugin.app;
    this.registerEvent(vault.on("modify", onFileEvent));
    this.registerEvent(vault.on("create", onFileEvent));
  }

  private registerExternalAutoRefresh(name: string): void {
    let token = this.plugin.getExternalChangeToken(name);
    this.registerInterval(
      // registerInterval() clears timers of the main window only.
      // eslint-disable-next-line obsidianmd/prefer-active-doc
      window.setInterval(() => {
        const current = this.plugin.getExternalChangeToken(name);
        if (current === token) return;
        token = current;
        void this.render();
      }, EXTERNAL_CHECK_INTERVAL_MS)
    );
  }

  private registerPropertyRefresh(): void {
    this.registerEvent(
      this.plugin.app.metadataCache.on("changed", (file) => {
        if (file.path !== this.ctx.sourcePath || !this.block) return;

        try {
          // Fires on every edit of the note, but most do not affect the query.
          const current = this.collectUsedParameters(this.block);
          if (serializeParameters(current) !== serializeParameters(this.usedParameters)) {
            void this.render();
          }
        } catch {
          // The SQL is invalid, which render() has already reported.
        }
      })
    );
  }

  private collectUsedParameters(block: SqliteQueryBlock): SqlParameters {
    const { app } = this.plugin;
    const note = app.vault.getFileByPath(this.ctx.sourcePath);
    const properties = note ? app.metadataCache.getFileCache(note)?.frontmatter : undefined;
    const available = buildNoteParameters(this.ctx.sourcePath, properties);

    const used: SqlParameters = new Map();
    for (const name of validateReadOnlySql(block.sql).parameterNames) {
      const value = available.get(name.toLowerCase());
      if (value !== undefined) used.set(name.toLowerCase(), value);
    }
    return used;
  }

  private renderHeader(block: SqliteQueryBlock): HTMLElement {
    const header = this.containerEl.createDiv({ cls: "sqlite-block-header" });
    header.createEl("span", { text: this.databasePath, cls: "sqlite-block-source" });
    header.createEl("span", { text: block.view, cls: "sqlite-meta-pill" });
    if (block.refresh === "auto") {
      header.createEl("span", { text: "Auto", cls: "sqlite-meta-pill" });
    }

    const refreshButton = header.createEl("button", { text: "Refresh", cls: "sqlite-block-refresh" });
    refreshButton.onclick = async () => {
      await this.render();
    };
    return header;
  }

  private renderSaveButton(header: HTMLElement, { sql }: SqliteQueryBlock): void {
    const saveButton = header.createEl("button", { text: "Save", cls: "sqlite-block-save" });
    saveButton.setAttr("title", "Add this query to your saved queries.");
    saveButton.onclick = () => {
      // Saved queries run in the database browser, where no note gives them values.
      const [parameterName] = validateReadOnlySql(sql).parameterNames;
      if (parameterName) {
        new Notice(`This query cannot be saved. It uses :${parameterName}, which only has a value in a note.`);
        return;
      }
      openSaveQueryDialog(this.plugin.app, this.plugin.savedQueries, { databasePath: this.databasePath, sql });
    };
  }

  private renderEmbedButton(
    header: HTMLElement,
    block: SqliteQueryBlock,
    result: QueryResult,
    parameters: SqlParameters,
    links: NoteLinks
  ): void {
    const embedButton = header.createEl("button", { text: "Embed", cls: "sqlite-block-embed" });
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
          this.databasePath,
          result,
          parameters,
          links
        );
        new Notice("Embedded static query snapshot into the note.");
      } catch (error) {
        new Notice(error instanceof Error ? error.message : "Unknown embed error.");
      }
    };
  }

  private renderError(error: unknown): void {
    this.containerEl.createEl("div", {
      text: error instanceof Error ? error.message : "Unknown sqlite-query error.",
      cls: "sqlite-query-error"
    });
  }

  private resolveSource(source: string): string {
    const externalName = getExternalName(source);
    if (externalName !== null) {
      // Uses the same spelling everywhere, because saved queries are found by it.
      return toExternalPath(this.plugin.externalDatabases.find(externalName)?.name ?? externalName);
    }

    if (source.startsWith("/")) {
      return resolveDotSegments(normalizePath(source.slice(1)));
    }

    const noteFolder = this.ctx.sourcePath.includes("/")
      ? this.ctx.sourcePath.slice(0, this.ctx.sourcePath.lastIndexOf("/"))
      : "";

    return resolveDotSegments(normalizePath(noteFolder ? `${noteFolder}/${source}` : source));
  }
}

// Vault events report plain paths, so "Notes/../data.db" has to become "data.db".
// Leading ".." segments are kept, and rejected when the file is opened.
function resolveDotSegments(path: string): string {
  const segments: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === ".") continue;
    if (segment === ".." && segments.length > 0 && segments[segments.length - 1] !== "..") {
      segments.pop();
    } else {
      segments.push(segment);
    }
  }
  return segments.join("/");
}

function serializeParameters(parameters: SqlParameters): string {
  return JSON.stringify([...parameters]);
}
