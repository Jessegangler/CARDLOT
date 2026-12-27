import { getJson, postJson } from "../../lib/apiClient";
import { serverTime } from "../../lib/serverTime";

/** One of the papers customers agree to. ``counts_from`` (2026-12-25) is also the version's name. */
export interface Paper {
  key: string;
  title: string;
  counts_from: string;
  is_draft: boolean;
  what_changed: string;
}

export interface PaperText extends Paper {
  /** Markdown, without the title. */
  text: string;
  versions: string[];
}

export interface Agreement {
  paper: string;
  version: string;
  username: string;
  agreed_at: string;
}

const PAPERS = "/api/papers";

/** The links at the bottom of every page, in the order of backend/cardlot/services/papers.py. */
export const PAPER_LINKS: Record<string, string> = {
  terms: "Terms",
  privacy: "Privacy",
  "data-processing": "Data processing",
  "acceptable-use": "Acceptable use",
  refunds: "Refunds and cancelling",
  helpers: "Who helps us",
  "not-advice": "Not tax or legal advice",
  security: "Report a security problem",
};

const PAGE = "#/papers/";

export function paperAddress(key: string, version?: string): string {
  return PAGE + key + (version ? `/${version}` : "");
}

/** Which paper the address asks for. They open without signing in, so this comes before everything else. */
export function paperInAddress(hash: string): { key: string; version?: string } | null {
  if (!hash.startsWith(PAGE)) return null;
  const [key, version] = hash.slice(PAGE.length).split("/");
  return key ? { key, version: version || undefined } : null;
}

export const readPaper = (key: string, version?: string) =>
  getJson<PaperText>(`${PAPERS}/${encodeURIComponent(key)}${version ? `?version=${encodeURIComponent(version)}` : ""}`);
export const papersToAgree = () => getJson<{ to_agree: Paper[]; today: string }>(`${PAPERS}/to-agree`);
export const agreeToPapers = (papers: Paper[]) =>
  postJson(`${PAPERS}/agree`, { seen: Object.fromEntries(papers.map((paper) => [paper.key, paper.counts_from])) });
export const loadAgreements = () => getJson<Agreement[]>(`${PAPERS}/agreements`);

/** "2026-12-25" as "December 25, 2026". */
export function longDay(day: string): string {
  return inWords(new Date(`${day}T12:00:00`));
}

/** The day of a moment the server saved, as it is here. */
export function dayOf(moment: string): string {
  return inWords(serverTime(moment));
}

function inWords(day: Date): string {
  return day.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}
