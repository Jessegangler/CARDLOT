// The price groups that Performance and Inventory analytics split cards into (#494). A card is in a group when its
// price, in cents, is at least `from` and under `to`. The business sets where each group ends in Settings.

export interface PriceGroup {
  label: string;
  from: number;
  to: number;
}

/** Where each group ends, in cents, until the business sets its own. */
const STARTING_TOPS = [500, 2000, 7000];

const price = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0 })}`;

/** The groups that end at these prices, lowest first, and one more for everything above the last. */
export function groupsEndingAt(tops: number[]): PriceGroup[] {
  const froms = [0, ...tops];
  return froms.map((from, index) => {
    const to = tops[index] ?? Infinity;
    if (index === 0) return { label: `Under ${price(to)}`, from, to };
    const label = to === Infinity ? `${price(from)} and up` : `${price(from)} to ${price(to)}`;
    return { label, from, to };
  });
}

let groups = groupsEndingAt(STARTING_TOPS);

/** Called with the saved business details whenever they are loaded or saved. */
export function setPriceGroups(tops: number[] | undefined): void {
  groups = groupsEndingAt(tops?.length ? tops : STARTING_TOPS);
}

export const getPriceGroups = (): PriceGroup[] => groups;
