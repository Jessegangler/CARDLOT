import { paperAddress } from "./papersApi";
import "./papers.css";

/** Under reports and tax figures. */
export function NotAdvice() {
  return (
    <p className="not-advice">
      This is not tax or legal advice. Check it with your accountant.{" "}
      <a href={paperAddress("not-advice")} target="_blank" rel="noreferrer">
        What that means
      </a>
    </p>
  );
}
