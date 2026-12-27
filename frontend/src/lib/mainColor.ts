// The business's main color (#494): the buttons, and the lines that mark where someone is. Every one is dark enough for
// white letters, and bright enough to stand out in the dark themes. The keys are in
// backend/cardlot/services/business_choices.py.

export const MAIN_COLORS: Record<string, string> = {
  red: "#d7263d",
  orange: "#b8500b",
  green: "#228545",
  teal: "#11807b",
  blue: "#2f6fe0",
  purple: "#8a55d6",
  pink: "#cf3482",
  gray: "#6b7488",
};

/** Called with the saved business details whenever they are loaded or saved. */
export function setMainColor(color: string | undefined): void {
  document.documentElement.style.setProperty("--main", MAIN_COLORS[color ?? "red"] ?? MAIN_COLORS.red);
}
