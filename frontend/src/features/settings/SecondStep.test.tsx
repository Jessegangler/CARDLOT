import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SecondStep } from "./SecondStep";

const STEP = "/api/auth/second-step";
const CODES = ["aaaa-bbbb-cccc-dddd", "eeee-ffff-gggg-hhhh"];
let on: boolean;
let required: boolean;
const sent: [string, unknown][] = [];

const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  on = required = false;
  sent.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit) => {
      const reply = (body: unknown) => new Response(JSON.stringify(body));
      if (path === STEP) return reply({ on, required, codes_left: on ? CODES.length : 0 });
      sent.push([path.replace(`${STEP}/`, ""), JSON.parse(init.body as string)]);
      if (path === `${STEP}/start`) return reply({ key: "TESTKEY", picture: "data:image/svg+xml,test" });
      on = path !== `${STEP}/off`;
      return reply(on ? { recovery_codes: CODES } : { on });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("sets up the app, then shows the recovery codes once", async () => {
  render(<SecondStep say={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Set it up" }));
  type(/Your password/, "test-password");
  press("Next");
  expect(await screen.findByAltText(/QR code/)).toHaveAttribute("src", "data:image/svg+xml,test");
  expect(screen.getByText("TESTKEY")).toBeInTheDocument();
  type(/six numbers/, "123456");
  press("Switch it on");
  expect(await screen.findByText(CODES[0])).toBeInTheDocument();
  press("I have them");
  expect(await screen.findByText(/You have 2 recovery codes left/)).toBeInTheDocument();
  expect(screen.queryByText(CODES[0])).toBeNull();
  expect(sent).toEqual([
    ["start", { current_password: "test-password", code: "" }],
    ["confirm", { code: "123456" }],
  ]);
});

it("switches off with the password and a code", async () => {
  on = true;
  const say = vi.fn();
  render(<SecondStep say={say} />);
  fireEvent.click(await screen.findByRole("button", { name: "Switch it off" }));
  type(/Your password/, "test-password");
  expect(screen.getByRole("button", { name: "Switch it off" })).toBeDisabled();
  type(/Code from your app/, "123456");
  press("Switch it off");
  await waitFor(() => expect(say).toHaveBeenCalled());
  expect(sent).toEqual([["off", { current_password: "test-password", code: "123456" }]]);
});

it("can't be switched off by who needs it", async () => {
  on = required = true;
  render(<SecondStep say={vi.fn()} />);
  expect(await screen.findByRole("button", { name: "Move to a new phone" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Switch it off" })).toBeNull();
});
