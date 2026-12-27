"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { Attempt } from "../progress";
import type { Command, Packet } from "./protocol";
import type { View } from "./types";
import type { ClockSample, ResponseData } from "./updates";
import { uniqueId } from "../id";
import { clearedAt, recordAttempts, useProfile } from "../profile";
import { readingLength } from "../questions";
import { personalAttempts } from "./results";
import { clockSample, decodeUpdate, estimateClock } from "./updates";

interface Session {
  code: string;
  token: string;
}
const known = (view: View) => ({
  match: view.match,
  count: view.history.length,
});
export type Send = (command: Command) => Promise<boolean>;

const sessionKey = "scibo.room.v1";

function remember(session: Session | null) {
  try {
    if (session) {
      sessionStorage.setItem(sessionKey, JSON.stringify(session));
      localStorage.setItem(sessionKey, JSON.stringify(session));
    } else sessionStorage.removeItem(sessionKey);
  } catch {
    /* Storage may be disabled in a private window. */
  }
}

function saved(storage: Storage): Session | null {
  try {
    const data = JSON.parse(
      storage.getItem(sessionKey) ?? "null",
    ) as Session | null;
    return data?.code && data.token ? data : null;
  } catch {
    return null;
  }
}

class Failure extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function isAborted(signal: AbortSignal) {
  return signal.aborted;
}

