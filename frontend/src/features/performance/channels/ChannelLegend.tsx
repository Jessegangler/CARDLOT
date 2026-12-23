// The channels' names beside their colours, with a figure for each where a graph has one to add.

import { channelColor } from "./channelLogic";

export function ChannelName({ channel }: { channel: string }) {
  return (
    <span className="channel-name">
      <i style={{ background: channelColor(channel) }} />
      {channel}
    </span>
  );
}

export function ChannelLegend({ channels, note }: { channels: string[]; note?: (channel: string) => string }) {
  return (
    <div className="channel-legend">
      {channels.map((channel) => (
        <span key={channel}>
          <ChannelName channel={channel} />
          {note ? <span className="perf-note"> {note(channel)}</span> : null}
        </span>
      ))}
    </div>
  );
}
