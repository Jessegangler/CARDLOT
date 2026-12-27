// "Ask us" and "Something's missing" (#452): an email to whoever answers. It shows all that goes with it.

import { useEffect, useState, type FormEvent } from "react";
import { lastFailure } from "../../lib/lastFailure";
import { ErrorNote } from "../bookkeeping/ui";
import { useAction } from "../bookkeeping/useLoad";
import { askUs, loadMyEmail, pageOnly, type AskedKind, type HelpDesk } from "./askApi";

/** As the server allows (backend/cardlot/routes/help.py). */
const LONGEST_TEXT = 4000;

const WORDS = {
  question: { title: "Ask us", text: "What do you want to know?", thanks: "Your question is sent." },
  idea: { title: "Something's missing", text: "What should CARDLOT do?", thanks: "Thank you. Your idea is sent." },
};

interface Props {
  kind: AskedKind;
  /** The page Help was opened on. */
  address: string;
  desk: HelpDesk;
}

export function AskUs({ kind, address, desk }: Props) {
  const [text, setText] = useState("");
  const [answerTo, setAnswerTo] = useState("");
  const [sent, setSent] = useState(false);
  // As it was on opening: what is on the screen is what goes.
  const [lastError] = useState(lastFailure);
  const { busy, error, run } = useAction();
  const page = pageOnly(address);
  const words = WORDS[kind];
  const isQuestion = kind === "question";

  useEffect(() => {
    let stillHere = true;
    loadMyEmail().then(
      (email) => stillHere && setAnswerTo((typed) => typed || email),
      () => undefined, // then they type it
    );
    return () => {
      stillHere = false;
    };
  }, []);

  if (sent) {
    return (
      <div role="status">
        <h2 className="h2">{words.thanks}</h2>
        {isQuestion ? (
          <p>
            The answer comes to {answerTo.trim()}
            {desk.answer_time ? `, within ${desk.answer_time}` : ""}.
          </p>
        ) : null}
      </div>
    );
  }
  const send = (event: FormEvent) => {
    event.preventDefault();
    void run(
      () => askUs({ kind, text, answer_to: answerTo, page, last_error: lastError }),
      () => setSent(true),
    );
  };
  return (
    <form className="help-form" onSubmit={send}>
      <h2 className="h2">{words.title}</h2>
      {isQuestion && desk.answer_time ? <p>We answer within {desk.answer_time}.</p> : null}
      <label>
        <span className="lbl">{words.text}</span>
        <textarea
          className="in"
          rows={6}
          required
          autoFocus
          maxLength={LONGEST_TEXT}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <p>Please leave out card numbers, prices and bank details.</p>
      <label>
        <span className="lbl">
          {isQuestion ? "Your email address, for the answer" : "Your email address, if we may ask you more"}
        </span>
        <input
          className="in"
          type="email"
          required={isQuestion}
          value={answerTo}
          onChange={(event) => setAnswerTo(event.target.value)}
        />
      </label>
      <div className="help-sent-along">
        <b>This goes with it, and nothing else:</b>
        <ul>
          <li>The page you were on: {page}</li>
          <li>CARDLOT&apos;s version: {desk.version}</li>
          <li>A technical note on what went wrong last: {lastError || "nothing"}</li>
        </ul>
      </div>
      <ErrorNote text={error} />
      <div>
        <button className="btn" disabled={busy}>
          {busy ? "Sending…" : "Send"}
        </button>
      </div>
    </form>
  );
}
