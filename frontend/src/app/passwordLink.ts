// The two links that open their own page instead of the sign-in form.

/** The link in the "forgot your password" email: /#/new-password/<token> (backend services/password_links.py). */
const PASSWORD_PAGE = "#/new-password/";
/** The link in an invitation: /#/invitation/<token> (backend services/invitations.py). */
const INVITATION_PAGE = "#/invitation/";

const tokenAfter = (page: string): string | null =>
  window.location.hash.startsWith(page) ? window.location.hash.slice(page.length) || null : null;

export const passwordLinkToken = () => tokenAfter(PASSWORD_PAGE);
export const invitationToken = () => tokenAfter(INVITATION_PAGE);

/** Once used, the link leaves the address bar and this page's place in the browser's history. */
export function forgetLink(): void {
  window.history.replaceState(null, "", window.location.pathname);
}
