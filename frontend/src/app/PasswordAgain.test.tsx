import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { postJson } from "../lib/apiClient";
import { PasswordAgain } from "./PasswordAgain";

let typed: boolean;
beforeEach(() => {
  typed = false;
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit) => {
      if (path !== "/api/auth/password-again") {
        return typed ? reply({ saved: init.body }) : reply({ detail: "Type your password again first." }, 428);
      }
      typed = JSON.parse(init.body as string).current_password === "test-password";
      return typed ? reply({ typed }) : reply({ detail: "The current password is wrong." }, 400);
    }),
  );
  render(<PasswordAgain />);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const type = (value: string) => {
  fireEvent.change(screen.getByLabelText("Your password"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Go on" }));
};

it("asks once for two at the same time, then sends both again", async () => {
  const both = Promise.all([postJson("/api/roles", { name: "a" }), postJson("/api/roles", { name: "b" })]);
  await screen.findByRole("dialog", { name: "Type your password again" });
  type("wrong");
  expect(await screen.findByRole("alert")).toHaveTextContent("The current password is wrong.");
  type("test-password");
  expect(await both).toEqual([{ saved: '{"name":"a"}' }, { saved: '{"name":"b"}' }]);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("does nothing when it is cancelled, and asks again the next time", async () => {
  const refused = expect(postJson("/api/roles", {})).rejects.toThrow("Type your password again first.");
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await refused;
  postJson("/api/roles", {}).catch(() => undefined);
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});
