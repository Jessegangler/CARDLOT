// Settings › My business: the jobs Sabo suggests for every card show (#517). Only the approver changes them.

import { useState, type FormEvent } from "react";
import { homeTeam, nameOf } from "../../lib/team";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadShowJobs, saveShowJobs, type ShowJobInput } from "../sabo/showJobsApi";

const MOST_DAYS = 30;

export function ShowJobs({ isApprover, say }: { isApprover: boolean; say: (text: string) => void }) {
  const saved = useLoad(loadShowJobs);
  const saving = useAction();
  /** The list as it is being changed, or null while it is as saved. */
  const [changed, setChanged] = useState<ShowJobInput[] | null>(null);
  const jobs = changed ?? saved.data ?? [];
  const problem = saving.error || saved.error;

  const change = (index: number, part: Partial<ShowJobInput>) =>
    setChanged(jobs.map((job, at) => (at === index ? { ...job, ...part } : job)));
  const save = (event: FormEvent) => {
    event.preventDefault();
    void saving.run(async () => {
      await saveShowJobs(jobs);
      setChanged(null);
      say("Show jobs saved. To-dos already made stay as they are.");
    }, saved.reload);
  };

  return (
    <form className="card set-card" onSubmit={save}>
      <b>Card show jobs (Sabo suggests these to-dos for every show)</b>
      {jobs.map((job, index) => (
        <div key={job.id ?? `new ${index}`} className="set-row">
          <input
            className="in"
            aria-label={`Job ${index + 1}`}
            value={job.job}
            maxLength={120}
            required
            disabled={!isApprover}
            onChange={(e) => change(index, { job: e.target.value })}
          />
          <select
            className="in set-select"
            aria-label={`Who does job ${index + 1}`}
            value={job.owner}
            disabled={!isApprover}
            onChange={(e) => change(index, { owner: e.target.value })}
          >
            <option value="">Pick for each show</option>
            {[...new Set([...homeTeam().map((member) => member.id), job.owner])].filter(Boolean).map((id) => (
              <option key={id} value={id}>
                {nameOf(id)}
              </option>
            ))}
          </select>
          <select
            className="in set-select"
            aria-label={`When job ${index + 1} is due`}
            value={job.due_after}
            disabled={!isApprover}
            onChange={(e) => change(index, { due_after: Number(e.target.value) })}
          >
            {Array.from({ length: 2 * MOST_DAYS + 1 }, (_, at) => at - MOST_DAYS).map((days) => (
              <option key={days} value={days}>
                {dueWords(days)}
              </option>
            ))}
          </select>
          {isApprover ? (
            <button
              type="button"
              className="btn2"
              aria-label={`Remove job ${index + 1}`}
              onClick={() => setChanged(jobs.filter((_, at) => at !== index))}
            >
              Remove
            </button>
          ) : null}
        </div>
      ))}
      {isApprover && saved.data ? (
        <div style={{ display: "flex", gap: "8px" }}>
          <button
            type="button"
            className="btn2"
            onClick={() => setChanged([...jobs, { job: "", owner: "", due_after: 0 }])}
          >
            Add a job
          </button>
          <button className="btn" disabled={!changed || saving.busy}>
            Save show jobs
          </button>
        </div>
      ) : null}
      {problem ? (
        <div role="alert" className="set-error">
          {problem}
        </div>
      ) : null}
    </form>
  );
}

function dueWords(days: number): string {
  if (!days) return "On the day of the show";
  const count = Math.abs(days);
  return `${count} ${count === 1 ? "day" : "days"} ${days < 0 ? "before" : "after"}`;
}
