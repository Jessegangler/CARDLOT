import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppLogic } from "../../app/appLogic.js";
import { setTeam } from "../../lib/team";

const DRAFT = { id: "n1", board: "Jaren", to: "Lucas", from: "Jaren", text: "TEST note", x: 10, y: 10, rot: 0 };
const GIVEN = { ...DRAFT, board: "Lucas" };

describe("Sticky notes belong to one partner", () => {
  // The app's state is still untyped JavaScript.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let logic: any;
  /** What was sent to the server, such as "DELETE /api/notes/7". */
  let sent: string[];
  let serverIsDown: boolean;

  beforeEach(() => {
    sent = [];
    serverIsDown = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init: RequestInit = {}) => {
        if (path.startsWith("/api/auth/")) return new Response("{}", { status: 404 }); // nobody signs in by itself
        const change = init.method && init.method !== "GET";
        const whose = init.body ? ` for ${JSON.stringify(JSON.parse(String(init.body)).to_name)}` : "";
        if (change) sent.push(`${init.method} ${path}${whose}`);
        if (change && serverIsDown) return new Response('{"detail":"TEST down."}', { status: 500 });
        return new Response(JSON.stringify(change ? { id: 7 } : []));
      }),
    );
    setTeam({
      members: ["Jesse", "Lucas", "Jaren"].map((name) => ({ id: name, name, color: "#475569", active: true })),
    });
    logic = new AppLogic(() => {});
    logic.setState({ me: "Jaren", notes: [DRAFT], signInOn: true });
    document.body.innerHTML = `
      <div class="board" data-board="Jaren"><div data-note></div></div>
      <div class="board" data-board="Lucas"><div data-note></div></div>
      <div class="board" data-board="Jesse"></div>
      <div data-trash></div>`;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
    Reflect.deleteProperty(document, "elementFromPoint");
  });

  const board = (name: string) => logic.homeVals().members.find((member: { name: string }) => member.name === name);

  /** Drags the first note on this partner's board and lets go over another element. */
  function drag(owner: string, onto: string) {
    // jsdom has no layout, so say what is under the pointer.
    document.elementFromPoint = () => document.querySelector(onto);
    const note = document.querySelector(`[data-board=${owner}] [data-note]`);
    const press = { button: 0, clientX: 0, clientY: 0, currentTarget: note, target: note, preventDefault() {} };
    board(owner).notes[0].down(press);
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 50, clientY: 50 }));
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 50, clientY: 50 }));
  }

  function clickBoard(owner: string) {
    const spot = document.querySelector(`[data-board=${owner}]`);
    const click = { clientX: 30, clientY: 30, currentTarget: spot, target: spot };
    board(owner).pressBoard(click);
    board(owner).clickBoard(click);
  }

  it("starts a note by clicking your own board, and only there", () => {
    logic.setState({ notes: [] });
    clickBoard("Lucas");
    expect(logic.state.notes).toEqual([]);
    clickBoard("Jaren");
    expect(logic.state.notes).toMatchObject([{ board: "Jaren", to: "Jaren", from: "Jaren", editing: true }]);
    clickBoard("Jaren"); // only finishes the open note
    expect(logic.state.notes).toHaveLength(1);
  });

  it("starts a note with the subject the board is filtered to, so it stays in sight when done", () => {
    const noteSubjects = [
      { id: 1, name: "TEST Shipping", archived: false },
      { id: 2, name: "TEST Old", archived: true },
    ];
    logic.setState({ notes: [], noteSubjects, noteFilter: 1 });
    clickBoard("Jaren");
    logic.setState({ notes: [{ ...logic.state.notes[0], text: "TEST note" }] });
    logic.finishNote(logic.state.notes[0].id);
    expect(board("Jaren").notes).toMatchObject([{ subject: "TEST Shipping" }]);

    // An archived one can't be put on a new note.
    logic.setState({ notes: [], noteFilter: 2 });
    clickBoard("Jaren");
    expect(logic.state.notes[0].subjectId).toBeNull();
  });

  it("works for a team of any size, with people who have the same name", () => {
    for (const size of [1, 3, 5, 12]) {
      const people = Array.from({ length: size }, (_, at) => ({
        id: `Test-${at}`,
        name: "Sam",
        color: "#475569",
        active: true,
      }));
      setTeam({ members: people });
      const note = { ...DRAFT, board: "Test-0", to: "Test-0", from: "Test-0" };
      logic.setState({ me: "Test-0", notes: [note], signInOn: false });
      const { members, meBtns } = logic.homeVals();
      expect(members.map((member: { isYou: boolean }) => member.isYou)).toEqual(people.map((_, at) => at === 0));
      expect(members[0].notes[0].forChoices).toHaveLength(size);
      expect(meBtns).toHaveLength(size === 1 ? 0 : size); // alone, there is nobody else to try the app as
    }
  });

  it("makes a given note its new owner's alone", () => {
    drag("Jaren", "[data-board=Lucas]");
    expect(logic.state.notes).toMatchObject([{ board: "Lucas", to: "Lucas", from: "Jaren" }]);

    drag("Lucas", "[data-trash]"); // its writer can't touch it any more
    expect(logic.state.notes).toHaveLength(1);
    logic.setState({ me: "Lucas" });
    drag("Lucas", "[data-trash]");
    expect(logic.state.notes).toEqual([]);
  });

  it("does not give a note to a partner it isn't for, or pass on someone else's note", () => {
    drag("Jaren", "[data-board=Jesse]");
    expect(logic.state.notes).toEqual([DRAFT]);

    logic.setState({ me: "Lucas", notes: [GIVEN] });
    drag("Lucas", "[data-board=Jesse]");
    expect(logic.state.notes).toEqual([GIVEN]);
  });

  it("saves a note on your own board first, and moves it when it is given", async () => {
    logic.setNote("n1", { editing: true });
    logic.finishNote("n1");
    await vi.waitFor(() => expect(logic.state.notes).toMatchObject([{ id: 7, board: "Jaren", to: "Lucas" }]));
    expect(sent).toEqual(['POST /api/notes for "Jaren"']);
    drag("Jaren", "[data-board=Lucas]");
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(sent.slice(1)).toEqual(['POST /api/notes for "Lucas"', "DELETE /api/notes/7"]);
  });

  it("keeps the note on its writer's board when giving it fails", async () => {
    serverIsDown = true;
    drag("Jaren", "[data-board=Lucas]");
    await vi.waitFor(() => expect(logic.state.notes).toEqual([DRAFT]));
    expect(logic.state.toast).toContain("The note was not given.");
  });

  const MINE = { ...DRAFT, id: 5, to: "Jaren" };

  it("makes a note a to-do, and deletes the note only once the to-do is saved", async () => {
    logic.setState({ notes: [{ ...MINE, from: "Lucas" }] });
    board("Jaren").notes[0].takeOn();
    expect(logic.state.notes).toEqual([]);
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent).toEqual(["POST /api/tasks for undefined", "DELETE /api/notes/5"]);
    expect(logic.state.tasks.Jaren).toMatchObject([{ id: 7, askDue: true }]);
  });

  it("keeps the note, and no to-do, when the to-do can't be saved", async () => {
    serverIsDown = true;
    logic.setState({ notes: [MINE] });
    board("Jaren").notes[0].takeOn();
    await vi.waitFor(() => expect(logic.state.notes).toMatchObject([MINE]));
    expect(logic.state.tasks.Jaren).toEqual([]);
    expect(sent).toEqual(["POST /api/tasks for undefined"]);
  });

  it("lets only the owner of a board open, take on or throw away its notes", () => {
    logic.setState({ notes: [{ ...GIVEN, id: 5 }] });
    const [note] = board("Lucas").notes;
    for (const use of [note.openIt, note.takeOn, note.throwAway]) use();
    expect(logic.state.notes).toEqual([{ ...GIVEN, id: 5 }]);
    expect(sent).toEqual([]);
  });

  it("deletes a thrown away note only when it can't be brought back any more", () => {
    vi.useFakeTimers();
    try {
      logic.setState({ notes: [MINE] });
      board("Jaren").notes[0].throwAway();
      expect(logic.state.notes).toEqual([]);
      board("Jaren").bringBack();
      vi.advanceTimersByTime(60_000);
      expect(logic.state.notes).toMatchObject([MINE]);
      expect(sent).toEqual([]);
      board("Jaren").notes[0].throwAway();
      vi.advanceTimersByTime(60_000);
      expect(sent).toEqual(["DELETE /api/notes/5"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens a note again with its words when they can't be saved", async () => {
    serverIsDown = true;
    logic.setState({ notes: [{ ...MINE, editing: true, kept: "TEST before", text: "TEST after" }] });
    logic.finishNote(5);
    await vi.waitFor(() => expect(logic.state.toast).toContain("The note was not saved."));
    expect(logic.state.notes).toMatchObject([{ id: 5, text: "TEST after", editing: true }]);
  });

  it("offers switching to another partner only while sign-in is off", () => {
    expect(logic.homeVals().meBtns).toEqual([]);
    logic.setState({ signInOn: null });
    expect(logic.homeVals().meBtns).toEqual([]);
    logic.setState({ signInOn: false });
    expect(logic.homeVals().meBtns).toHaveLength(3);
  });

  it("saves a note when only its subject changed, and keeps the subject when it is given", async () => {
    const noted = { ...DRAFT, id: 5, to: "Jaren", subjectId: 1 };
    logic.setState({ notes: [noted], noteSubjects: [{ id: 2, name: "TEST Shipping", archived: false }] });
    logic.openNote(5);
    logic.closeNotes();
    expect(sent).toEqual([]);
    logic.openNote(5);
    board("Jaren").notes[0].subjectChoices[1].pick();
    logic.closeNotes();
    expect(sent).toHaveLength(1);
    expect(board("Jaren").notes[0].subject).toBe("TEST Shipping");
    logic.giveNote(5, "Lucas");
    await vi.waitFor(() => expect(sent).toContain("DELETE /api/notes/5"));
    expect(logic.state.notes[0]).toMatchObject({ board: "Lucas", subjectId: 2, handedFrom: 5 });
  });
});
