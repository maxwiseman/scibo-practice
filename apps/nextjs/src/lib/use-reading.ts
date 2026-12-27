"use client";

import { useEffect, useRef, useState } from "react";

import { startAudio } from "./voice";

let speaker: AudioContext | undefined;
function output() {
  if (!speaker || speaker.state === "closed") speaker = new AudioContext();
  return speaker;
}

// Start the device on the gesture that enables audio, before the network
// request. A player can explicitly retry if the browser needs a fresh tap.
export function enableReading() {
  try {
    void startAudio(output()).catch(() => undefined);
  } catch {
    // useReading presents an actionable error when playback is requested.
  }
}

async function download(
  endpoint: "practice" | "rooms",
  key: string,
  signal?: AbortSignal,
) {
  const abort = new AbortController();
  const cancel = () => abort.abort();
  signal?.addEventListener("abort", cancel);
  const timer = setTimeout(cancel, 55000);
  try {
    const response = await fetch(`/api/${endpoint}/audio`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: key,
      signal: abort.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Recording unavailable");
    return await output().decodeAudioData(await response.arrayBuffer());
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

// Keep the current recording and the next one. Reviewing a buzz should
// reuse exactly what the player heard, even while prefetching the next turn.
const practice = new Map<string, Promise<AudioBuffer>>();
function practiceBuffer(key: string) {
  const cached = practice.get(key);
  if (cached) {
    practice.delete(key);
    practice.set(key, cached);
    return cached;
  }
  const buffer = download("practice", key);
  practice.set(key, buffer);
  if (practice.size > 2) practice.delete(practice.keys().next().value ?? "");
  void buffer.catch(() => {
    if (practice.get(key) === buffer) practice.delete(key);
  });
  return buffer;
}

export function prepareReading(id: string, speed: number) {
  void practiceBuffer(JSON.stringify({ id, speed }));
}

// Dictation and the optional speaker share the device. Starting either
// releases the other so the microphone never drafts the narration.
const focus = new EventTarget();
export function useVoiceFocus(active: boolean, release: () => void) {
  const cancel = useRef(release);
  useEffect(() => {
    cancel.current = release;
  }, [release]);
  useEffect(() => {
    if (!active) return;
    const stop = () => cancel.current();
    focus.dispatchEvent(new Event("start"));
    focus.addEventListener("start", stop);
    return () => focus.removeEventListener("start", stop);
  }, [active]);
}

interface Reading {
  endpoint?: "practice" | "rooms";
  request: object | null;
  // The room server identifies the original recording and schedules each
  // start. Keep one decoded buffer until this question leaves play.
  recordingKey?: string;
  onStart?: () => void;
  onEnd?: () => void;
  paused?: boolean;
  // Null waits for the shared start. Undefined starts as soon as decoded.
  startAt?: number | null;
  offset?: number;
  stopAtMs?: number;
}

export function useReading({
  endpoint = "practice",
  request,
  recordingKey,
  onStart,
  onEnd,
  paused,
  startAt,
  offset = 0,
  stopAtMs,
}: Reading) {
  const body = request ? JSON.stringify(request) : null;
  const [loaded, setLoaded] = useState<{
    key: string;
    audio: AudioBuffer;
    attempt: number;
  }>();
  const cached = useRef<AudioBuffer | null>(null);
  const [problem, setProblem] = useState<"blocked" | "unavailable" | null>(
    null,
  );
  const [retry, setRetry] = useState(0);
  const [playing, setPlaying] = useState(false);
  const position = useRef(0);
  const clock = useRef<{ context: AudioContext; started: number } | null>(null);
  const began = useRef(onStart);
  const complete = useRef(onEnd);
  const skew = useRef(offset);
  useEffect(() => {
    began.current = onStart;
    complete.current = onEnd;
    skew.current = offset;
  }, [onStart, onEnd, offset]);

  useEffect(() => {
    cached.current = null;
  }, [recordingKey, endpoint]);

  useEffect(() => {
    position.current = 0;
    setProblem(null);
    if (body && recordingKey && cached.current) {
      setLoaded({ key: body, audio: cached.current, attempt: retry });
      return;
    }
    setLoaded(undefined);
    if (!body) return;
    const abort = new AbortController();
    const pending =
      endpoint === "practice"
        ? practiceBuffer(body)
        : download(endpoint, body, abort.signal);
    void pending.then(
      (audio) => {
        if (abort.signal.aborted) return;
        if (recordingKey) cached.current = audio;
        setLoaded({ key: body, audio, attempt: retry });
      },
      () => {
        if (!abort.signal.aborted) setProblem("unavailable");
      },
    );
    return () => abort.abort();
  }, [body, endpoint, recordingKey, retry]);

  const buffer =
    loaded?.key === body && loaded.attempt === retry ? loaded.audio : null;
  useEffect(() => {
    if (!buffer || startAt === null || paused) return;
    let cancelled = false;
    let node: AudioBufferSourceNode | undefined;
    let started = 0;
    async function play(audio: AudioBuffer, at?: number) {
      try {
        const context = output();
        await startAudio(context);
        if (cancelled) return;
        if (context.state !== "running") throw new Error();
        const until =
          at === undefined ? 0 : (at - Date.now() - skew.current) / 1000;
        const seek = at === undefined ? position.current : Math.max(0, -until);
        const end =
          stopAtMs === undefined
            ? audio.duration
            : Math.min(audio.duration, stopAtMs / 1000);
        if (seek >= end) {
          complete.current?.();
          return;
        }
        node = context.createBufferSource();
        node.buffer = audio;
        node.connect(context.destination);
        node.onended = () => {
          if (cancelled) return;
          setPlaying(false);
          complete.current?.();
        };
        const when = context.currentTime + Math.max(0, until);
        started = when - seek;
        clock.current = { context, started };
        if (stopAtMs === undefined) node.start(when, seek);
        else node.start(when, seek, end - seek);
        if (at === undefined && seek === 0) began.current?.();
        setPlaying(true);
      } catch {
        if (!cancelled) setProblem("blocked");
      }
    }
    void play(buffer, startAt);
    return () => {
      cancelled = true;
      clock.current = null;
      if (node) {
        position.current = Math.max(0, node.context.currentTime - started);
        node.onended = null;
        node.stop();
        node.disconnect();
      }
      setPlaying(false);
    };
  }, [buffer, startAt, paused, stopAtMs]);

  return {
    playing,
    problem,
    offsetMs: () =>
      clock.current
        ? Math.max(
            0,
            Math.round(
              (clock.current.context.currentTime - clock.current.started) *
                1000,
            ),
          )
        : undefined,
    retry: () => {
      enableReading();
      setRetry((n) => n + 1);
    },
  };
}
