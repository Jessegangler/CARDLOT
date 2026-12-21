// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Sales list joined to cards and payouts.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function SalesTab({ v }: ViewProps) {
  return (
    <>
      <h1 className="h2">Sales (cards sold)</h1>
      <div className="card" style={{ padding: "0", overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>Sold date</th>
              <th>Serial #</th>
              <th>Card title</th>
              <th>Channel</th>
              <th>Sold price</th>
              <th>After fees</th>
              <th>Cost</th>
              <th>Profit</th>
              <th>Days to sell</th>
            </tr>
          </thead>
          <tbody>
            {(v.sales ?? []).map((s: Item, sIndex: number) => (
              <Fragment key={sIndex}>
                <tr>
                  <td>{s.d}</td>
                  <td style={{ fontFamily: "monospace" }}>{s.serial}</td>
                  <td>{s.title}</td>
                  <td>{s.ch}</td>
                  <td>{s.p}</td>
                  <td>{s.n}</td>
                  <td>{s.c}</td>
                  <td>
                    <b>{s.pr}</b>
                  </td>
                  <td>{s.days}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
