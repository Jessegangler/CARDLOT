import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { AlertAddress } from "./AlertAddress";

const EMAILS = { can_send: true, address: "test@example.com", confirmed: false, kinds: {} };
afterEach(cleanup);

const asks = () => ({
  sendCode: vi.fn().mockResolvedValue({ sent_to: "test@example.com" }),
  confirm: vi.fn().mockResolvedValue({}),
  confirmed: vi.fn(),
});

test("a code proves the address before any email goes there", async () => {
  const on = asks();
  render(<AlertAddress emails={EMAILS} {...on} />);
  expect(screen.queryByLabelText("Code")).toBeNull();
  fireEvent.click(screen.getByText("Send me a code"));
  fireEvent.change(await screen.findByLabelText("Code"), { target: { value: "123456" } });
  fireEvent.click(screen.getByText("Confirm"));
  await waitFor(() => expect(on.confirmed).toHaveBeenCalled());
  expect(on.confirm).toHaveBeenCalledWith("123456");
});

test.each([
  [{ can_send: false }, /No emails go out yet/],
  [{ address: "" }, /Save your email address/],
  [{ confirmed: true }, /They go to test@example.com/],
])("nothing to do when %o", (now, words) => {
  render(<AlertAddress emails={{ ...EMAILS, ...now }} {...asks()} />);
  expect(screen.getByText(words)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
