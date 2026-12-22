/** The account's balance day by day. Pointing at a day shows its balance in the line of text above. */

import { useState } from "react";
import type { DailyBalance } from "../../api";
import { money, shortDate } from "../../format";
import { CHART_HEIGHT, CHART_WIDTH, chartPoints, pointAt, type ChartPoint } from "./balanceChartMath";

export function BalanceChart({ balances }: { balances: DailyBalance[] }) {
  const [hovered, setHovered] = useState<ChartPoint | null>(null);
  const { points, zeroY } = chartPoints(balances);
  const [first, last] = [points[0], points[points.length - 1]];
  const shown = hovered ?? last;

  return (
    <div>
      <div className="bkVizReadout">
        {shortDate(shown.day)}: {money(shown.balance_cents)}
      </div>
      <svg
        className="bnkChart"
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        role="img"
        aria-label={`Balance from ${money(first.balance_cents)} on ${shortDate(first.day)} to ${money(last.balance_cents)} on ${shortDate(last.day)}`}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setHovered(pointAt(points, (e.clientX - box.left) / box.width) ?? null);
        }}
        onPointerLeave={() => setHovered(null)}
      >
        <line className="bkAxis" x1={0} x2={CHART_WIDTH} y1={zeroY} y2={zeroY} />
        <polyline className="bnkLine" points={points.map((point) => `${point.x},${point.y}`).join(" ")} />
        {hovered ? <line className="bkAxis" x1={hovered.x} x2={hovered.x} y1={0} y2={CHART_HEIGHT} /> : null}
        <circle className="bnkDot" cx={shown.x} cy={shown.y} r={4} />
      </svg>
      <div className="bnkChartDates bkMuted">
        <span>{shortDate(first.day)}</span>
        <span>{shortDate(last.day)}</span>
      </div>
    </div>
  );
}
