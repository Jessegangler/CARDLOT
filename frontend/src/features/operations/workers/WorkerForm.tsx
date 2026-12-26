// Add a worker, or change one (#434).

import { useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { getJson } from "../../../lib/apiClient";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { formatCents, parseDollarsToCents } from "../../inventory/purchase/purchaseLogic";
import type { Login } from "../../settings/usersApi";
import { saveWorker, type Worker, type WorkerDetails, type WorkerKind } from "./workersApi";

const loadLogins = () => (can("see_team") ? getJson<Login[]>("/api/users") : Promise.resolve([]));

interface WorkerFormProps {
  worker?: Worker;
  year: number;
  onSaved: () => void;
  onClose: () => void;
}

export function WorkerForm({ worker, year, onSaved, onClose }: WorkerFormProps) {
  const logins = useLoad(loadLogins);
  const save = useAction();
  const [name, setName] = useState(worker?.name ?? "");
  const [kind, setKind] = useState<WorkerKind>(worker?.kind ?? "contractor");
  const [startedOn, setStartedOn] = useState(worker?.started_on ?? "");
  const [endedOn, setEndedOn] = useState(worker?.ended_on ?? "");
  const [login, setLogin] = useState(worker?.user_id ?? null);
  const [w9On, setW9On] = useState(worker?.w9_on ?? "");
  const [earlierYear, setEarlierYear] = useState(String(worker?.earlier_year ?? year));
  const [earlier, setEarlier] = useState(worker?.earlier_cents ? formatCents(worker.earlier_cents) : "");
  const [commission, setCommission] = useState(worker ? String(worker.commission_basis_points / 100) : "0");
  const percent = /^\d{1,3}(\.\d{1,2})?$/.test(commission.trim()) ? Number(commission) : null;
  const isValid = percent !== null && percent <= 100;
  const earlierCents = earlier.trim() ? parseDollarsToCents(earlier) : 0;

  const details: WorkerDetails = {
    name: name.trim(),
    kind,
    started_on: startedOn || null,
    ended_on: endedOn || null,
    user_id: login,
    w9_on: w9On || null,
    earlier_year: earlierCents ? Number(earlierYear) || null : null,
    earlier_cents: earlierCents ?? 0,
    commission_basis_points: login === null ? 0 : Math.round((percent ?? 0) * 100),
  };
  return (
    <form
      className="card"
      onSubmit={(event) => {
        event.preventDefault();
        void save.run(() => saveWorker(details, worker?.id), onSaved);
      }}
    >
      <b>{worker ? worker.name : "New worker"}</b>
      <div className="purchase-grid">
        <label>
          <span className="lbl">Name *</span>
          <input className="in" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          <span className="lbl">They are *</span>
          <select className="in" value={kind} onChange={(event) => setKind(event.target.value as WorkerKind)}>
            <option value="contractor">A contractor, who sends a bill</option>
            <option value="employee">An employee, on payroll</option>
          </select>
        </label>
        <label>
          <span className="lbl">First day</span>
          <input className="in" type="date" value={startedOn} onChange={(event) => setStartedOn(event.target.value)} />
        </label>
        <label>
          <span className="lbl">Last day, once they leave</span>
          <input className="in" type="date" value={endedOn} onChange={(event) => setEndedOn(event.target.value)} />
        </label>
        {logins.data?.length ? (
          <label>
            <span className="lbl">Their login here</span>
            <select
              className="in"
              value={login ?? ""}
              onChange={(event) => setLogin(event.target.value ? Number(event.target.value) : null)}
            >
              <option value="">None</option>
              {logins.data.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.display_name || each.username}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {login === null ? null : (
          <label>
            <span className="lbl">Commission, % of what they sell</span>
            <input
              className="in"
              value={commission}
              onChange={(event) => setCommission(event.target.value)}
              inputMode="decimal"
            />
          </label>
        )}
        {kind === "contractor" ? (
          <>
            <label>
              <span className="lbl">W-9 on file since</span>
              <input className="in" type="date" value={w9On} onChange={(event) => setW9On(event.target.value)} />
            </label>
            <label>
              <span className="lbl">Paid before you logged it here</span>
              <input
                className="in"
                value={earlier}
                onChange={(event) => setEarlier(event.target.value)}
                placeholder="$0.00"
                inputMode="decimal"
              />
            </label>
            <label>
              <span className="lbl">In the year</span>
              <input
                className="in"
                value={earlierYear}
                onChange={(event) => setEarlierYear(event.target.value)}
                inputMode="numeric"
                maxLength={4}
              />
            </label>
          </>
        ) : null}
      </div>
      {kind === "contractor" ? (
        <div className="workers-note">
          Keep the W-9 itself somewhere safe. CARDLOT never keeps a Social Security or tax ID number. What they were
          paid before counts for the year&apos;s total only, and books nothing.
        </div>
      ) : null}
      {save.error || earlierCents === null || !isValid ? (
        <div role="alert" className="purchase-error">
          {save.error || (isValid ? "Type an amount like 15 or 15.50." : "Type a commission between 0 and 100.")}
        </div>
      ) : null}
      <div className="purchase-actions">
        <button type="button" className="btn2" onClick={onClose}>
          Cancel
        </button>
        <button className="btn" disabled={save.busy || !name.trim() || earlierCents === null || !isValid}>
          {save.busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
