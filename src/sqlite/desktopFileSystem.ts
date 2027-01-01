import { Platform } from "obsidian";

export interface FileStats {
  ino: bigint;
  size: bigint;
  mtimeNs: bigint;
}

/** The functions of Node's `fs` module that are needed to read external databases. */
export interface DesktopFileSystem {
  openSync(path: string, flags: "r"): number;
  closeSync(file: number): void;
  readSync(file: number, buffer: Uint8Array, offset: number, length: number, position: number): number;
  statSync(path: string, options: { bigint: true }): FileStats;
  fstatSync(file: number, options: { bigint: true }): FileStats;
  realpathSync(path: string): string;
}

function requireModule(name: string): unknown {
  // Popout windows may not have this function, so it must come from the main one.
  // eslint-disable-next-line obsidianmd/prefer-active-doc
  return (window as Window & { require?: (module: string) => unknown }).require?.(name);
}

/** Returns access to files outside the vault, or null on phones and tablets. */
export function getDesktopFileSystem(): DesktopFileSystem | null {
  if (!Platform.isDesktopApp) return null;
  return (requireModule("fs") as DesktopFileSystem | undefined) ?? null;
}

/** Finds out where a file chosen in a file dialog is. Returns null if that is not possible. */
export function getPathOfChosenFile(file: File): string | null {
  const electron = requireModule("electron") as
    { webUtils?: { getPathForFile(file: File): string } } | undefined;
  // Older versions of Electron have no webUtils and add the path to the file instead.
  return electron?.webUtils?.getPathForFile(file) || (file as File & { path?: string }).path || null;
}
