/** Display helpers for bookkeeping screens. Amounts arrive as whole cents. */

/** 123456 -> "$1,234.56"; -500 -> "-$5.00". */
export function money(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${Math.floor(abs / 100).toLocaleString("en-US")}.${String(abs % 100).padStart(2, "0")}`;
}

/** "12.50" or "$1,234" -> cents; null when it is not an amount. */
export function parseMoney(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const negative = cleaned.startsWith("-");
  const [whole, part = ""] = cleaned.replace("-", "").split(".");
  const cents = Number(whole) * 100 + Number(part.padEnd(2, "0"));
  return negative ? -cents : cents;
}

/** "2026-12-21" -> "Dec 21, 2026". */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Today in the browser's time zone, as YYYY-MM-DD. */
export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** "2026-12" for the month before today, the month usually being closed. */
export function lastMonthKey(): string {
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, "0")}`;
}

/** The last day of the month before today, as YYYY-MM-DD. */
export function lastMonthEndIso(): string {
  const [year, month] = lastMonthKey().split("-").map(Number);
  return `${lastMonthKey()}-${new Date(year, month, 0).getDate()}`;
}

/** "JLJCARDLOT LLC · xxxx1681", as Xero shows a bank account; the name alone when there is no number. */
export function bankAccountLabel(account: { name: string; bank_account_number: string }): string {
  const digits = account.bank_account_number.replace(/\D/g, "");
  return digits.length >= 4 ? `${account.name} · xxxx${digits.slice(-4)}` : account.name;
}

export function accountLabel(account: { code: string | null; name: string }): string {
  return account.code ? `${account.code} ${account.name}` : account.name;
}

/** As a report prints it, without the dollar sign: 123456 -> "1,234.56", and -500 -> "(5.00)". */
export function accountingAmount(cents: number | null): string {
  if (cents === null) return "";
  const text = money(Math.abs(cents)).slice(1);
  return cents < 0 ? `(${text})` : text;
}
