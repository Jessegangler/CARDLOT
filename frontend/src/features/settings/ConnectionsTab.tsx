// Settings › Connections (#211, #440): at the top, in one line each, whether CARDLOT is connected to every service. Below,
// a card for each with what it's for and one button. "Connected" is only said once the server really reached it.

import { useEffect, useState } from "react";
import { mayFollow } from "../../lib/access";
import { CONNECT, CONNECTION_NAMES, type Connection } from "../../lib/connections";
import { usesChannel } from "../../lib/features";
import { goTo } from "../../lib/goTo";
import { serverTime } from "../../lib/serverTime";
import { usePracticeCopy } from "../../lib/usePracticeCopy";
import { can } from "../../lib/whoIsIn";
import { ErrorNote } from "../bookkeeping/ui";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { ConnectionGuide, type Guide } from "./ConnectionGuide";
import "./connections.css";
import { canCheck, checkConnection, disconnectYouTube, loadConnections, type ConnectionState } from "./connectionsApi";
import { YOUTUBE_GUIDE } from "./youtubeGuide";

/** The services whose guide is here. The others are still connected on a page of their own (CONNECT). */
const GUIDES: Partial<Record<Connection, Guide>> = { youtube: YOUTUBE_GUIDE };
const SIGNS = { connected: "✓", not_connected: "○", not_checked: "…", broken: "!" };
const GOOGLE_KEYS = "https://console.cloud.google.com/apis/credentials";

export function ConnectionsTab() {
  const loaded = useLoad(loadConnections);
  const [open, setOpen] = useState<Guide | null>(null);
  if (open) {
    return (
      <ConnectionGuide
        guide={open}
        close={() => {
          setOpen(null);
          loaded.reload();
        }}
      />
    );
  }
  if (!loaded.data) return <section className="card">{loaded.error || "Loading…"}</section>;
  const rows = loaded.data.filter((row) => row.state !== "not_connected" || usesChannel(row.key));
  return <Connections rows={rows} reload={loaded.reload} openGuide={setOpen} />;
}

interface ConnectionsProps {
  rows: ConnectionState[];
  reload: () => void;
  openGuide: (guide: Guide) => void;
}

function Connections({ rows, reload, openGuide }: ConnectionsProps) {
  const isPracticeCopy = usePracticeCopy();
  const { busy, error, run } = useAction();
  const waiting = rows.filter((row) => row.state === "not_checked" && canCheck(row.key)).map((row) => row.key);
  const waitingFor = waiting.join();

  // The page opens at once, and whoever wasn't reached yet is asked now.
  useEffect(() => {
    if (!waitingFor) return;
    let here = true;
    Promise.allSettled(waitingFor.split(",").map((key) => checkConnection(key as Connection))).then(
      () => here && reload(),
    );
    return () => {
      here = false;
    };
  }, [waitingFor, reload]);

  const connected = rows.filter((row) => row.state === "connected").length;
  const buttonFor = (row: ConnectionState) =>
    isPracticeCopy ? null : (
      <ConnectButton
        row={row}
        busy={busy}
        openGuide={openGuide}
        tryAgain={() => void run(() => checkConnection(row.key), reload)}
      />
    );
  return (
    <>
      <section className="card connections-now" aria-label="What is connected">
        <div className="connections-head">
          <h2 className="h2">Connections</h2>
          <b>
            {connected} of {rows.length} connected
          </b>
        </div>
        <p className="set-about">
          Every one is optional. Connect only what you use, and come back any time for the rest.
        </p>
        {isPracticeCopy ? (
          <p>This is a practice copy. It connects to nothing, so your real accounts are safe.</p>
        ) : null}
        <ul className="connections-lines" aria-live="polite">
          {rows.map((row) => (
            <li key={row.key} className={row.state === "broken" ? "connection-line-broken" : undefined}>
              <span className={`connection-sign connection-sign-${row.state}`} aria-hidden="true">
                {SIGNS[row.state]}
              </span>
              <span className="connection-words">
                <b>{lineFor(row)}</b> {row.state === "broken" ? row.problem : lastChecked(row)}
              </span>
              {row.state === "connected" ? null : buttonFor(row)}
            </li>
          ))}
        </ul>
        <ErrorNote text={error} />
      </section>
      <div className="connections-cards">
        {rows.map((row) => (
          <ConnectionCard key={row.key} row={row} reload={reload} openGuide={openGuide} button={buttonFor(row)} />
        ))}
      </div>
    </>
  );
}

function lineFor({ key, state }: ConnectionState): string {
  const { to } = CONNECTION_NAMES[key];
  if (state === "connected") return `You're connected to ${to}.`;
  if (state === "not_checked") return `Checking the connection to ${to}…`;
  if (state === "broken") return `The connection to ${to} needs you.`;
  return `You're not connected to ${to} yet.`;
}

