// Minimal runtime stand-in for the parts of the Obsidian API the tested modules use.

export class FileSystemAdapter {
  private readonly basePath: string;

  constructor(basePath: string) {
    this.basePath = basePath;
  }

  getBasePath(): string {
    return this.basePath;
  }
}

export function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}

export class TFile {
  path = "";
}

export class Notice {}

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
