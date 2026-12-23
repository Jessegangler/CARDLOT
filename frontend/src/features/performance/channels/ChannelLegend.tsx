// The channels' names beside their colours, with a figure for each where a graph has one to add. Clicking a name picks
// that channel, the same as clicking its row in the table.

import { channelColor } from "./channelLogic";

export interface ChannelPicks {
  /** Every channel in the table. */
  all: string[];
  /** The ones clicked. Empty means that the graphs show them all. */
  picked: string[];
  toggle: (channel: string) => void;
}

export function ChannelName({ channel }: { channel: string }) {
  return (
    <span className="channel-name">
      <i style={{ background: channelColor(channel) }} />
      {channel}
    </span>
  );
}

export function ChannelLegend({ picks, note }: { picks: ChannelPicks; note?: (channel: string) => string }) {
  const { all, picked, toggle } = picks;
  return (
    <div className="channel-legend">
      {all.map((channel) => (
        <button
          key={channel}
          className={picked.length && !picked.includes(channel) ? "dimmed" : undefined}
          aria-pressed={picked.includes(channel)}
          onClick={() => toggle(channel)}
        >
          <ChannelName channel={channel} />
          {note ? <span className="perf-note"> {note(channel)}</span> : null}
        </button>
      ))}
    </div>
  );
}
