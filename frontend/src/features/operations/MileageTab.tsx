// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Mileage log in the same columns as Jesse's tracker sheet.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function MileageTab({ v }: ViewProps) {
  return (
    <>
      <div style={{ fontSize: "13px", color: "var(--muted2)" }}>
        Same layout as the CARDLOT 2026 Travel Mileage Tracker sheet: one row per one-way leg, IRS rate by trip date,
        parking and tolls kept apart.
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "12px" }}>
        <div className="card" style={{ padding: "14px" }}>
          <div style={{ fontSize: "12px", color: "var(--muted)", fontWeight: "600" }}>Total business miles, 2026</div>
          <div style={{ font: "400 34px 'Bebas Neue', Impact, sans-serif", color: "var(--ink)" }}>{v.opsTotal}</div>
          <div style={{ fontSize: "12px", color: "var(--muted)" }}>
            {v.opsTripsN}
            {" legs"}
          </div>
        </div>
        <div className="card" style={{ padding: "14px" }}>
          <div style={{ fontSize: "12px", color: "var(--muted)", fontWeight: "600" }}>Mileage amount</div>
          <div style={{ font: "400 34px 'Bebas Neue', Impact, sans-serif", color: "var(--ink)" }}>{v.opsDed}</div>
          <div style={{ fontSize: "12px", color: "var(--muted)" }}>72.5¢ Jan–Jun, 76¢ Jul–Dec</div>
        </div>
        <div className="card" style={{ padding: "14px" }}>
          <div style={{ fontSize: "12px", color: "var(--muted)", fontWeight: "600" }}>Parking + tolls</div>
          <div style={{ font: "400 34px 'Bebas Neue', Impact, sans-serif", color: "var(--ink)" }}>{v.opsPT}</div>
          <div style={{ fontSize: "12px", color: "var(--muted)" }}>kept separate</div>
        </div>
        <div className="card" style={{ padding: "14px", display: "grid", gap: "6px", alignContent: "start" }}>
          <div style={{ fontSize: "12px", color: "var(--muted)", fontWeight: "600" }}>Est. travel total</div>
          <div style={{ font: "400 34px 'Bebas Neue', Impact, sans-serif", color: "var(--ink)" }}>{v.opsAll}</div>
          <button className="btn" onClick={v.opsExport}>
            Export year-end sheet
          </button>
        </div>
      </div>
      {/* BACKEND (Log a leg): POST /mileage-legs. Miles blank -> saved_routes lookup either direction. "Fill from today's show" = Sabo's draft from the calendar event. After saving, the return leg is pre-filled. */}
      <div className="card" style={{ display: "grid", gap: "12px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <b>Log a leg (one way)</b>
          <button className="btn2" onClick={v.opsSabo}>
            <span className="sbAv"></span>
            {" Fill from today's show"}
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "10px" }}>
          <label>
            <span className="lbl">Date</span>
            <input className="in" type="date" value={v.opsF.date ?? ""} onChange={v.opsSetDate} />
          </label>{" "}
          <label>
            <span className="lbl">Driver / member</span>
            <select className="in" value={v.opsF.who ?? ""} onChange={v.opsSetWho}>
              <option>Jesse</option>
              <option>Lucas</option>
              <option>Jaren</option>
            </select>
          </label>{" "}
          <label>
            <span className="lbl">Vehicle</span>
            <input className="in" value={v.opsF.car ?? ""} onChange={v.opsSetCar} placeholder="Whose car" />
          </label>{" "}
          <label>
            <span className="lbl">Trip category</span>
            <select className="in" value={v.opsF.cat ?? ""} onChange={v.opsSetCat}>
              {(v.opsCats ?? []).map((c: Item, cIndex: number) => (
                <Fragment key={cIndex}>
                  <option>{c.c}</option>
                </Fragment>
              ))}
            </select>
          </label>{" "}
          <label>
            <span className="lbl">Event / activity</span>
            <input className="in" value={v.opsF.ev ?? ""} onChange={v.opsSetEv} placeholder="Show or errand name" />
          </label>{" "}
          <label>
            <span className="lbl">Starting location</span>
            <input className="in" value={v.opsF.from ?? ""} onChange={v.opsSetFrom} />
          </label>{" "}
          <label>
            <span className="lbl">Destination</span>
            <input className="in" value={v.opsF.to ?? ""} onChange={v.opsSetTo} placeholder="Where" />
          </label>{" "}
          <label>
            <span className="lbl">Miles (blank = saved route)</span>
            <input className="in" value={v.opsF.miles ?? ""} onChange={v.opsSetMiles} placeholder="0" />
          </label>{" "}
          <label>
            <span className="lbl">Miles source</span>
            <select className="in" value={v.opsF.src ?? ""} onChange={v.opsSetSrc}>
              <option>Google Maps</option>
              <option>Odometer</option>
              <option>Route table</option>
              <option>Estimate</option>
              <option>Other</option>
            </select>
          </label>{" "}
          <label>
            <span className="lbl">Parking ($)</span>
            <input className="in" value={v.opsF.park ?? ""} onChange={v.opsSetPark} placeholder="0.00" />
          </label>{" "}
          <label>
            <span className="lbl">Tolls ($)</span>
            <input className="in" value={v.opsF.tolls ?? ""} onChange={v.opsSetTolls} placeholder="0.00" />
          </label>{" "}
          <label style={{ gridColumn: "span 2" }}>
            <span className="lbl">Business purpose / notes</span>
            <input
              className="in"
              value={v.opsF.purpose ?? ""}
              onChange={v.opsSetWhy}
              placeholder="Be specific: buy inventory at the show"
            />
          </label>
        </div>
        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: "13px", color: "var(--muted2)", flex: "1" }}>{v.opsCalc}</span>
          <button className="btn" onClick={v.opsLog}>
            Log leg
          </button>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "12px" }}>
        <div className="card" style={{ padding: "0", overflow: "hidden" }}>
          <div style={{ padding: "10px 14px" }} className="lbl">
            By member
          </div>
          <table>
            <thead>
              <tr>
                <th>Member</th>
                <th className="num">Miles</th>
                <th className="num">Mileage amount</th>
              </tr>
            </thead>
            <tbody>
              {(v.opsByWho ?? []).map((x: Item, xIndex: number) => (
                <Fragment key={xIndex}>
                  <tr>
                    <td>{x.w}</td>
                    <td className="num">{x.m}</td>
                    <td className="num">{x.d}</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card" style={{ padding: "0", overflow: "hidden" }}>
          <div style={{ padding: "10px 14px" }} className="lbl">
            By trip category
          </div>
          <table>
            <thead>
              <tr>
                <th>Category</th>
                <th className="num">Miles</th>
                <th className="num">Travel total</th>
              </tr>
            </thead>
            <tbody>
              {(v.opsByCat ?? []).map((x: Item, xIndex: number) => (
                <Fragment key={xIndex}>
                  <tr>
                    <td>{x.c}</td>
                    <td className="num">{x.m}</td>
                    <td className="num">{x.d}</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card" style={{ padding: "0", overflow: "auto" }}>
        <table style={{ fontSize: "13px" }}>
          <thead>
            <tr>
              <th>Date</th>
              <th>Member</th>
              <th>Vehicle</th>
              <th>Category</th>
              <th>Event</th>
              <th>Leg</th>
              <th>Route</th>
              <th className="num">Miles</th>
              <th>Source</th>
              <th className="num">Rate</th>
              <th className="num">Amount</th>
              <th className="num">Park + tolls</th>
              <th>Purpose</th>
            </tr>
          </thead>
          <tbody>
            {(v.opsTrips ?? []).map((t: Item, tIndex: number) => (
              <Fragment key={tIndex}>
                <tr>
                  <td style={{ whiteSpace: "nowrap" }}>{t.d}</td>
                  <td>{t.who}</td>
                  <td>{t.car}</td>
                  <td>{t.cat}</td>
                  <td>{t.ev}</td>
                  <td>{t.leg}</td>
                  <td>{t.route}</td>
                  <td className="num">
                    <b>{t.m}</b>
                  </td>
                  <td>{t.src}</td>
                  <td className="num">{t.rate}</td>
                  <td className="num">{t.amt}</td>
                  <td className="num">{t.pt}</td>
                  <td>{t.why}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
