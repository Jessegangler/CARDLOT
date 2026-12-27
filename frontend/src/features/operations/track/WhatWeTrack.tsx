// What we track (#202, parts 4 and 5): what feeds the boxes on Home and Sabo's, and what can be changed there.
// "This week": which areas of History and how many days back. "Who's keeping up": to-dos done early, on time, late or
// missed this month. Sabo's box: its own tab, linked. Goals: Settings › My business, linked. Achievements: steps one partner reaches in a day, week or month.

import { uses, usesFor } from "../../../lib/features";
import { useState } from "react";
import { ApiError } from "../../../lib/apiClient";
import { nameOf } from "../../../lib/team";
import { can } from "../../../lib/whoIsIn";
import { useLoad } from "../../bookkeeping/useLoad";
import { todayLocal } from "../../performance/dateRange";
import {
  addAchievement,
  loadAchievements,
  loadProgress,
  loadScoreboard,
  loadSteps,
  loadWeekReel,
  removeAchievement,
  saveWeekReel,
  type Achievement,
} from "./trackApi";

const PERIODS: Achievement["per"][] = ["day", "week", "month"];

function problemOf(problem: unknown): string {
  return problem instanceof ApiError ? problem.message : "Something went wrong. Try again.";
}

export function WhatWeTrack({ openSaboWatches, openGoals }: { openSaboWatches: () => void; openGoals: () => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <ThisWeek />
      {uses("todos") ? <KeepingUp /> : null}
      <section className="card" aria-label="Sabo's box">
        <h2 className="h2">Sabo's box</h2>
        <p className="lbl">What Sabo looks for, its numbers and its bell are on Sabo's own page.</p>
        <button className="btn2" onClick={openSaboWatches}>
          Open What Sabo watches
        </button>
      </section>
      {can("goals") ? (
        <section className="card" aria-label="Goals">
          <h2 className="h2">Goals</h2>
          <p className="lbl">The business's targets for each month, quarter and year are under Settings.</p>
          <button className="btn2" onClick={openGoals}>
            Set goals
          </button>
        </section>
      ) : null}
      <Achievements />
    </div>
  );
}

function ThisWeek() {
  const loaded = useLoad(loadWeekReel);
  const [areas, setAreas] = useState<string[] | null>(null);
  const [days, setDays] = useState("");
  const [said, setSaid] = useState("");
  if (!loaded.data) return <section className="card">{loaded.error || "Loading…"}</section>;
  const shownAreas = areas ?? loaded.data.areas;
  const shownDays = days || String(loaded.data.days);
  const toggle = (area: string) =>
    setAreas(shownAreas.includes(area) ? shownAreas.filter((each) => each !== area) : [...shownAreas, area]);
  const save = async () => {
    try {
      await saveWeekReel(shownAreas, Number(shownDays));
      setSaid("Saved. Home shows it from now on.");
      loaded.reload();
    } catch (problem) {
      setSaid(problemOf(problem));
    }
  };
  return (
    <section className="card" aria-label="This week">
      <h2 className="h2">"This week" on Home</h2>
      <p className="lbl">Steps people took, from History. Leave every area unticked to show all of them but System.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
        {loaded.data.choices.map((area) => (
          <label key={area}>
            <input type="checkbox" checked={shownAreas.includes(area)} onChange={() => toggle(area)} /> {area}
          </label>
        ))}
      </div>
      <label>
        <span className="lbl">Days back</span>{" "}
        <input
          className="in"
          inputMode="numeric"
          style={{ width: "70px" }}
          aria-label="Days back"
          value={shownDays}
          onChange={(e) => setDays(e.target.value)}
        />
      </label>{" "}
      <button className="btn" hidden={!can("team")} onClick={() => void save()}>
        Save
      </button>
      {said ? <div role="status">{said}</div> : null}
    </section>
  );
}

