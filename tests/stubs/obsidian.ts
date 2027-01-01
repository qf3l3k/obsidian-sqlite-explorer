// Minimal runtime stand-in for the parts of the Obsidian API the tested modules use.

import fs from "node:fs";
import path from "node:path";

// Reads real files, but offers only the functions that also exist on mobile.
export class FileSystemAdapter {
  private readonly basePath: string;

  constructor(basePath: string) {
    this.basePath = basePath;
  }

  exists(vaultPath: string): Promise<boolean> {
    return Promise.resolve(fs.existsSync(path.join(this.basePath, vaultPath)));
  }

  stat(vaultPath: string): Promise<{ type: string; mtime: number; size: number } | null> {
    const stats = fs.statSync(path.join(this.basePath, vaultPath), { throwIfNoEntry: false });
    return Promise.resolve(
      stats ? { type: stats.isFile() ? "file" : "folder", mtime: stats.mtimeMs, size: stats.size } : null
    );
  }

  async readBinary(vaultPath: string): Promise<ArrayBuffer> {
    const bytes = await fs.promises.readFile(path.join(this.basePath, vaultPath));
    return new Uint8Array(bytes).buffer;
  }
}

export function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}

export class TFile {
  path = "";
}

export class Notice {}

export class Events {
  private readonly handlers: { name: string; callback: (...data: unknown[]) => unknown }[] = [];

  on(name: string, callback: (...data: unknown[]) => unknown): unknown {
    this.handlers.push({ name, callback });
    return {};
  }

  trigger(name: string, ...data: unknown[]): void {
    for (const handler of this.handlers) {
      if (handler.name === name) handler.callback(...data);
    }
  }
}

export class Modal {}

export const Platform = { isDesktopApp: true, isMobile: false };

export const Keymap = {
  isModEvent: (event: { ctrlKey?: boolean }): boolean => event.ctrlKey ?? false
};

export class MarkdownRenderChild {
  containerEl: unknown;

  constructor(containerEl: unknown) {
    this.containerEl = containerEl;
  }

  onunload(): void {}

  registerEvent(): void {}
}

// Runs immediately, so tests do not have to wait.
export function debounce(callback: () => void): () => void {
  return callback;
}
