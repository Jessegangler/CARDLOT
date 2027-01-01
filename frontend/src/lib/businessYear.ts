/** The business's own year (#428). It starts in the month picked in Settings › My business, and year N is the one that
 * starts in calendar year N. Sales tax quarters and the mileage tax year do not follow it. */

let firstMonth = 1;

/** Called with the saved business details whenever they are loaded or saved. */
export function setFirstMonth(month: number | undefined): void {
  firstMonth = month || 1;
}

export const getFirstMonth = (): number => firstMonth;

/** How many whole months of its business year came before `day` ("2026-12-24" or "2026-12"). */
export function monthsIntoYear(day: string): number {
  return (Number(day.slice(5, 7)) - firstMonth + 12) % 12;
}

export function businessYear(day: string): number {
  return Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < firstMonth ? 1 : 0);
}

/** The year Tax time opens on: the one that ended last, until two months before the next one ends. */
export function taxTimeYear(day: string): number {
  return businessYear(day) - (monthsIntoYear(day) < 10 ? 1 : 0);
}

export function yearStart(year: number): string {
  return `${year}-${String(firstMonth).padStart(2, "0")}-01`;
}

export function yearEnd(year: number): string {
  // Day 0 of a month is the last day of the month before it.
  return new Date(Date.UTC(year + 1, firstMonth - 1, 0)).toISOString().slice(0, 10);
}
