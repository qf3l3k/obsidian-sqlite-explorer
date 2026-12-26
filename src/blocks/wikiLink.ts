/**
 * Returns the target of a value that is a single wikilink, or the value itself.
 *
 * @example
 * unwrapLink("[[Servers/web-01|Web]]"); // "Servers/web-01"
 */
export function unwrapLink(value: string): string {
  return /^\[\[([^[\]|#]+)(?:#[^[\]|]*)?(?:\|[^[\]]*)?\]\]$/.exec(value.trim())?.[1].trim() ?? value;
}
