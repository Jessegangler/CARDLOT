/**
 * The one place the frontend talks to the FastAPI backend.
 *
 * The browser sends the session by itself, in a cookie that no script on a page can read (backend/cardlot/deps.py).
 * Errors come back from the server as `{"detail": "<plain-English reason>"}` and are thrown as `ApiError`, so a
 * screen can show the reason as it is.
 */

import { currentAccount } from "./account";
import { noteFailure } from "./lastFailure";
import { isLookingAround, LOOKING_HEADER, stopLookingAround } from "./lookingAround";
import { noteVersion } from "./version";

const SERVER_RETRY_MS = 1000;
const REFUSED = 403;
/** A box holds something the server can't read, so it did nothing. */
const NOT_FILLED_IN_RIGHT = 422;
/** Someone else signed in from another tab, so the server did nothing. */
const SOMEONE_ELSE_NOW = 412;
const PASSWORD_NEEDED = 428;
/** The made-up business is gone, or they are signed out of their own. */
const LOOKING_IS_OVER = [401, 410];
const ONLY_READS = "GET";
const LOOK_FIRST = "It may not be saved: look whether it is there before you try again";

let refused: (() => void) | null = null;

/** Called whenever the server says someone may not do something: their role may have changed meanwhile (#437), or
 * someone else is signed in now (#443). */
export function onRefused(call: (() => void) | null): void {
  refused = call;
}

/** What someone may do once someone who may says yes to it (#583). */
export interface NeedsYes {
  card_id: number;
  price_cents: number;
}

let offerToAsk: ((ask: NeedsYes, reason: string) => void) | null = null;

/** Called when the server refuses something that they can ask a yes for. It stays refused: after the yes they send it
 * again themselves. */
export function onNeedsYes(offer: ((ask: NeedsYes, reason: string) => void) | null): void {
  offerToAsk = offer;
}

let askPassword: (() => Promise<boolean>) | null = null;
let asking: Promise<boolean> | null = null;

/** Before something risky the server wants the password again (#438). ``ask`` shows the question, and answers whether
 * the right one was typed; then the same request goes once more, so no screen has to know about it. */
export function onPasswordNeeded(ask: (() => Promise<boolean>) | null): void {
  askPassword = ask;
}