async function post(
  packet: Packet,
  signal?: AbortSignal,
): Promise<ResponseData & { sample?: ClockSample }> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, 15000);
  try {
    const sent = Date.now();
    const response = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(packet),
      signal: controller.signal,
      cache: "no-store",
    });
    const arrived = Date.now();
    const data = (await response.json()) as ResponseData;
    if (!response.ok)
      throw new Failure(data.error ?? "Room unavailable.", response.status);
    const stamp = data.view?.now ?? data.tick?.now;
    return {
      ...data,
      sample:
        stamp === undefined
          ? undefined
          : clockSample(
              sent,
              Number(response.headers.get("X-Scibo-Received")),
              stamp,
              arrived,
            ),
    };
  } catch (e) {
    if (e instanceof Failure) throw e;
    throw new Failure("Connection lost. Check your network and try again.", 0);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

function useMatchProgress(
  view: View | null,
  recovered: Attempt[],
  offset: number,
) {
  const { profile } = useProfile();
  const batch = useRef("");
  useEffect(() => {
    if (!view || !profile || (!view.history.length && !recovered.length))
      return;
    const key = `${view.match}-${view.me}-${view.history.length}-${recovered.at(-1)?.id ?? ""}`;
    if (batch.current === key) return;
    batch.current = key;
    const live = personalAttempts(
      view.match,
      view.rules.competition ?? "teams",
      view.history,
      view.me,
    );
    const seen = new Set(profile.attempts.map((a) => a.id));
    // The server dates match rulings using its own clock.
    const cutoff = clearedAt() + offset;
    recordAttempts(
      [...recovered, ...live].filter((a) => a.at > cutoff && !seen.has(a.id)),
    );
  }, [view, recovered, profile, offset]);
}

export function useRoom() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [last, setLast] = useState<Session | null>(null);
  const [invite, setInvite] = useState("");
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [disconnected, setDisconnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, refresh] = useState(0);
  const [clock] = useState(estimateClock);
  const [offset, setOffset] = useState(0);
  const latest = useRef<View | null>(null);
  const acting = useRef(false);
  const pendingSeat = useRef<{ key: string; token: string } | null>(null);
  const polling = useRef<AbortController | null>(null);
  const [recovered, setRecovered] = useState<Attempt[]>([]);
  useMatchProgress(view, recovered, offset);

  useEffect(() => {
    const code =
      new URLSearchParams(location.search).get("room")?.toUpperCase() ?? "";
    setInvite(code);
    try {
      const savedTab = saved(sessionStorage);
      const previous = saved(localStorage);
      if (savedTab && (!code || savedTab.code === code)) setSession(savedTab);
      if (previous && (!code || previous.code === code)) setLast(previous);
    } catch {
      /* Storage is optional. */
    }
    setReady(true);
  }, []);

  const accept = useCallback(
    (next: View, sample?: ClockSample) => {
      const current = latest.current;
      if (
        current &&
        current.code === next.code &&
        (current.version > next.version ||
          (current.version === next.version && current.now > next.now))
      )
        return;
      latest.current = next;
      setOffset(sample ? clock(sample) : next.now - Date.now());
      setView(next);
      setDisconnected(false);
      setError("");
    },
    [clock],
  );

  function connect(credentials: Session) {
    setSession(credentials);
    remember(credentials);
    setLast(credentials);
    setInvite(credentials.code);
    setError("");
    window.history.replaceState(
      null,
      "",
      `/multiplayer?room=${credentials.code}`,
    );
  }

  const reset = useCallback((code: string, clear: boolean) => {
    setSession(null);
    setView(null);
    setRecovered([]);
    setDisconnected(false);
    latest.current = null;
    remember(null);
    if (clear) {
      setLast(null);
      try {
        if (saved(localStorage)?.code === code)
          localStorage.removeItem(sessionKey);
      } catch {
        /* optional */
      }
    }
    setInvite("");
    window.history.replaceState(null, "", "/multiplayer");
  }, []);

  useEffect(() => {
    if (!session) return;
    const credentials = session;
    const controller = new AbortController();
    polling.current = controller;
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    async function poll(first = false) {
      if (isAborted(signal)) return;
      const previous = latest.current;
      let delay = 0;
      try {
        const result = await post(
          {
            type: "sync",
            ...credentials,
            since: first ? -1 : (previous?.version ?? -1),
            known: !first && previous ? known(previous) : undefined,
            shown: previous?.prompt ? readingLength(previous.prompt) : 0,
          },
          signal,
        );
        if (isAborted(signal)) return;
        if (result.recovered?.length) setRecovered(result.recovered);
        const next = decodeUpdate(result, previous);
        if (next) accept(next, result.sample);
        attempts = 0;
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof Failure && [401, 404, 400].includes(e.status)) {
          reset(credentials.code, true);
          setError(e.message);
          return;
        }
        setDisconnected(true);
        delay = Math.min(5000, 400 * 2 ** attempts++);
      }
      timer = setTimeout(() => void poll(), delay);
    }
    const retry = () => refresh((v) => v + 1);
    function offline() {
      // Stop microphone checks and moderator playback right away. A
      // successful sync can still restore play on a local-only network.
      setDisconnected(true);
      retry();
    }
    const onVisibility = () => {
      if (!document.hidden) retry();
    };
    window.addEventListener("online", retry);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", onVisibility);
    void poll(true);
    return () => {
      clearTimeout(timer);
      controller.abort();
      window.removeEventListener("online", retry);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [session, accept, reset, reload]);

  async function enter(packet: Extract<Packet, { type: "join" | "create" }>) {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    setError("");
    try {
      if (packet.type === "join") {
        // Keep this credential off the invitation URL. A dropped response
        // can be retried even after the server has reserved the name.
        const key = JSON.stringify([packet.code, packet.name, packet.watch]);
        if (pendingSeat.current?.key !== key) {
          const bytes = crypto.getRandomValues(new Uint8Array(32));
          pendingSeat.current = {
            key,
            token: Array.from(bytes, (n) =>
              n.toString(16).padStart(2, "0"),
            ).join(""),
          };
        }
        packet = { ...packet, joinToken: pendingSeat.current.token };
      }
      const result = await post(packet).catch((e: unknown) => {
        if (packet.type === "join" && e instanceof Failure && !e.status)
          return post(packet);
        throw e;
      });
      if (result.view && result.token) {
        pendingSeat.current = null;
        connect({ code: result.view.code, token: result.token });
        accept(result.view, result.sample);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to enter the room.");
    } finally {
      setBusy(false);
      acting.current = false;
    }
  }

  const send: Send = async (command) => {
    if (!view || !session) return false;
    // An advisory mic event never holds the buzzer or blocks player input.
    if (command.action === "activity") {
      try {
        await post({
          type: "act",
          ...session,
          command,
          requestId: uniqueId(),
          turn: view.turn,
          known: known(view),
        });
        return true;
      } catch {
        return false;
      }
    }
    if (acting.current) return false;
    acting.current = true;
    setBusy(true);
    try {
      if (command.action === "leave") polling.current?.abort();
      const packet: Packet = {
        type: "act",
        ...session,
        command,
        turn: view.turn,
        known: known(view),
        requestId: uniqueId(),
      };
      const result = await post(packet).catch((e: unknown) => {
        // Retry a lost response using the exact same id and turn.
        if (
          e instanceof Failure &&
          !e.status &&
          command.action !== "leave" &&
          latest.current?.me === view.me
        )
          return post(packet);
        throw e;
      });
      // The player can leave the reconnect screen during a pending action.
      if (latest.current?.me !== view.me) return false;
      const next = decodeUpdate(result, view);
      if (result.left) reset(session.code, true);
      else if (next) accept(next, result.sample);
      return true;
    } catch (e) {
      if (latest.current?.me !== view.me) return false;
      if (
        command.action === "leave" &&
        e instanceof Failure &&
        [401, 404].includes(e.status)
      )
        reset(session.code, true);
      else if (
        command.action !== "buzz" ||
        !(e instanceof Failure) ||
        e.status !== 409
      ) {
        toast.error(
          e instanceof Error ? e.message : "Unable to update the room.",
        );
      }
      refresh((v) => v + 1);
      return false;
    } finally {
      setBusy(false);
      acting.current = false;
    }
  };

  return {
    ready,
    session,
    invite,
    view,
    offset,
    error,
    busy,
    disconnected,
    enter,
    send,
    lastCode: last?.code,
    rejoin: () => {
      if (last) connect(last);
    },
    exit: () => {
      if (session) reset(session.code, false);
    },
    retry: () => refresh((v) => v + 1),
  };
}
