import type { CSSProperties } from "react";

const cache = new Map<string, CSSProperties>();

/**
 * Turn an inline CSS string ("color: red; margin-top: 4px") into a React style object.
 *
 * The ported view models still build some styles as strings; views pass them through here.
 * New code should build style objects (or classes) directly instead.
 */
export function css(text: string | null | undefined): CSSProperties {
  if (!text) return {};
  const hit = cache.get(text);
  if (hit) return hit;
  const out: Record<string, string> = {};
  for (const decl of splitDeclarations(text)) {
    const colon = decl.indexOf(":");
    if (colon < 0) continue;
    const prop = decl.slice(0, colon).trim();
    const value = decl.slice(colon + 1).trim();
    if (!prop) continue;
    out[toReactProperty(prop)] = value;
  }
  if (cache.size > 2000) cache.clear();
  cache.set(text, out as CSSProperties);
  return out as CSSProperties;
}

/** Split on semicolons that are not inside parentheses or quotes (url(), gradients). */
export function splitDeclarations(text: string): string[] {
  const parts: string[] = [];
  let buf = "";
  let depth = 0;
  let quote: string | null = null;
  for (const ch of text) {
    if (quote) {
      buf += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === ";" && depth === 0) {
      parts.push(buf);
      buf = "";
      continue;
    }
    buf += ch;
  }
  parts.push(buf);
  return parts.filter((p) => p.trim());
}

/** "margin-top" -> "marginTop", "-webkit-x" -> "WebkitX", custom properties unchanged. */
export function toReactProperty(prop: string): string {
  if (prop.startsWith("--")) return prop;
  const vendor = prop.startsWith("-");
  const parts = (vendor ? prop.slice(1) : prop).split("-");
  const camel =
    parts[0] +
    parts
      .slice(1)
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join("");
  return vendor ? camel.charAt(0).toUpperCase() + camel.slice(1) : camel;
}
