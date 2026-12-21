// The card table's search box. While someone types, the best matching card titles drop down under it; picking one
// searches for that title. Enter without picking searches for what was typed, as the Search button does.

import { SuggestBox } from "../suggest/SuggestBox";
import { titleSuggestion } from "../suggest/suggestions";
import { loadTitleSuggestions, type CardStatus } from "./cardsApi";

interface CardSearchBoxProps {
  typed: string;
  /** The table's status filter: only titles the table would show are suggested. */
  statuses: CardStatus[];
  onType: (text: string) => void;
  onSearch: (text: string) => void;
}

export function CardSearchBox({ typed, statuses, onType, onSearch }: CardSearchBoxProps) {
  return (
    <SuggestBox
      className="card-table-search"
      label="Search"
      placeholder="Title, player, set or serial #"
      value={typed}
      onType={onType}
      onPick={({ title }) => onSearch(title)}
      onEnter={() => onSearch(typed)}
      load={async (text) => (await loadTitleSuggestions(text, statuses)).map(titleSuggestion)}
      loadKey={JSON.stringify(statuses)}
      listLabel="Matching cards"
    />
  );
}
