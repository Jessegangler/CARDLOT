import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaboSuggestions } from "./SaboSuggestions";
import { SaboWatchesTab } from "./SaboWatchesTab";

const LISTED = {
  id: 7,
  watch: "listed_too_long",
  job: "sales",
  text: "12 listings have sat 30 days or more",
  count: 12,
  first_seen_at: "2026-12-22T14:00:00",
  link: { screen: "inventory", tab: "db" },
};
const DRAFTS = {
  ...LISTED,
  id: 8,
  watch: "payouts_in_draft",
  job: "bookkeeping",
  text: "1 payout has been a draft for more than 3 days",
  link: { screen: "bookkeeping", books: "payouts" },
};

const watch = (key: string, job: string, number: number | null, active = true) => ({
  key,
  job,
  about: `TEST ${key}`,
  active,
  number,
  number_words: number === null ? "" : "days",
  number_min: 1,
  number_max: 365,
  bell: false,
  source: "TEST place",
  link: { screen: "inventory", tab: "db" },
});

let suggestions: { id: number; text: string; link: Record<string, string> }[];
let watches: ReturnType<typeof watch>[];
let sent: { path: string; method: string; body: unknown }[];

function reply(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

describe("Sabo's box and what it watches (#202)", () => {
  beforeEach(() => {
    suggestions = [LISTED, DRAFTS];
    watches = [watch("listed_too_long", "sales", 30), watch("hold_unassigned", "sales", null, false)];
    sent = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((path: string, init: RequestInit = {}) => {
        const method = init.method ?? "GET";
        if (method !== "GET") sent.push({ path, method, body: init.body ? JSON.parse(String(init.body)) : null });
        if (path.endsWith("/not-now")) suggestions = suggestions.filter((s) => !path.includes(`/${s.id}/`));
        if (path.startsWith("/api/sabo/suggestions")) {
          return reply({ suggestions, last_checked: "2026-12-22T15:05:00" });
        }
        if (path.startsWith("/api/audit-log")) return reply({ events: [], total: 0, area_counts: {}, people: [] });
        if (path.startsWith("/api/sabo/watches/") && method === "PATCH") {
          const key = path.split("/").pop();
          watches = watches.map((w) => (w.key === key ? { ...w, ...JSON.parse(String(init.body)) } : w));
          return reply(watches.find((w) => w.key === key));
        }
        if (path === "/api/sabo/watches") return reply(watches);
        return reply({ detail: "Not in this test." }, 404);
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("lists what Sabo found, opens the right page, and puts a line off", async () => {
    const goTo = vi.fn();
    render(<SaboSuggestions goTo={goTo} openWatches={vi.fn()} canChange />);
    const line = (await screen.findByText(LISTED.text)).closest(".sabo-line") as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Open" }));
    expect(goTo).toHaveBeenCalledWith({ screen: "inventory", tab: "db" });

    const drafts = screen.getByText(DRAFTS.text).closest(".sabo-line") as HTMLElement;
    fireEvent.click(within(drafts).getByRole("button", { name: "Open" }));
    expect(goTo).toHaveBeenLastCalledWith({ screen: "bookkeeping", books: { tab: "payouts", focus: null } });

    fireEvent.click(within(line).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByText(LISTED.text)).not.toBeInTheDocument());
    expect(sent[0].path).toBe("/api/sabo/suggestions/7/not-now");
    expect(
      screen.getByText("Nothing done with Sabo yet. Cards listed on eBay through Sabo show here."),
    ).toBeInTheDocument();
  });

  it("says nothing needs you, with when it last looked, and the accountant only reads", async () => {
    suggestions = [];
    render(<SaboSuggestions goTo={vi.fn()} openWatches={vi.fn()} canChange={false} />);
    expect(await screen.findByText("Nothing needs you right now.")).toBeInTheDocument();
    expect(screen.getByText(/Sabo last looked/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Look now" })).not.toBeInTheDocument();
  });

  it("switches a watch, changes its number, and lists what can't be watched yet with no switch", async () => {
    render(<SaboWatchesTab goTo={vi.fn()} canChange />);
    const toggle = await screen.findByRole("switch", { name: "TEST hold_unassigned" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    await waitFor(() => expect(sent[0]).toMatchObject({ method: "PATCH", body: { active: true } }));

    const number = screen.getByLabelText("TEST listed_too_long: days");
    fireEvent.change(number, { target: { value: "45" } });
    fireEvent.blur(number);
    await waitFor(() =>
      expect(sent[1]).toMatchObject({ path: "/api/sabo/watches/listed_too_long", body: { number: 45 } }),
    );

    fireEvent.click(screen.getAllByRole("checkbox", { name: "Bell" })[0]);
    await waitFor(() =>
      expect(sent[2]).toMatchObject({ path: "/api/sabo/watches/listed_too_long", body: { bell: true } }),
    );

    const notYet = screen.getByRole("region", { name: "Not yet" });
    expect(within(notYet).queryByRole("switch")).not.toBeInTheDocument();
    expect(within(notYet).getByRole("link", { name: "See the plan" })).toHaveAttribute(
      "href",
      "https://github.com/Jessegangler/CARDLOT/issues/153",
    );
  });

  it("sends a number once when Enter is pressed", async () => {
    render(<SaboWatchesTab goTo={vi.fn()} canChange />);
    const number = await screen.findByLabelText("TEST listed_too_long: days");
    number.focus();
    fireEvent.change(number, { target: { value: "45" } });
    fireEvent.keyDown(number, { key: "Enter" });
    fireEvent.blur(number);
    await waitFor(() => expect(screen.getByLabelText("TEST listed_too_long: days")).toBeEnabled());
    expect(sent).toEqual([{ path: "/api/sabo/watches/listed_too_long", method: "PATCH", body: { number: 45 } }]);
  });

  it("greys out every switch for the accountant", async () => {
    render(<SaboWatchesTab goTo={vi.fn()} canChange={false} />);
    expect(await screen.findByRole("switch", { name: "TEST listed_too_long" })).toBeDisabled();
  });
});
