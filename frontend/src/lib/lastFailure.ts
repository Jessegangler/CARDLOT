// Which request failed last, for "Ask us" (#452). Never what it said: an error's words can name a buyer or a price.

const NOT_SIGNED_IN = 401;

let last = "";

/** As the server takes it (backend/cardlot/routes/help.py): "POST /api/sales/… answered 400". Only the first word of the
 * address stays. What follows can name a card, a person or a file, and a name in small letters looks like a word of
 * ours. ``status`` is 0 when the server wasn't reached. Being signed out isn't something that went wrong: every visit
 * starts with it. */
export function noteFailure(method: string, path: string, status: number): void {
  if (status === NOT_SIGNED_IN) return;
  const [area, ...rest] = path
    .split("?")[0]
    .replace(/^\/api\//, "")
    .split("/");
  last = `${method} /api/${area}${rest.length ? "/…" : ""} answered ${status}`;
}

export const lastFailure = (): string => last;
