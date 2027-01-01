// The guide behind a Connect button (#440): one step on the screen at a time, with the box for what the person brings
// back in that same step. Leave and come back, and it opens where it was.

import { useEffect, useId, useRef, useState, type ComponentType, type FormEvent } from "react";
import { goTo as openPage, openHelp, type AppLink } from "../../lib/goTo";
import type { Connection } from "../../lib/connections";
import { ErrorNote } from "../bookkeeping/ui";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadConnections, loadPlaces, savePlace, type ConnectionState } from "./connectionsApi";
import { StepPicture, type Picture } from "./StepPicture";

interface Box {
  /** The same name the other site uses. */
  label: string;
  example: string;
  button: string;
  works: string;
  /** Has it tried at the service. Fails with what to do. */
  send: (typed: string) => Promise<ConnectionState>;
}

/** A step that needs more than one box. It calls `right` when the person is done there. */
export interface OwnStepProps {
  right: () => void;
}

export interface Step {
  title: string;
  text: string;
  open?: { label: string; url: string };
  picture?: Picture;
  /** Something to read or copy for this step. */
  extra?: ComponentType;
  box?: Box;
  own?: ComponentType<OwnStepProps>;
  /** Whoever has to approve you before you can go on. Left at this step, the page says "Waiting for eBay". */
  waitingFor?: string;
  /** The usual problems, for "I'm stuck". */
  stuck: string[];
}

export interface Guide {
  /** Under this name the step is kept. */
  id: string;
  service: Connection;
  /** The guide that comes right after this one. */
  next?: { label: string; guide: () => Guide };
  /** Instead of "Connect eBay" and "You're connected to eBay", for the keys that come before it. */
  title?: string;
  doneTitle?: string;
  /** A page to go on with at the finish. */
  after?: { label: string; link: AppLink };
  name: string;
  can: string;
  need: string[];
  time: string;
  steps: Step[];
  /** What the finish says under "You're connected". */
  done: (row: ConnectionState) => string;
  /** The button that opens the guide again once it is connected. */
  change?: string;
  /** What stops without it, and how to end it at the other side too. */
  ending?: { stops: string; there?: string; page?: string; url?: string };
  /** What comes in first, on the finish. */
  arriving?: ComponentType;
}

interface Props {
  guide: Guide;
  /** Opens at this step. Left out, where they left it. */
  from?: number;
  close: () => void;
}

export function ConnectionGuide({ guide, from, close }: Props) {
  const [now, setNow] = useState<Pick<Props, "guide" | "from">>({ guide, from });
  const places = useLoad(loadPlaces, now.guide.id);
  if (places.loading) return <section className="card">Loading…</section>;
  // Not knowing the step is no reason to keep someone out: they start at the first one.
  const leftAt = now.from ?? places.data?.[now.guide.id] ?? 0;
  return (
    <GuideSteps
      key={now.guide.id}
      guide={now.guide}
      close={close}
      leftAt={Math.min(leftAt, now.guide.steps.length)}
      goOnWith={(next) => setNow({ guide: next, from: 0 })}
    />
  );
}

/** Step 0 is what to have at hand, and the one after the last is the finish. */
function GuideSteps({ guide, close, leftAt, goOnWith }: Props & { leftAt: number; goOnWith: (next: Guide) => void }) {
  const [at, setAt] = useState(leftAt);
  const [furthest, setFurthest] = useState(leftAt);
  const [connected, setConnected] = useState<ConnectionState | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const last = guide.steps.length;

  // The keyboard and a screen reader go along to each new step.
  useEffect(() => heading.current?.focus(), [at, connected]);

  const goTo = (step: number) => {
    setAt(step);
    setFurthest(Math.max(furthest, step));
    remember(guide.id, step);
  };
  const finish = (row: ConnectionState) => {
    setConnected(row);
    remember(guide.id, 0);
  };
  const title = guide.title ?? `Connect ${guide.name}`;

  if (connected) {
    return (
      <section className="card guide guide-done" aria-label={title}>
        <span className="connection-sign connection-sign-connected" aria-hidden="true">
          ✓
        </span>
        <h2 className="h2" ref={heading} tabIndex={-1}>
          {guide.doneTitle ?? `You're connected to ${guide.name}`}
        </h2>
        <p role="status">{guide.done(connected)}</p>
        {guide.arriving ? <guide.arriving /> : null}
        <div className="guide-buttons">
          {guide.next ? (
            <button className="btn" onClick={() => guide.next && goOnWith(guide.next.guide())}>
              {guide.next.label}
            </button>
          ) : null}
          {guide.after ? (
            <button className="btn2" onClick={() => guide.after && openPage(guide.after.link)}>
              {guide.after.label}
            </button>
          ) : null}
          <button className={guide.next ? "btn2" : "btn"} onClick={close}>
            {guide.next ? "Later" : "Done"}
          </button>
        </div>
      </section>
    );
  }
  const step = at > 0 ? guide.steps[at - 1] : null;
  return (
    <section className="card guide" aria-label={title}>
      <div className="guide-top">
        <button className="btn2" onClick={close}>
          ‹ All connections
        </button>
        {step ? (
          <span className="guide-count">
            Step {at} of {last}
          </span>
        ) : null}
      </div>
      <progress className="guide-progress" max={last} value={at} aria-hidden="true" />
      <h2 className="h2" ref={heading} tabIndex={-1}>
        {step ? step.title : title}
      </h2>
      {step ? (
        <StepOnScreen
          key={at}
          step={step}
          passed={furthest > at}
          back={() => goTo(at - 1)}
          next={(row) => (at < last ? goTo(at + 1) : row && finish(row))}
          service={guide.service}
          isLast={at === last}
        />
      ) : (
        <BeforeYouStart guide={guide} start={() => goTo(1)} />
      )}
    </section>
  );
}

