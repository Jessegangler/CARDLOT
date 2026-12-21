// One control for the dates a screen covers: a button that shows the range, opening a panel with the presets, the
// quarters of any year, and exact dates. Choosing a preset or a quarter applies it straight away.

import { useEffect, useRef, useState } from "react";
import { BEGINNING, datesLabel, presets, quarters, type DateRange } from "./dateRange";
import "./dateRangePicker.css";

interface DateRangePickerProps {
  range: DateRange;
  today: string;
  change: (range: DateRange) => void;
}

export function DateRangePicker({ range, today, change }: DateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const choose = (chosen: DateRange) => {
    change(chosen);
    setOpen(false);
  };
  const dates = range.from === BEGINNING ? "Every sale on record" : datesLabel(range);
  return (
    <div className="date-range" ref={root}>
      <button className="date-range-button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
          <rect x="2" y="4" width="16" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M2 8.5h16M6.5 2v4M13.5 2v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <span className="date-range-text">
          <b>{range.label}</b>
          {dates === range.label ? null : <span>{dates}</span>}
        </span>
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open ? <Panel range={range} today={today} choose={choose} /> : null}
    </div>
  );
}

function Panel({ range, today, choose }: { range: DateRange; today: string; choose: (range: DateRange) => void }) {
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(Math.min(thisYear, Number(range.to.slice(0, 4))));
  const [from, setFrom] = useState(range.from === BEGINNING ? "" : range.from);
  const [to, setTo] = useState(range.to);
  const backwards = Boolean(from && to && from > to);
  const optionClass = (label: string) => (label === range.label ? "date-range-option on" : "date-range-option");
  return (
    <div className="date-range-panel" role="dialog" aria-label="Choose dates">
      <div className="date-range-presets">
        {presets(today).map((preset) => (
          <button
            key={preset.label}
            className={optionClass(preset.label)}
            aria-pressed={preset.label === range.label}
            onClick={() => choose(preset)}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <div className="date-range-side">
        <div className="date-range-year">
          <span className="lbl">Quarters</span>
          <button aria-label="Earlier year" onClick={() => setYear(year - 1)}>
            ‹
          </button>
          <b>{year}</b>
          <button aria-label="Later year" disabled={year >= thisYear} onClick={() => setYear(year + 1)}>
            ›
          </button>
        </div>
        <div className="date-range-quarters">
          {quarters(year, today).map(({ started, ...quarter }, index) => (
            <button
              key={quarter.label}
              className={optionClass(quarter.label)}
              aria-label={quarter.label}
              aria-pressed={quarter.label === range.label}
              disabled={!started}
              onClick={() => choose(quarter)}
            >
              <b>Q{index + 1}</b>
              <span>{["Jan – Mar", "Apr – Jun", "Jul – Sep", "Oct – Dec"][index]}</span>
            </button>
          ))}
        </div>
        <form
          className="date-range-exact"
          onSubmit={(event) => {
            event.preventDefault();
            if (from && to && !backwards) choose({ from, to, label: datesLabel({ from, to }) });
          }}
        >
          <span className="lbl">Exact dates</span>
          <div>
            <input
              className="in"
              type="date"
              aria-label="From"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <span>to</span>
            <input className="in" type="date" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          {backwards ? <div className="date-range-problem">The start date is after the end date.</div> : null}
          <button className="btn" type="submit" disabled={!from || !to || backwards}>
            Show these dates
          </button>
        </form>
      </div>
    </div>
  );
}
