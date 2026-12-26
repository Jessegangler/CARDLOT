// After someone signs in on eBay's page, eBay opens /ebay-connected in the same tab, with a code in the address (#444).
// It is "Your auth accepted URL" and "Your auth declined URL" at eBay (docs/ONLINE.md).

const PAGE = "/ebay-connected";
const NEWS = "cardlot-ebay";

/** Read once, and taken out of the address bar at once: the code connects an account, and works only once. */
function take(): string {
  const { href, pathname } = window.location;
  if (pathname !== PAGE) return "";
  window.history.replaceState(null, "", "/");
  return href;
}

export const cameBackFromEbay = take();

/** Tells the tab where they pressed Connect. */
export function sayConnected(): void {
  const channel = new BroadcastChannel(NEWS);
  channel.postMessage("connected");
  channel.close();
}

export function onConnected(call: () => void): () => void {
  const channel = new BroadcastChannel(NEWS);
  channel.onmessage = call;
  return () => channel.close();
}
