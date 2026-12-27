// Which request failed last, for "Ask us" (#452). Never what it said: an error's words can name a buyer or a price.

const NOT_SIGNED_IN = 401;

let last = "";

/** As the server takes it (backend/cardlot/routes/help.py): "POST /api/sales/… answered 400". ``status`` is 0 when it
 * wasn't reached. Being signed out isn't something that went wrong: every visit starts with it. */
export function noteFailure(method: string, path: string, status: number): void {
  if (status === NOT_SIGNED_IN) return;
  const address = path.split("?")[0].split("/").map(withoutNames).join("/");
  last = `${method} ${address} answered ${status}`;
}

/** Only our own words stay: a number, a serial or a file's name could say which card or whose. */
const withoutNames = (part: string) => (/^[a-z-]*$/.test(part) ? part : "…");

export const lastFailure = (): string => last;
