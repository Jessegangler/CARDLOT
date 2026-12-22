// A server message as the person reads it, with a button to the place that fixes it when there is one (#199).

import { CHART_NOT_SET_UP } from "./apiClient";
import { CHART_OF_ACCOUNTS, goTo } from "./goTo";

export function ErrorText({ text }: { text: string }) {
  return (
    <>
      {text}
      {text === CHART_NOT_SET_UP ? (
        <>
          {" "}
          <button className="btn2" onClick={() => goTo(CHART_OF_ACCOUNTS)}>
            Open Chart of accounts
          </button>
        </>
      ) : null}
    </>
  );
}
