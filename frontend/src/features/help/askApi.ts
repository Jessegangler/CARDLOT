import { getJson, postJson } from "../../lib/apiClient";

export type AskedKind = "question" | "idea";

export interface HelpDesk {
  can_ask: boolean;
  /** What follows "We answer within". Empty: nothing is promised. */
  answer_time: string;
  version: string;
}

export interface Asked {
  kind: AskedKind;
  text: string;
  /** An email address. An idea can do without. */
  answer_to: string;
  page: string;
  last_error: string;
}

export const loadHelpDesk = () => getJson<HelpDesk>("/api/help");

export const askUs = (asked: Asked) => postJson<{ sent: boolean }>("/api/help/ask", asked);

export const loadMyEmail = async () => (await getJson<{ email: string }>("/api/auth/email")).email;

/** "#/events/shows/12" is "events/shows": the page, not which show. */
export const pageOnly = (address: string): string =>
  address.replace(/^#\/?/, "").split("/").slice(0, 2).join("/") || "home";
