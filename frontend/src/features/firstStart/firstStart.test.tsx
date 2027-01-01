import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GO_EVENT } from "../../lib/goTo";
import { FirstStart } from "./FirstStart";
import { GettingSetUp } from "./GettingSetUp";
import type { FirstStart as Saved, SetupStep } from "./firstStartApi";

const ME = { id: 1, name: "Pat" };
const step = (key: SetupStep["key"], rest: Partial<SetupStep> = {}): SetupStep => ({
  key,
  is_done: false,
  put: "open",
  ...rest,
});

let saved: Saved;
let sent: { path: string; body: Record<string, unknown> }[];

function server(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const path = String(input);
  const answer = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));
  if (init?.method && init.method !== "GET") {
    const body = JSON.parse(String(init.body));
    sent.push({ path, body });
    if (path.endsWith("/page")) saved = { ...saved, page: body.page };
    const key = path.split("/steps/")[1];
    if (key) saved = { ...saved, steps: saved.steps.map((each) => (each.key === key ? { ...each, ...body } : each)) };
  }
  if (path.startsWith("/api/first-start")) return answer(saved);
  if (path === "/api/business") return answer({ legal_name: "", display_name: "", sports: { hidden: [], added: [] } });
  if (path === "/api/business/owners/shares") return answer({ whole: 630000, closed_through: null, changes: [] });
  return answer([]);
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const pick = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const bodyTo = (path: string) => sent.find((each) => each.path === path)?.body;

describe("the first start of a new business (#441)", () => {
  beforeEach(() => {
    localStorage.clear();
    sent = [];
    saved = { show: "pages", page: 1, came_from: "", used: [], steps: [] };
    vi.stubGlobal("fetch", vi.fn(server));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("asks for the first page, saves it, and goes on with who owns it", async () => {
    render(<FirstStart me={ME} logOut={null} />);
    await screen.findByRole("heading", { name: "Your business" });
    press("Next");
    expect(screen.getByRole("alert")).toHaveTextContent("Type the name of your business.");
    expect(sent).toEqual([]);

    pick(/called/, "Made-up Cards");
    pick(/Which state/, "TX");
    pick(/What is your business\?/, "llc");
    press("Next");
    await screen.findByRole("heading", { name: "Who owns it" });
    expect(bodyTo("/api/business")).toMatchObject({
      legal_name: "Made-up Cards",
      state: "TX",
      time_zone: "central",
      legal_structure: "llc",
    });

    // Just one owner: it is filled in already.
    press("Next");
    await screen.findByRole("heading", { name: "What do you do?" });
    expect(bodyTo("/api/business/owners/shares")).toEqual({
      from_day: null,
      shares: [{ owner_id: null, name: "Pat", share: 630000 }],
    });
  });

  it("keeps what was typed when the browser closes", async () => {
    render(<FirstStart me={ME} logOut={null} />);
    await screen.findByRole("heading", { name: "Your business" });
    pick(/called/, "Made-up Cards");
    cleanup();
    render(<FirstStart me={ME} logOut={null} />);
    expect(await screen.findByLabelText(/called/)).toHaveValue("Made-up Cards");
  });

  it("opens where they left, and can skip the page after it", async () => {
    saved.page = 3;
    render(<FirstStart me={ME} logOut={null} />);
    await screen.findByRole("heading", { name: "What do you do?" });
    press("Skip");
    await screen.findByRole("heading", { name: "How do you keep track today?" });
    expect(sent.map((each) => each.path)).toEqual(["/api/first-start/page"]);
  });
});

describe("the Getting set up list", () => {
  beforeEach(() => {
    sent = [];
    vi.stubGlobal("fetch", vi.fn(server));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows what is really done, and its button opens the right window", async () => {
    saved = {
      show: "list",
      page: 4,
      came_from: "spreadsheet",
      used: [],
      steps: [step("sale", { is_done: true }), step("cards")],
    };
    render(<GettingSetUp onHome />);
    expect(await screen.findByText("1 of 2 done")).toBeInTheDocument();
    const opened = vi.fn();
    window.addEventListener(GO_EVENT, (event) => opened((event as CustomEvent).detail), { once: true });
    press("Bring in a spreadsheet");
    expect(opened).toHaveBeenCalledWith({ screen: "inventory", tab: "db", open: "spreadsheet" });
  });

  it("leaves Home by itself once everything is done or skipped", async () => {
    saved = { show: "list", page: 4, came_from: "", used: [], steps: [step("bank")] };
    render(<GettingSetUp onHome />);
    await screen.findByText("0 of 1 done");
    expect(sent).toEqual([]);
    press("Skip");
    expect(await screen.findByText(/That was everything/)).toBeInTheDocument();
    await waitFor(() => expect(sent.map((each) => each.path)).toContain("/api/first-start/close"));
  });
});
