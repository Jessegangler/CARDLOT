import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import paperList from "../../../../backend/cardlot/services/papers.py?raw";
import { App } from "../../app/App";
import { AgreeToPapers } from "./AgreeToPapers";
import { PAPER_LINKS } from "./papersApi";

const TERMS = {
  key: "terms",
  title: "Terms of service",
  counts_from: "2027-02-01",
  is_draft: false,
  what_changed: "The price.",
};
let answers: Record<string, unknown>;
const sent: unknown[] = [];

beforeEach(() => {
  sent.length = 0;
  answers = {};
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      if (init.method === "POST") sent.push(JSON.parse(init.body as string));
      return new Response(JSON.stringify(answers[path] ?? {}));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

it("links to every paper the server has", () => {
  const keys = [...paperList.matchAll(/^ {4}"([\w-]+)": (?:True|False),/gm)].map(([, key]) => key);
  expect(keys).toEqual(Object.keys(PAPER_LINKS));
});

it("shows a paper without anyone signed in", async () => {
  const text = "Read **this** first.\n\n## What we keep\n\n- Names\n- [More](https://example.com/x)\n\n<b>as typed</b>";
  answers["/api/papers/terms"] = { ...TERMS, text, versions: ["2027-02-01", "2026-12-25"] };
  window.location.hash = "#/papers/terms";
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Terms of service" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "What we keep" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "More" })).toHaveAttribute("href", "https://example.com/x");
  expect(screen.getByText("<b>as typed</b>")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "December 25, 2026" })).toHaveAttribute("href", "#/papers/terms/2026-12-25");
  expect(screen.queryByLabelText("Username")).toBeNull();
});

it("saves the version that was on the screen, after a tick", async () => {
  answers["/api/papers/to-agree"] = { to_agree: [TERMS], today: "2027-02-01" };
  render(<AgreeToPapers logOut={vi.fn()} />);
  expect(await screen.findByText("What changed: The price.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Later" })).toBeNull(); // it counts already
  expect(screen.getByRole("button", { name: "I agree" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "I agree" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sent).toEqual([{ seen: { terms: "2027-02-01" } }]);
});

it("can wait until a new version counts", async () => {
  answers["/api/papers/to-agree"] = { to_agree: [TERMS], today: "2027-01-15" };
  render(<AgreeToPapers logOut={vi.fn()} />);
  expect(await screen.findByText(/counts from February 1, 2027/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Later" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(sent).toEqual([]);
});