/** Two requests at the same moment ask only once. */
function passwordTyped(): Promise<boolean> {
  asking ??= (askPassword?.() ?? Promise.resolve(false)).finally(() => {
    asking = null;
  });
  return asking;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** The words for an error on a screen that saves. One that isn't the server's comes from the screen itself, maybe after it
 * was saved: "Try again" alone could enter a sale or a purchase twice. */
export function wentWrong(error: unknown): string {
  return error instanceof ApiError ? error.message : `Something went wrong. ${LOOK_FIRST}.`;
}

/** The connection is gone, the server is starting again, or someone else is signed in now: the same thing sent later can
 * still work. */
export function isLost(status: number): boolean {
  return [0, SOMEONE_ELSE_NOW, 502, 503, 504].includes(status);
}

/** Pulls the plain-English reason out of an error response, or says what it means for their data when it has none. When
 * someone else can say yes to it, the window to ask them opens. */
async function errorMessage(response: Response, method: string): Promise<string> {
  try {
    const body = await response.json();
    if (typeof body?.detail === "string") {
      if (body.ask) offerToAsk?.(body.ask, body.detail);
      return plainer(body.detail);
    }
  } catch {
    // The body was not JSON. Fall through to the generic message.
  }
  if (response.status === NOT_FILLED_IN_RIGHT) {
    return "Something filled in here isn't right, so nothing was saved. Check the boxes and try again.";
  }
  return method === ONLY_READS
    ? `CARDLOT couldn't load this (error ${response.status}). What you saved before is still there. Try again, or tell the approver.`
    : `Something went wrong (error ${response.status}). ${LOOK_FIRST}, or tell the approver.`;
}

/** On a new install the server names the first missing account ("Account 1290 is missing from the chart of
 * accounts."). Say what is really wrong, and where to fix it (issue 199). The books behind it don't change. */
export function plainer(detail: string): string {
  return /^Account .+ is missing from the chart of accounts\.$/.test(detail) ? CHART_NOT_SET_UP : detail;
}

/** What ``plainer`` says for a missing account; ErrorText.tsx adds a button to the Chart of accounts. */
export const CHART_NOT_SET_UP =
  "Your chart of accounts isn't set up yet. Set it up under Bookkeeping › Accounting › Chart of accounts.";

/** Sends the request. JSON bodies get their content type; form data sets its own. ``beforeAsking``: see postJson. */
async function request(path: string, init: RequestInit, beforeAsking?: () => void): Promise<Response> {
  const headers: Record<string, string> = {};
  if (typeof init.body === "string") headers["Content-Type"] = "application/json";
  if (currentAccount()) headers["X-Cardlot-Account"] = currentAccount();

  const isLooking = isLookingAround();
  if (isLooking) headers[LOOKING_HEADER] = "yes";

  const method = init.method ?? ONLY_READS;
  const ask = () =>
    fetch(path, { ...init, headers }).catch(() => {
      noteFailure(method, path, 0);
      const next = method === ONLY_READS ? "Try again" : LOOK_FIRST;
      throw new ApiError(`Could not reach the server. Check the connection. ${next}.`, 0);
    });
  let response = await ask();
  if (response.status === PASSWORD_NEEDED) {
    beforeAsking?.();
    if (await passwordTyped()) response = await ask();
  }
  if (isLooking && LOOKING_IS_OVER.includes(response.status)) stopLookingAround();
  noteVersion(response);
  if ([REFUSED, SOMEONE_ELSE_NOW].includes(response.status)) refused?.();
  if (!response.ok) {
    noteFailure(method, path, response.status);
    throw new ApiError(await errorMessage(response, method), response.status);
  }
  return response;
}

async function send<Response_>(path: string, init: RequestInit, beforeAsking?: () => void): Promise<Response_> {
  return readAnswer<Response_>(await request(path, init, beforeAsking), init.method ?? ONLY_READS);
}

/** The server did what was asked, but its answer can still be cut off on the way. */
async function readAnswer<Answer>(response: Response, method: string): Promise<Answer> {
  try {
    return (await response.json()) as Answer;
  } catch {
    const next = method === ONLY_READS ? "Try again" : LOOK_FIRST;
    throw new ApiError(`The answer of the server was cut off. ${next}.`, response.status);
  }
}

export function getJson<Response_>(path: string): Promise<Response_> {
  return send<Response_>(path, { method: "GET" });
}

/** A page of a list, with the totals from the server's `X-Total-…` headers (null for one it didn't send). */
export async function getPage<Item>(path: string): Promise<Page<Item>> {
  const response = await request(path, { method: "GET" });
  const total = (name: string) => {
    const header = response.headers.get(`X-Total-${name}`);
    return header === null ? null : Number(header);
  };
  const items = await readAnswer<Item[]>(response, ONLY_READS);
  return { items, total: total("Count"), totalCards: total("Cards"), totalCostCents: total("Cost-Cents") };
}

interface Page<Item> {
  items: Item[];
  total: number | null;
  /** For a list of cards: a group counts as all its cards. */
  totalCards: number | null;
  totalCostCents: number | null;
}

/** ``beforeAsking`` is called when the password is needed first, to put away what would cover the question. */
export function postJson<Response_>(path: string, body: unknown, beforeAsking?: () => void): Promise<Response_> {
  return send<Response_>(path, { method: "POST", body: JSON.stringify(body) }, beforeAsking);
}

export function putJson<Response_>(path: string, body: unknown): Promise<Response_> {
  return send<Response_>(path, { method: "PUT", body: JSON.stringify(body) });
}

export function patchJson<Response_>(path: string, body: unknown): Promise<Response_> {
  return send<Response_>(path, { method: "PATCH", body: JSON.stringify(body) });
}

export function deleteJson<Response_>(path: string): Promise<Response_> {
  return send<Response_>(path, { method: "DELETE" });
}

/** Multipart upload, e.g. files dropped on the bookkeeping dashboard. */
export function postForm<Response_>(path: string, form: FormData): Promise<Response_> {
  return send<Response_>(path, { method: "POST", body: form });
}

/** Multipart upload that replaces what is there, e.g. a card's front photo. */
export function putForm<Response_>(path: string, form: FormData): Promise<Response_> {
  return send<Response_>(path, { method: "PUT", body: form });
}

/** A file to show on screen, e.g. a card photo. */
export async function fetchBlob(path: string): Promise<Blob> {
  return (await request(path, { method: "GET" })).blob();
}

/** A file from the server under the name the server gives it. */
export async function fetchFile(path: string, fallbackName: string): Promise<File> {
  const response = await request(path, { method: "GET" });
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
  return new File([await response.blob()], name);
}

/** Downloads a file (CSV report, year-end zip) and hands it to the browser to save. */
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const file = await fetchFile(path, fallbackName);
  saveFile(file, file.name);
}

/** Hands a file to the browser to save. */
export function saveFile(contents: Blob, name: string): void {
  const url = URL.createObjectURL(contents);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Repeats the call until the server is up: the browser often opens before the server has started. */
export async function onceServerIsUp<Answer>(call: () => Promise<Answer>): Promise<Answer> {
  for (;;) {
    try {
      return await call();
    } catch (error) {
      if (!isServerDown(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, SERVER_RETRY_MS));
    }
  }
}

/** Not reachable at all (status 0), or Vite answering 5xx for a backend that is not running yet. */
function isServerDown(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500);
}
