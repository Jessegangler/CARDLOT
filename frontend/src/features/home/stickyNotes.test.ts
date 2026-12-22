import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppLogic } from "../../app/appLogic.js";

const NOTE = { id: "n1", to: "Lucas", from: "Jaren", text: "TEST note", x: 10, y: 10, rot: 0 };

describe("Sticky notes belong to one partner", () => {
  // The app's state is still untyped JavaScript.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let logic: any;
  let trash: HTMLElement;

  beforeEach(() => {
    logic = new AppLogic(() => {});
    logic.setState({ notes: [NOTE], signInOn: true });
    document.body.innerHTML =
      '<div class="board" data-board="Lucas"><div data-note="n1"></div><div class="pad"></div></div><div data-trash></div>';
    trash = document.querySelector<HTMLElement>("[data-trash]")!;
    // jsdom has no layout, so say what is under the pointer.
    document.elementFromPoint = () => trash;
  });
  afterEach(() => {
    document.body.innerHTML = "";
    Reflect.deleteProperty(document, "elementFromPoint");
  });

  const board = (name: string) => logic.homeVals().members.find((member: { name: string }) => member.name === name);

  /** Presses on the element and lets go over the trash can. */
  function dragToTrash(selector: string, press: (event: unknown) => void) {
    const currentTarget = document.querySelector(selector);
    press({ button: 0, clientX: 0, clientY: 0, currentTarget, target: currentTarget, preventDefault: () => {} });
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 50, clientY: 50 }));
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 50, clientY: 50 }));
  }

  it("lets the owner throw a note away", () => {
    logic.setState({ me: "Lucas" });
    dragToTrash("[data-note]", board("Lucas").notes[0].down);
    expect(logic.state.notes).toEqual([]);
  });

  it.each(["Jesse", "Jaren", ""])("does not let %j use Lucas's note, not even its writer", (me) => {
    logic.setState({ me });
    const lucas = board("Lucas");
    dragToTrash("[data-note]", lucas.notes[0].down);
    expect(logic.state.notes).toEqual([NOTE]);
    expect(logic.state.toast).toContain("Only Lucas can use Lucas's sticky notes.");
    expect(lucas.notes[0].cls).toContain("stickyLocked");
    expect(lucas.canOpenRecap).toBe(false);
  });

  it("lets a partner write another partner a note, which is locked once it is written", () => {
    logic.setState({ me: "Jesse", notes: [] });
    const pad = document.querySelector(".pad");
    board("Lucas").padDown({ button: 0, clientX: 0, clientY: 0, currentTarget: pad, target: pad, preventDefault() {} });
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 0, clientY: 0 }));
    expect(logic.state.notes).toMatchObject([{ to: "Lucas", from: "Jesse", editing: true }]);
    expect(board("Lucas").notes[0].cls).not.toContain("stickyLocked");

    board("Lucas").notes[0].finish({ target: { value: "TEST call me" } });
    expect(board("Lucas").notes[0]).toMatchObject({ text: "TEST call me", from: "Jesse", editing: false });
    expect(board("Lucas").notes[0].cls).toContain("stickyLocked");
    expect(logic.state.notifs[0]).toMatchObject({ for: "Lucas", body: expect.stringContaining("TEST call me") });
  });

  it("offers switching to another partner only while sign-in is off", () => {
    expect(logic.homeVals().meBtns).toEqual([]);
    logic.setState({ signInOn: null });
    expect(logic.homeVals().meBtns).toEqual([]);
    logic.setState({ signInOn: false });
    expect(logic.homeVals().meBtns).toHaveLength(3);
    expect(board("Lucas").canOpenRecap).toBe(true); // nobody picked yet
  });
});
