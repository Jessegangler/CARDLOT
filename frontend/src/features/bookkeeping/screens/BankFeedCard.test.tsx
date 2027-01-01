import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { booksApi, type Account, type BankConnection } from "../api";
import { BankFeedCard } from "./BankFeedCard";

const ACCOUNT = { id: 7, name: "Test Bank", bank_account_number: "", is_bank: true, active: true } as Account;
const CONNECTION: BankConnection = {
  id: 1,
  account_id: 7,
  institution_name: "Test Credit Union",
  bank_account_mask: "0000",
  environment: "production",
  start_date: "2026-12-01",
  last_synced_at: "2026-12-21T20:00:00",
  needs_account_choice: false,
  needs_sign_in: false,
  error: "",
};

function serverHas(environment: string, connections: BankConnection[] = []) {
  vi.spyOn(booksApi, "accounts").mockResolvedValue([ACCOUNT]);
  vi.spyOn(booksApi, "bankConnections").mockResolvedValue({ environment, connections });
}

async function show(isApprover = true) {
  const onNewLines = vi.fn();
  render(<BankFeedCard isApprover={isApprover} onNewLines={onNewLines} />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  return onNewLines;
}

const button = (name: string) => screen.queryByRole("button", { name });

describe("Live bank feed", () => {
  const bankPage = { opener: {} as unknown, location: { href: "" }, close: vi.fn() };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(window, "open").mockReturnValue(bankPage as unknown as Window);
    vi.spyOn(booksApi, "startBankLink").mockResolvedValue({ link_token: "TEST-link", url: "https://bank.test/" });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("opens the bank's page and closes the dialog once the server has the connection", async () => {
    serverHas("production");
    const finish = vi
      .spyOn(booksApi, "finishBankLink")
      .mockResolvedValueOnce({ connection: null })
      .mockResolvedValueOnce({ connection: CONNECTION });
    const onNewLines = await show();

    fireEvent.click(button("Connect bank account")!);
    fireEvent.click(button("Go to the bank's page")!);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(bankPage.location.href).toBe("https://bank.test/");
    expect(bankPage.opener).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByRole("dialog")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(finish).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onNewLines).toHaveBeenCalled();
  });

  it("puts the empty page away while the password is asked for, and opens a new one after it", async () => {
    serverHas("production");
    let typed = () => {};
    vi.spyOn(booksApi, "startBankLink").mockImplementation((_account, _date, beforeAsking) => {
      beforeAsking();
      return new Promise((answer) => {
        typed = () => answer({ link_token: "TEST-link", url: "https://bank.test/after" });
      });
    });
    await show();
    fireEvent.click(button("Connect bank account")!);
    fireEvent.click(button("Go to the bank's page")!);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(bankPage.close).toHaveBeenCalledTimes(1);
    expect(window.open).toHaveBeenCalledTimes(1);
    typed();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(window.open).toHaveBeenCalledTimes(2);
    expect(bankPage.location.href).toBe("https://bank.test/after");
  });

  it("says so when the bank's page was closed early, and stops asking", async () => {
    serverHas("production");
    const finish = vi.spyOn(booksApi, "finishBankLink").mockRejectedValue(new Error("Nothing was connected."));
    await show();
    fireEvent.click(button("Connect bank account")!);
    fireEvent.click(button("Go to the bank's page")!);
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(screen.getByRole("alert").textContent).toBe("Nothing was connected.");
    expect(finish).toHaveBeenCalledTimes(1);
    expect(button("Go to the bank's page")).toBeTruthy();
  });

  it("asks for a new sign-in when the bank wants one", async () => {
    serverHas("production", [{ ...CONNECTION, needs_sign_in: true, error: "The bank wants you to sign in again." }]);
    await show();
    expect(button("Check now")).toBeNull();
    fireEvent.click(button("Sign in again")!);
    expect(screen.getByRole("dialog", { name: "Sign in to the bank again" })).toBeTruthy();
  });

  it("disconnects only after a second click", async () => {
    serverHas("production", [CONNECTION]);
    const disconnect = vi.spyOn(booksApi, "disconnectBank").mockResolvedValue({});
    await show();
    fireEvent.click(button("Disconnect")!);
    expect(disconnect).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Disconnect" })[1]);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(disconnect).toHaveBeenCalledWith(1);
  });

  it("offers no button before the keys are set, or to anyone but the approver", async () => {
    serverHas("");
    const states = JSON.stringify([{ key: "bank", state: "not_connected", unfinished: false }]);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(states));
    await show();
    expect(screen.getByText(/not connected to your bank yet/)).toBeTruthy();
    expect(button("Connect bank account")).toBeNull();
    cleanup();
    serverHas("production");
    await show(false);
    expect(button("Connect bank account")).toBeNull();
  });
});
