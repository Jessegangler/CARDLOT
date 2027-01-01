// PayPal, Venmo and Whatnot's payouts on the Connections page (#440). They come in as files, so there is nothing to
// connect: each card says how far its files reach, where to get the next one and where to drop it.

import { useEffect, useRef, useState } from "react";
import { getJson } from "../../lib/apiClient";
import { FILE_NAMES, type FileService } from "../../lib/connections";
import { usesChannel } from "../../lib/features";
import { BANK_ACCOUNTS, goTo, RECONCILE } from "../../lib/goTo";
import { can } from "../../lib/whoIsIn";
import { booksApi, type Account } from "../bookkeeping/api";
import { shortDate } from "../bookkeeping/format";
import { isMoneyAccount } from "../bookkeeping/screens/moneyAccounts";
import { STATEMENT_FILES, useStatementImport } from "../bookkeeping/screens/statement/useStatementImport";
import { ErrorNote, LoadState } from "../bookkeeping/ui";
import { useLoad } from "../bookkeeping/useLoad";

interface FileState {
  key: FileService;
  /** The newest day a file brought in. */
  newest: string | null;
}

const WHERE: Record<FileService, { open: { label: string; url: string }; steps: string[] }> = {
  paypal: {
    open: { label: "Open PayPal's reports", url: "https://www.paypal.com/reports/dlog" },
    steps: [
      "Sign in to your business account, and open “Activity”, then “Download”.",
      "Choose “All transactions”, your dates, and the format “CSV”.",
      "Press “Create report”, and download it when it's ready.",
    ],
  },
  venmo: {
    open: { label: "Open Venmo", url: "https://venmo.com" },
    steps: [
      "Sign in, and switch to your business profile. A personal profile's file can't be used.",
      "Open “Statements”, and pick a month.",
      "Press “Download CSV”. There is one file for each month.",
    ],
  },
  whatnot: {
    open: { label: "Open Whatnot", url: "https://www.whatnot.com" },
    steps: [
      "Sign in on a computer, open “Seller Hub”, then “Ledger”, and download it.",
      "Then open “Financials”, “Statements”, and download the “Weekly Orders Report” of each of the same weeks.",
      "Keep them together: CARDLOT needs both at once.",
    ],
  },
};

interface Props {
  /** The card a button elsewhere asked for: it's open. */
  asked: FileService | null;
  goBack?: () => void;
}

export function FileCards({ asked, goBack }: Props) {
  const files = useLoad(() => getJson<FileState[]>("/api/connections/files"));
  const rows = (files.data ?? []).filter((row) => row.newest || usesChannel(row.key));
  if (files.error) return <ErrorNote text={files.error} />;
  if (rows.length === 0) return null;
  return (
    <>
      <div>
        <h2 className="h2">Comes in as a file</h2>
        <p className="set-about">There is nothing to connect here. You download a file there, and drop it in here.</p>
      </div>
      <div className="connections-cards connections-files">
        {rows.map((row) => (
          <FileCard
            key={row.key}
            row={row}
            isAsked={row.key === asked}
            goBack={row.key === asked ? goBack : undefined}
            reload={files.reload}
          />
        ))}
      </div>
    </>
  );
}

interface CardProps {
  row: FileState;
  isAsked: boolean;
  goBack?: () => void;
  reload: () => void;
}

function FileCard({ row, isAsked, goBack, reload }: CardProps) {
  const { name, file, what } = FILE_NAMES[row.key];
  const [open, setOpen] = useState(isAsked);
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (isAsked) card.current?.scrollIntoView?.({ block: "center" });
  }, [isAsked]);
  const { open: page, steps } = WHERE[row.key];
  return (
    <section className="card connection-card" aria-label={name} ref={card}>
      <div className="connections-head">
        <h3>{name}</h3>
        <span className="connection-state">{row.newest ? `In until ${shortDate(row.newest)}` : `No ${file} yet`}</span>
      </div>
      <p className="set-about">{what}</p>
      {!can("keep_books") ? <p className="set-about">Ask the owner to bring one in.</p> : null}
      {can("keep_books") && !open ? (
        <button className={row.newest ? "btn2" : "btn"} onClick={() => setOpen(true)}>
          Bring in a file
        </button>
      ) : null}
      {can("keep_books") && open ? (
        <>
          <b>1. Get the file</b>
          <ul className="guide-list">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
          <a className="btn2 guide-open" href={page.url} target="_blank" rel="noreferrer">
            {page.label} ↗
          </a>
          <b>2. Drop it here</b>
          {row.key === "whatnot" ? <DropOnDeposit /> : <DropStatement name={name} reload={reload} />}
          {goBack ? (
            <button className="btn2" onClick={goBack}>
              ‹ Back to where I was
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/** A payout file belongs to the money it paid out, which waits in Reconcile. */
function DropOnDeposit() {
  return (
    <>
      <p className="set-about">
        In Reconcile, find the deposit from Whatnot, and drop the files on it. CARDLOT then checks that they add up.
      </p>
      <button className="btn" onClick={() => goTo(RECONCILE)}>
        Open Reconcile
      </button>
    </>
  );
}

function DropStatement({ name, reload }: { name: string; reload: () => void }) {
  const accounts = useLoad(() => booksApi.accounts());
  const account = accounts.data?.find((each) => each.name === name && isMoneyAccount(each));
  return (
    <LoadState loading={accounts.loading} error={accounts.error} empty={!accounts.data}>
      {account ? (
        <DropBox account={account} reload={reload} />
      ) : (
        <>
          <p className="set-about">
            Your books have no account called {name} yet. Add it under Bank accounts first, with that name.
          </p>
          <button className="btn" onClick={() => goTo(BANK_ACCOUNTS)}>
            Open Bank accounts
          </button>
        </>
      )}
    </LoadState>
  );
}

function DropBox({ account, reload }: { account: Account; reload: () => void }) {
  const statement = useStatementImport(reload);
  const take = (files: FileList | null) => statement.start(Array.from(files ?? []), account);
  return (
    <>
      <label
        className="file-drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (!statement.busy) take(event.dataTransfer.files);
        }}
      >
        {statement.busy ? "Reading…" : "Drop the file here, or press to choose it"}
        <input
          type="file"
          multiple
          accept={STATEMENT_FILES}
          disabled={statement.busy}
          onChange={(event) => {
            take(event.target.files);
            event.target.value = "";
          }}
        />
      </label>
      <ErrorNote text={statement.error} />
      <div role="status">
        {statement.done.map((file) => (
          <p key={file.fileName}>✓ {file.text}</p>
        ))}
        {statement.done.length ? (
          <button className="btn" onClick={() => goTo(RECONCILE)}>
            See them in Reconcile
          </button>
        ) : null}
      </div>
      {statement.dialog}
    </>
  );
}