function KeepingUp() {
  const [month] = useState(() => todayLocal().slice(0, 7));
  const board = useLoad(() => loadScoreboard(month), month);
  return (
    <section className="card" aria-label="Who's keeping up">
      <h2 className="h2">Who's keeping up</h2>
      <p className="lbl">Each person's to-dos due this month: done early, on time, late, or not done and past due.</p>
      {board.error ? <div>{board.error}</div> : null}
      {board.data && board.data.length === 0 ? <div>No to-do is due this month yet.</div> : null}
      {board.data?.length ? (
        <table className="purchase-lines">
          <thead>
            <tr>
              <th>Who</th>
              <th>Early</th>
              <th>On time</th>
              <th>Late</th>
              <th>Missed</th>
            </tr>
          </thead>
          <tbody>
            {board.data.map((score) => (
              <tr key={score.owner}>
                <td>{nameOf(score.owner)}</td>
                <td>{score.early}</td>
                <td>{score.on_time}</td>
                <td>{score.late}</td>
                <td>{score.missed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}

function Achievements() {
  const list = useLoad(loadAchievements);
  const steps = useLoad(loadSteps);
  const progress = useLoad(loadProgress);
  const [name, setName] = useState("");
  const [step, setStep] = useState("");
  const [target, setTarget] = useState("");
  const [per, setPer] = useState<Achievement["per"]>("day");
  const [problem, setProblem] = useState("");
  const offered = Object.entries(steps.data ?? {}).filter(([key]) => usesFor(key));
  const chosenStep = step || offered[0]?.[0] || "";

  const add = async () => {
    setProblem("");
    try {
      await addAchievement({ name: name.trim(), step: chosenStep, target: Number(target), per });
      setName("");
      setTarget("");
      list.reload();
      progress.reload();
    } catch (failed) {
      setProblem(problemOf(failed));
    }
  };
  const remove = async (id: number) => {
    try {
      await removeAchievement(id);
      list.reload();
    } catch (failed) {
      setProblem(problemOf(failed));
    }
  };

  return (
    <section className="card" aria-label="Achievements">
      <h2 className="h2">Achievements</h2>
      <p className="lbl">
        A number of one step in a day, week or month. Each person's own steps count, once each; everyone hears it in the
        bell when someone gets there, once per period.
      </p>
      {list.data?.length === 0 ? <div>No achievements yet. Add the first below.</div> : null}
      {list.data?.map((each) => {
        const reached = (progress.data ?? []).filter((row) => row.achievement_id === each.id);
        return (
          <div key={each.id} style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <b>{each.name}</b>
            <span>
              {each.target} {each.step_words} a {each.per}
            </span>
            {reached.map((row) => (
              <span key={row.username} className="lbl">
                {row.username}: {row.done} of {row.target}
              </span>
            ))}
            <button
              className="btn2"
              hidden={!can("team")}
              aria-label={`Remove ${each.name}`}
              onClick={() => void remove(each.id)}
            >
              Remove
            </button>
          </div>
        );
      })}
      <div hidden={!can("team")} style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "10px" }}>
        <input
          className="in"
          aria-label="Achievement name"
          placeholder="Name, such as Reconciler"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="in"
          aria-label="How many"
          inputMode="numeric"
          placeholder="How many"
          style={{ width: "90px" }}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        <select className="in" aria-label="Step" value={chosenStep} onChange={(e) => setStep(e.target.value)}>
          {offered.map(([key, words]) => (
            <option key={key} value={key}>
              {words}
            </option>
          ))}
        </select>
        <select
          className="in"
          aria-label="Per"
          value={per}
          onChange={(e) => setPer(e.target.value as Achievement["per"])}
        >
          {PERIODS.map((each) => (
            <option key={each} value={each}>
              a {each}
            </option>
          ))}
        </select>
        <button className="btn" disabled={!name.trim() || !Number(target) || !chosenStep} onClick={() => void add()}>
          Add
        </button>
      </div>
      {problem ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
    </section>
  );
}
