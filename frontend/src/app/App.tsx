import { AppView } from "./AppView";
import { useAppLogic } from "./useAppLogic";

export function App() {
  const v = useAppLogic();
  return <AppView v={v} />;
}
