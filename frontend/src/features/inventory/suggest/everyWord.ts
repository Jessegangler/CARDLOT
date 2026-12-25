/** Is every typed word somewhere in the text? */
export function hasEveryWord(text: string, typedLower: string): boolean {
  const lower = text.toLowerCase();
  return typedLower.split(/\s+/).every((word) => lower.includes(word));
}
