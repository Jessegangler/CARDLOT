// On a server each business can have its own version of CARDLOT for a while (#445,
// backend/cardlot/front_desk/versions.py). The page says which one it is from, and every answer which one the business
// has. They differ after signing in at another business than the page was opened for.

const HEADER = "X-Cardlot-Version";
const TRIED = "cardlot-version-tried";

let business = "";

export function noteVersion(response: Response): void {
  business = response.headers.get(HEADER) ?? business;
}

const ofThisPage = () => document.querySelector<HTMLMetaElement>('meta[name="cardlot-version"]')?.content ?? "";

/** Opens the page again when it isn't the business's version, before any screen shows. Once for each version, so
 * something wrong on the server can never keep it going round. Answers whether it does. */
export function openRightVersion(reload = () => window.location.reload()): boolean {
  const page = ofThisPage();
  if (!page || !business || page === business || sessionStorage.getItem(TRIED) === business) return false;
  sessionStorage.setItem(TRIED, business);
  reload();
  return true;
}
