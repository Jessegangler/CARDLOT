/**
 * Sign in and out against /api/auth (backend/cardlot/routes/auth.py).
 * The session is a cookie that only the server can read. It lasts until the browser closes, or 12 hours.
 */

import { loadBusiness } from "../features/settings/businessApi";
import { loadOwners } from "../features/settings/ownersApi";
import { loadWorkerNames } from "../features/operations/workers/workersApi";
import { ApiError, deleteJson, getJson, onceServerIsUp, postJson, putForm } from "../lib/apiClient";
import { setSignedInId } from "../lib/owners";
import { loadTeam } from "../lib/team";
import { isLookingAround } from "../lib/lookingAround";
import { openRightVersion } from "../lib/version";

const NOT_SIGNED_IN = 401;
const REFUSED = 403;

export type Role = "approver" | "partner" | "accountant" | "manager" | "seller" | "lister" | "helper";

export interface SignedInUser {
  id: number;
  username: string;
  display_name: string;
  role: Role;
  /** The name of the business's own role, for who has one. ``role`` is then the one it was started from. */
  business_role?: string | null;
  /** What they may do (lib/whoIsIn.ts). */
  permissions?: string[];
  /** This person at this business (lib/account.ts). */
  account?: string;
  /** Their profile picture, for signed-in people only; null shows the first letter. */
  picture_url?: string | null;
}

/** /api/auth/me also says whether sign-in is on (CARDLOT_SIGN_IN). While it is off there is no Log out. */
export interface Me extends SignedInUser {
  sign_in_on: boolean;
  /** They can do nothing until they set up the second step. */
  second_step_missing?: boolean;
  /** They can switch to another business on this server, or add one (#443). */
  more_businesses?: boolean;
  /** Who looks at CARDLOT as this person, and can't save anything (backend/cardlot/services/see_as.py). */
  seen_by?: string | null;
}

/** From the next request on, this browser gets what that person gets, and can only look. */
export const startSeeingAs = (id: number) => postJson(`/api/users/${id}/see-as`, {});

/** ``stopped``: this browser was looking as someone. */
export const stopSeeingAs = () => deleteJson<{ stopped: boolean }>("/api/auth/see-as");

/** Opens CARDLOT again at Home: nothing that was loaded for one person stays on the screen of the other. */
export function openAgain(): void {
  window.history.replaceState(null, "", "#/");
  window.location.reload();
}

export async function loadMe(): Promise<Me> {
  const me = await getJson<Me>("/api/auth/me");
  // Nobody logs out of the made-up business: its banner leads back (#441).
  return isLookingAround() ? { ...me, sign_in_on: false } : me;
}

/** Your own picture: the server crops it to a small square and drops the photo's hidden data. */
export function uploadPicture(file: File): Promise<SignedInUser> {
  const form = new FormData();
  form.append("file", file);
  return putForm<SignedInUser>("/api/users/me/picture", form);
}

export const removePicture = () => deleteJson<SignedInUser>("/api/users/me/picture");

interface SignInResponse {
  user: SignedInUser;
}

/** The password was right, but there is a step to go: their code, or setting up the second step first (#438), or
 * picking one of several businesses (#443). */
export type StepToGo = "code" | "setUp" | "pick";

interface PasswordAnswer {
  user: SignedInUser | null;
  code_needed?: boolean;
  second_step_missing?: boolean;
  pick_business?: boolean;
}

/** Who the person is inside the app: the username with a capital first letter, e.g. "Jesse". It never changes, so
 * themes, to-dos, sticky notes and notifications are kept under it. Show displayName instead. */
export function personKey(user: Pick<SignedInUser, "username">): string {
  return user.username.charAt(0).toUpperCase() + user.username.slice(1);
}

/** The name shown in the app: the display name, or the username with a capital first letter. */
export function displayName(user: SignedInUser): string {
  const name = user.display_name.trim() || user.username;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** ``code`` is the second step, for who has one: from their app, or a recovery code. */
export async function signIn(username: string, password: string, code = ""): Promise<SignedInUser | StepToGo> {
  const { user, second_step_missing, pick_business } = await postJson<PasswordAnswer>("/api/auth/sign-in", {
    username: username.trim().toLowerCase(),
    password,
    code,
  });
  if (!user) return pick_business ? "pick" : "code";
  return second_step_missing ? "setUp" : withBusiness(user);
}

/** Screens work out "this year" and list the owners, workers and team as they open, so these are read before the first does. */
async function withBusiness<User extends SignedInUser>(user: User): Promise<User> {
  setSignedInId(user.id);
  // Without an answer the year starts in January, and the lists of people are empty.
  await Promise.all([
    loadBusiness().catch(() => null),
    loadOwners().catch(() => null),
    loadWorkerNames().catch(() => null),
    loadTeam().catch(() => null),
  ]);
  if (openRightVersion()) await new Promise(() => {}); // nothing shows until the page is there again
  return user;
}

/** Ends the session on the server, and drops the cookie. Only the server can do that, so without a connection this
 * throws, and after an error there too: on a shared computer nobody may think they are signed out while they aren't. */
export async function signOut(): Promise<void> {
  try {
    await postJson("/api/auth/sign-out", {});
  } catch (problem) {
    if (!(problem instanceof ApiError && problem.status === NOT_SIGNED_IN)) throw problem;
    // The session had ended already.
  }
}

/**
 * Who is signed in in this browser. When nobody is, the server signs the browser in by itself while sign-in is off
 * (CARDLOT_SIGN_IN on the server). Null means sign-in is on: show the sign-in screen.
 */
export async function restoreSession(): Promise<SignedInUser | Me | "setUp" | "pick" | null> {
  try {
    const me = await onceServerIsUp(loadMe);
    return me.second_step_missing ? "setUp" : await withBusiness(me);
  } catch (problem) {
    if (problem instanceof ApiError && problem.status === REFUSED) {
      // They may not see CARDLOT as someone any more, so they go back to their own. Else no business is picked yet.
      const { stopped } = await stopSeeingAs().catch(() => ({ stopped: false }));
      return stopped ? restoreSession() : "pick";
    }
    return autoSignIn();
  }
}

async function autoSignIn(): Promise<SignedInUser | null> {
  try {
    // Only the server knows if sign-in is on, so wait for it.
    const { user } = await onceServerIsUp(() => postJson<SignInResponse>("/api/auth/auto-sign-in", {}));
    return await withBusiness(user);
  } catch {
    return null;
  }
}
