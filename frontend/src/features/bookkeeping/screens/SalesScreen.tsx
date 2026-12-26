/**
 * Sales › Sales overview: what sold where. Income per channel (eBay, Whatnot, direct, in person) for any dates, so
 * a year's eBay and Whatnot totals can be checked against the 1099-Ks the platforms send.
 */

import { useState } from "react";
import { businessYear, yearStart } from "../../../lib/businessYear";
import { booksApi } from "../api";
import { money, todayIso } from "../format";
import { payoutPlatforms, type ScreenProps } from "../navigation";
import { Card, LoadState } from "../ui";
import { useLoad } from "../useLoad";
import { SalesByChannel } from "./dashboard/DashboardWidgets";

export function SalesScreen({ go }: ScreenProps) {
  const today = todayIso();
  const [dateFrom, setDateFrom] = useState(() => yearStart(businessYear(today)));
  const [dateTo, setDateTo] = useState(today);
  const sales = useLoad(() => booksApi.sales(dateFrom, dateTo), `${dateFrom}|${dateTo}`);
  const total = Object.values(sales.data?.by_channel ?? {}).reduce((sum, cents) => sum + cents, 0);

  return (
    <Card title="Sales by channel" flow="B11">
      <div className="bkRow" style={{ margin: "8px 0" }}>
        <input
          className="in"
          type="date"
          aria-label="From"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          style={{ width: "auto" }}
        />
        <input
          className="in"
          type="date"
          aria-label="To"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          style={{ width: "auto" }}
        />
      </div>
      <LoadState {...sales}>
        {sales.data ? (
          <>
            <SalesByChannel sales={sales.data.by_channel} />
            <p>
              <b>Total {money(total)}</b>
            </p>
          </>
        ) : null}
      </LoadState>
      {payoutPlatforms().length ? (
        <p className="bkMuted">
          Each sale's money comes in through{" "}
          <button className="acctLink" onClick={() => go("payouts")}>
            Payouts
          </button>
          .
        </p>
      ) : null}
    </Card>
  );
}
