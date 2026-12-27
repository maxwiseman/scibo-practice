"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { View } from "~/lib/room/types";
import { startAudio } from "~/lib/voice";

// A single short tone is easier to distinguish from speech on a nearby mic.
// No media file, network request or microphone access is needed.
async function beep(audio: AudioContext) {
  await startAudio(audio);
  if (audio.state !== "running" || document.hidden) return;
  const tone = audio.createOscillator();
  const gain = audio.createGain();
  const at = audio.currentTime;
  tone.frequency.value = 740;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(0.11, at + 0.004);
  gain.gain.setValueAtTime(0.11, at + 0.055);
  gain.gain.linearRampToValueAtTime(0, at + 0.075);
  tone.connect(gain).connect(audio.destination);
  tone.start(at);
  tone.stop(at + 0.08);
}

export function useBuzzerSound(view: View, now: number) {
  const [audio, setAudio] = useState<AudioContext>();
  const heard = useRef("");
  const key = view.buzz ? `${view.match}/${view.index}/${view.buzz.id}` : "";
  const recent = view.buzz && !view.paused && now - view.buzz.at < 1500;

  function failed(source?: AudioContext) {
    if (source?.state === "closed") return;
    setAudio(undefined);
    toast.error("Sound unavailable. Watch the screen for buzzes.");
  }

  useEffect(
    () => () => {
      if (audio && audio.state !== "closed")
        void audio.close().catch(() => undefined);
    },
    [audio],
  );

  useEffect(() => {
    // Pauses, reconnects and moderator recognition can all change the
    // turn or the clock while the same player still has the floor.
    if (heard.current === key) return;
    heard.current = key;
    if (audio && recent) void beep(audio).catch(() => failed(audio));
  }, [key, recent, audio]);

  function toggle(enabled: boolean) {
    if (!enabled) return setAudio(undefined);
    try {
      // Only create the output and play a preview on explicit user input.
      const output = new AudioContext();
      setAudio(output);
      void beep(output).catch(() => failed(output));
    } catch {
      failed();
    }
  }

  return { enabled: !!audio, toggle };
}
