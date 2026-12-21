/**
 * Sign in and out against /api/auth (backend/cardlot/routes/auth.py).
 * The token is kept by apiClient for the browser tab; the server ends sessions after 12 hours.
 */

import { ApiError, getAuthToken, getJson, postJson, setAuthToken } from "../lib/apiClient";

const SERVER_RETRY_MS = 1000;

export type Role = "approver" | "partner" | "accountant";

export interface SignedInUser {
  id: number;
  username: string;
  display_name: string;
  role: Role;
}

interface SignInResponse {
  token: string;
  user: SignedInUser;
}

/** The name shown in the app: the display name, or the username with a capital first letter. */
export function displayName(user: SignedInUser): string {
  const name = user.display_name.trim() || user.username;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export async function signIn(username: string, password: string): Promise<SignedInUser> {
  const { token, user } = await postJson<SignInResponse>("/api/auth/sign-in", {
    username: username.trim().toLowerCase(),
    password,
  });
  setAuthToken(token);
  return user;
}

/** Ends the session on the server. The local token is dropped even if the server cannot be reached. */
export async function signOut(): Promise<void> {
  try {
    if (getAuthToken()) await postJson("/api/auth/sign-out", {});
  } catch {
    // The server could not be reached or the session had already ended: signing out here is enough.
  }
  setAuthToken(null);
}

/**
 * The user for a token kept from earlier in this tab. Without one, the server signs the browser in by itself while
 * sign-in is off (CARDLOT_SIGN_IN on the server). Null means sign-in is on: show the sign-in screen.
 */
export async function restoreSession(): Promise<SignedInUser | null> {
  if (!getAuthToken()) return autoSignIn();
  try {
    return await getJson<SignedInUser>("/api/auth/me");
  } catch {
    setAuthToken(null);
    return autoSignIn();
  }
}

async function autoSignIn(): Promise<SignedInUser | null> {
  for (;;) {
    try {
      const { token, user } = await postJson<SignInResponse>("/api/auth/auto-sign-in", {});
      setAuthToken(token);
      return user;
    } catch (error) {
      if (!isServerDown(error)) return null;
      // The browser often opens before the server is up. Only the server knows if sign-in is on, so wait for it.
      await new Promise((resolve) => setTimeout(resolve, SERVER_RETRY_MS));
    }
  }
}

/** Not reachable at all (status 0), or Vite answering 5xx for a backend that is not running yet. */
function isServerDown(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500);
}
