/**
 * Whether the signed-in person may change things, for buttons deep inside a page that would only be refused. The server
 * checks every call itself; this only decides what to show. Set at sign-in (app/appLogic.js), before any page opens.
 */

let readOnly = false;

export function setSignedInRole(role: string): void {
  readOnly = role === "accountant";
}

export const canEdit = () => !readOnly;
