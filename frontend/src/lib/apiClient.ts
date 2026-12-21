/**
 * The one place the frontend talks to the FastAPI backend.
 *
 * Every call sends the signed-in user's token as `Authorization: Bearer <token>` (backend/cardlot/deps.py).
 * Errors come back from the server as `{"detail": "<plain-English reason>"}` and are thrown as `ApiError`, so a
 * screen can show the reason as it is.
 *
 * The token is held here until the sign-in screen is wired to /api/auth/sign-in (work plan item 9).
 * Until then there is no token and the server answers "Please sign in.".
 */

const TOKEN_STORAGE_KEY = "cardlot_auth_token";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function getAuthToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token === null) sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    else sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Storage can be blocked (private windows). The user then signs in again on the next page load.
  }
}

/** Pulls the plain-English reason out of an error response, with a fallback for responses that have none. */
async function errorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json();
    if (typeof body?.detail === "string") return body.detail;
  } catch {
    // The body was not JSON. Fall through to the generic message.
  }
  return `The server answered ${response.status}. Try again, or tell Jesse.`;
}

async function send<Response_>(path: string, init: RequestInit): Promise<Response_> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError("Could not reach the server. Check the connection and try again.", 0);
  }
  if (!response.ok) throw new ApiError(await errorMessage(response), response.status);
  return (await response.json()) as Response_;
}

export function getJson<Response_>(path: string): Promise<Response_> {
  return send<Response_>(path, { method: "GET" });
}

export function postJson<Response_>(path: string, body: unknown): Promise<Response_> {
  return send<Response_>(path, { method: "POST", body: JSON.stringify(body) });
}
