/**
 * Who this page was opened by: the person and, on a server with several, their business. Set at sign-in
 * (app/appLogic.js). Every tab of a browser shares one sign-in, so another tab can change who that is meanwhile.
 */

let account = "";

export function setAccount(opened: string | undefined): void {
  account = opened ?? "";
}

export const currentAccount = (): string => account;

/** Where the browser keeps something of this person only, so the next one to sign in here never sees or sends it. */
export const ownKey = (key: string): string => (account ? `${key}@${account}` : key);