function lastChecked({ checked_at }: ConnectionState): string {
  return checked_at ? `Last checked ${ago(serverTime(checked_at))}.` : "";
}

/** "5 minutes ago", in the biggest unit that fits. */
function ago(moment: Date): string {
  const minutes = Math.round((Date.now() - moment.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  const words = new Intl.RelativeTimeFormat("en-US", { numeric: "always" });
  if (minutes < 60) return words.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  return hours < 24 ? words.format(-hours, "hour") : words.format(-Math.round(hours / 24), "day");
}

interface ButtonProps {
  row: ConnectionState;
  busy: boolean;
  openGuide: (guide: Guide) => void;
  tryAgain: () => void;
}

/** The one thing to do next for a service that isn't connected, or who can do it. */
function ConnectButton({ row, busy, openGuide, tryAgain }: ButtonProps) {
  const { to } = CONNECTION_NAMES[row.key];
  const guide = GUIDES[row.key];
  const { link } = CONNECT[row.key];
  if (row.state === "connected" || row.state === "not_checked") return null;
  if (row.state === "broken" && canCheck(row.key)) {
    return (
      <button className="btn" disabled={busy} onClick={tryAgain}>
        {busy ? "Checking…" : "Try again"}
      </button>
    );
  }
  if (!can("connect")) return <span className="set-about">Ask the owner to connect {to}.</span>;
  const connect = guide ? () => openGuide(guide) : link && mayFollow(link) ? () => goTo(link) : null;
  if (!connect) return null;
  return (
    <button className="btn" onClick={connect}>
      {row.state === "broken" ? `Fix ${to}` : `Connect ${to}`}
    </button>
  );
}

interface CardProps {
  row: ConnectionState;
  button: React.ReactNode;
  reload: () => void;
  openGuide: (guide: Guide) => void;
}

function ConnectionCard({ row, button, reload, openGuide }: CardProps) {
  const { name, what } = CONNECTION_NAMES[row.key];
  const guide = GUIDES[row.key];
  const hasNoButton = row.state === "not_connected" && !guide && !CONNECT[row.key].link;
  return (
    <section className={`card connection-card connection-card-${row.state}`} aria-label={name}>
      <div className="connections-head">
        <h3>{name}</h3>
        <span className="connection-state">
          <span aria-hidden="true">{SIGNS[row.state]}</span> {STATE_WORDS[row.state]}
        </span>
      </div>
      <p className="set-about">{what}</p>
      {row.account ? <p>{row.account}</p> : null}
      {hasNoButton ? (
        <p className="set-about">Its steps aren&apos;t here yet. Until then, whoever runs this CARDLOT sets it up.</p>
      ) : null}
      {row.from_settings ? (
        <p className="set-about">Its key is in the settings of the computer CARDLOT runs on, and keeps working.</p>
      ) : null}
      {button}
      {row.unfinished && can("connect") ? <UnfinishedKey reload={reload} /> : null}
      {guide && row.state !== "not_connected" && can("connect") ? (
        <ChangeConnection row={row} guide={guide} reload={reload} openGuide={openGuide} />
      ) : null}
    </section>
  );
}

const STATE_WORDS = {
  connected: "Connected",
  not_connected: "Not connected",
  not_checked: "Checking…",
  broken: "Needs you",
};

/** Someone stopped after the key. Only YouTube has a guide so far, so this speaks of YouTube. */
function UnfinishedKey({ reload }: { reload: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <p className="set-about">Your key is saved, but the channel isn&apos;t yet.</p>
      <ErrorNote text={error} />
      <div className="guide-buttons">
        <button className="btn2" disabled={busy} onClick={() => void run(disconnectYouTube, reload)}>
          Remove the key
        </button>
      </div>
    </>
  );
}

/** Another key, or none. Only YouTube has a guide so far, so this speaks of YouTube. */
function ChangeConnection({ row, guide, reload, openGuide }: Omit<CardProps, "button"> & { guide: Guide }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  if (asking) {
    return (
      <div className="connection-ask" role="group" aria-label="Disconnect YouTube?">
        <b>Disconnect YouTube?</b>
        <p className="set-about">
          The views and subscribers go from Home and Performance, and CARDLOT removes the saved key. To end the key at
          Google too, delete it under{" "}
          <a href={GOOGLE_KEYS} target="_blank" rel="noreferrer">
            Credentials
          </a>
          .
        </p>
        <ErrorNote text={error} />
        <div className="guide-buttons">
          <button className="btn2" onClick={() => setAsking(false)}>
            Keep it
          </button>
          <button className="btn" disabled={busy} onClick={() => void run(disconnectYouTube, reload)}>
            Disconnect
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="guide-buttons">
      <button className="btn2" onClick={() => openGuide(guide)}>
        Change the key or channel
      </button>
      {row.from_settings ? null : (
        <button className="btn2" onClick={() => setAsking(true)}>
          Disconnect
        </button>
      )}
    </div>
  );
}
