/** The link in the "forgot your password" email: /#/new-password/<token> (backend services/password_links.py). */
const PAGE = "#/new-password/";

export function passwordLinkToken(): string | null {
  return window.location.hash.startsWith(PAGE) ? window.location.hash.slice(PAGE.length) || null : null;
}

/** Once used, the link leaves the address bar and this page's place in the browser's history. */
export function forgetPasswordLink(): void {
  window.history.replaceState(null, "", window.location.pathname);
}
