import type { Attempt } from "../progress";
import type { Packet } from "./protocol";
import type { View } from "./types";

export interface ResponseData {
  view?: View;
  recovered?: Attempt[];
  tick?: Pick<View, "version" | "now" | "prompt" | "onlineHost" | "upcoming">;
  historyFrom?: number;
  token?: string;
  error?: string;
  left?: boolean;
}

// A committed question never changes within a match. Reconnecting clients
// request the whole view. During play send only the newly committed rows.
export function encodeUpdate(
  request: Packet,
  response: ResponseData,
): ResponseData {
  const { view } = response;
  if (!view || !("known" in request) || request.known?.match !== view.match)
    return response;
  const count = request.known.count;
  if (
    request.type === "sync" &&
    request.since === view.version &&
    count === view.history.length
  ) {
    const { version, now, prompt, onlineHost, upcoming } = view;
    return { tick: { version, now, prompt, onlineHost, upcoming } };
  }
  if (count > 0 && count <= view.history.length) {
    return {
      ...response,
      view: { ...view, history: view.history.slice(count) },
      historyFrom: count,
    };
  }
  return response;
}

export function decodeUpdate(response: ResponseData, base: View | null) {
  const { tick, view, historyFrom } = response;
  if (tick && base && base.version === tick.version)
    return { ...base, ...tick };
  if (
    view &&
    historyFrom &&
    base &&
    base.match === view.match &&
    base.history.length === historyFrom
  ) {
    return { ...view, history: [...base.history, ...view.history] };
  }
  return view;
}

// The long poll can spend several seconds on the server. Remove that
// interval before estimating network delay. Only clocks displayed by the
// client use this estimate. The server always uses its own deadlines.
export function clockSample(
  sent: number,
  serverReceived: number,
  serverSent: number,
  arrived: number,
) {
  const travel = arrived - sent - (serverSent - serverReceived);
  const lag =
    serverReceived > 0 && serverSent >= serverReceived && travel >= 0
      ? Math.min(250, travel / 2)
      : 0;
  return {
    offset: serverSent - arrived + lag,
    travel: travel >= 0 ? travel : Infinity,
  };
}

export type ClockSample = ReturnType<typeof clockSample>;

export function estimateClock() {
  let history: ClockSample[] = [];
  return (sample: ClockSample) => {
    // A laptop can wake with a different wall clock.
    if (
      history.length &&
      Math.abs((history[0]?.offset ?? 0) - sample.offset) > 2000
    )
      history = [];
    history = [sample, ...history.slice(0, 7)];
    return history.reduce((a, b) => (a.travel <= b.travel ? a : b)).offset;
  };
}