function BeforeYouStart({ guide, start }: { guide: Guide; start: () => void }) {
  return (
    <>
      <p>{guide.can}</p>
      <div>
        <b>Have this ready</b>
        <ul className="guide-list">
          {guide.need.map((each) => (
            <li key={each}>{each}</li>
          ))}
        </ul>
      </div>
      <p>{guide.time} You can stop at any step and go on later.</p>
      <div className="guide-buttons">
        <button className="btn" onClick={start}>
          Start
        </button>
      </div>
    </>
  );
}

interface StepProps {
  step: Step;
  /** They were further than this before, so its box was right. */
  passed: boolean;
  isLast: boolean;
  service: Connection;
  back: () => void;
  next: (row: ConnectionState | null) => void;
}

function StepOnScreen({ step, passed, isLast, service, back, next }: StepProps) {
  const { extra: Extra, own: Own } = step;
  const { error, run } = useAction();
  const [worked, setWorked] = useState(false);
  const mayGoOn = !(step.box || Own) || passed || worked;
  return (
    <>
      <p>{step.text}</p>
      {step.open ? (
        <a className="btn2 guide-open" href={step.open.url} target="_blank" rel="noreferrer">
          {step.open.label} ↗
        </a>
      ) : null}
      {step.picture ? <StepPicture {...step.picture} /> : null}
      {Extra ? <Extra /> : null}
      {Own ? (
        <Own
          right={() =>
            void run(async () => {
              if (!isLast) return next(null);
              const row = (await loadConnections()).find((each) => each.key === service);
              if (row) next(row);
            })
          }
        />
      ) : null}
      <ErrorNote text={error} />
      {step.box ? (
        <StepBox
          box={step.box}
          worked={worked}
          right={(row) => {
            setWorked(true);
            if (isLast) next(row);
          }}
        />
      ) : null}
      <details className="guide-stuck">
        <summary>I&apos;m stuck</summary>
        <ul className="guide-list">
          {step.stuck.map((each) => (
            <li key={each}>{each}</li>
          ))}
        </ul>
        <p>Still stuck? Help has more, and that is where you ask us.</p>
        <button className="btn2" onClick={openHelp}>
          Open Help
        </button>
      </details>
      <div className="guide-buttons">
        <button className="btn2" onClick={back}>
          Back
        </button>
        {isLast ? null : (
          <button className="btn" disabled={!mayGoOn} onClick={() => next(null)}>
            Next
          </button>
        )}
      </div>
    </>
  );
}

function StepBox({ box, worked, right }: { box: Box; worked: boolean; right: (row: ConnectionState) => void }) {
  const [typed, setTyped] = useState("");
  const { busy, error, run, clearError } = useAction();
  const id = useId();

  const send = (text: string) =>
    run(async () => {
      const row = await box.send(text.trim());
      setTyped(""); // a key doesn't stay on the screen
      right(row);
    });

  return (
    <form
      className="guide-box"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void send(typed);
      }}
    >
      <label className="lbl" htmlFor={id}>
        {box.label}
      </label>
      <div className="guide-box-row">
        <input
          id={id}
          className="in"
          autoComplete="off"
          spellCheck={false}
          placeholder={box.example}
          value={typed}
          disabled={busy}
          onChange={(event) => {
            setTyped(event.target.value);
            clearError();
          }}
          onPaste={(event) => {
            if (typed) return; // part of something they are typing
            event.preventDefault();
            const pasted = event.clipboardData.getData("text").trim();
            setTyped(pasted);
            void send(pasted);
          }}
        />
        <button className="btn" type="submit" disabled={busy || !typed.trim()}>
          {busy ? "Checking…" : box.button}
        </button>
      </div>
      <ErrorNote text={error} />
      {worked && !error ? (
        <div role="status" className="guide-works">
          ✓ {box.works}
        </div>
      ) : null}
    </form>
  );
}

/** Losing the place only means starting at an earlier step, so nobody is stopped for it. */
function remember(guide: string, step: number): void {
  savePlace(guide, step).catch((error: unknown) => console.error("Could not keep the step of the guide.", error));
}
