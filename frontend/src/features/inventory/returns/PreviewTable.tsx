import { formatCents } from "../purchase/purchaseLogic";
import type { PreviewLine } from "./refundLogic";

export function PreviewTable({ lines }: { lines: PreviewLine[] }) {
  if (lines.length === 0) return null;
  return (
    <>
      <div className="lbl">What the app will post</div>
      <table className="purchase-lines">
        <tbody>
          {lines.map((line, index) => (
            <tr key={index}>
              <td>
                {line.creditCents > 0 ? "Credit" : "Debit"} {line.account}
              </td>
              <td className="amount">{formatCents(line.creditCents || line.debitCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
