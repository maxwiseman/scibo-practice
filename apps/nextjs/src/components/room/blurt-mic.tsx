"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@scibo/ui/button";
import { Field, FieldGroup, FieldLabel } from "@scibo/ui/field";

import type { RoomProps } from "./roster";
import type { Sensitivity } from "~/lib/voice";
import { canFlag } from "~/lib/room/types";
import { decibels, soundGate, startAudio, voiceBand } from "~/lib/voice";
import { Dialog, SwitchGroup } from "../controls";

interface Meter {
  level: number;
  threshold: number;
  speaking: boolean;
  calibrating: boolean;
}

const width = (value: number) =>
  Math.max(0, Math.min(100, ((value + 75) * 100) / 75));

export function BlurtMic({ view, me, send }: RoomProps) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [active, setActive] = useState(false);
  const [sensitivity, setSensitivity] = useState<Sensitivity>("normal");
  const [meter, setMeter] = useState<Meter | null>(null);
  const release = useRef<(() => void) | null>(null);
  const armed = useRef(false);
  const reported = useRef("");
  const latest = useRef({ view, me, send, sensitivity });
  useEffect(() => {
    latest.current = { view, me, send, sensitivity };
  });

  function stop() {
    release.current?.();
    setActive(false);
    setPending(false);
    setMeter(null);
  }
  useEffect(() => {
    function background() {
      if (document.hidden) stop();
    }
    document.addEventListener("visibilitychange", background);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", background);
      window.removeEventListener("pagehide", stop);
      release.current?.();
    };
  }, []);

  async function testMic() {
    stop();
    setError("");
    if (
      !window.isSecureContext ||
      typeof navigator.mediaDevices === "undefined" ||
      typeof navigator.mediaDevices.getUserMedia !== "function" ||
      typeof window.AudioContext !== "function"
    ) {
      setError(
        "Mic checks require HTTPS or localhost and a compatible browser. You can still play without them.",
      );
      return;
    }
    setPending(true);
    let audio: AudioContext | undefined;
    let stream: MediaStream | undefined;
    let interval: number | undefined;
    const controller = new AbortController();
    const closed = () => controller.signal.aborted;
    release.current = () => {
      controller.abort();
      armed.current = false;
      window.clearInterval(interval);
      stream?.getTracks().forEach((track) => track.stop());
      if (audio && audio.state !== "closed")
        void audio.close().catch(() => undefined);
      release.current = null;
    };
    try {
      audio = new AudioContext();
      await startAudio(audio);
      if (closed()) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
        },
      });
      if (closed()) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      for (const track of stream.getAudioTracks())
        track.addEventListener("ended", () => {
          if (!closed()) {
            stop();
            toast("Microphone disconnected. Blurt checks are off.");
          }
        });
      // Only local signal levels are needed. No recording, playback, or
      // connection from this stream to any speech recognition service.
      const source = audio.createMediaStreamSource(stream);
      const high = audio.createBiquadFilter(),
        low = audio.createBiquadFilter();
      high.type = "highpass";
      high.frequency.value = 140;
      low.type = "lowpass";
      low.frequency.value = 3300;
      const analyser = audio.createAnalyser();
      analyser.fftSize =
        audio.sampleRate > 64000
          ? 4096
          : audio.sampleRate > 32000
            ? 2048
            : 1024;
      analyser.smoothingTimeConstant = 0;
      const spectrum = new Float32Array(analyser.frequencyBinCount);
      const hzPerBin = audio.sampleRate / analyser.fftSize;
      source.connect(high).connect(low).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const detect = soundGate();
      let painted = 0;
      setPending(false);
      interval = window.setInterval(() => {
        if (closed()) return;
        const now = performance.now();
        const {
          view: s,
          me: player,
          send: act,
          sensitivity: setting,
        } = latest.current;
        if (armed.current && !canFlag(s, player)) return;
        analyser.getFloatTimeDomainData(samples);
        const level = decibels(samples);
        const key = armed.current ? s.match + "-" + s.turn : "test";
        analyser.getFloatFrequencyData(spectrum);
        const reading = detect(
          level,
          now,
          setting,
          voiceBand(spectrum, hzPerBin),
          key,
        );
        if (!armed.current) {
          if (now - painted >= 75) {
            setMeter({ level, ...reading });
            painted = now;
          }
          return;
        }
        if (reading.onset && reported.current !== key) {
          reported.current = key;
          void act({ action: "activity" });
        }
      }, 25);
    } catch (e) {
      if (closed()) return;
      stop();
      setError(
        e instanceof DOMException && e.name === "NotAllowedError"
          ? "Microphone access was denied. You can allow it in your browser or play with the mic off."
          : "Couldn’t start audio. Check your microphone and audio output, or keep playing with the mic off.",
      );
    }
  }
  const monitoring = active && canFlag(view, me);
  const title = active ? "Turn off blurt checks" : "Set up blurt checks";
  return (
    <>
      <Button
        variant={active ? "outline" : "ghost"}
        size="sm"
        aria-label={title}
        title={title}
        aria-pressed={active}
        onClick={() => {
          if (active) {
            stop();
            toast("Microphone off");
          } else {
            setError("");
            setOpen(true);
          }
        }}
      >
        {active ? (
          <Mic
            data-icon="inline-start"
            className={monitoring ? "text-success" : undefined}
          />
        ) : (
          <MicOff data-icon="inline-start" />
        )}
        {active ? (monitoring ? "Listening" : "Mic on") : "Mic off"}
      </Button>
      {open && (
        <Dialog
          title="Blurt checks"
          close={() => {
            stop();
            setOpen(false);
          }}
        >
          <p className="text-sm">
            Your mic can flag sound before a buzz or before the moderator
            recognizes you. Only the moderator sees the alert and decides
            whether to call a blurt.
          </p>
          <p className="quiet">
            Sound levels stay on this device. Scibo never records or uploads mic
            audio. Use headphones and a separate mic for each player. Nearby
            voices and noise can still trigger a flag.
          </p>
          {error && (
            <p role="alert" className="negative text-sm">
              {error}
            </p>
          )}
          {meter && (
            <FieldGroup className="gap-3">
              <div
                className="bg-muted relative h-2 overflow-hidden rounded-full"
                role="meter"
                aria-label="Mic level"
                aria-valuenow={Math.round(width(meter.level))}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="bg-foreground h-full transition-[width] duration-75"
                  style={{ width: width(meter.level) + "%" }}
                />
                <div
                  className="bg-destructive absolute inset-y-0 w-0.5"
                  style={{ left: width(meter.threshold) + "%" }}
                />
              </div>
              <p className="quiet" role="status">
                {meter.calibrating
                  ? "Stay quiet for one second…"
                  : meter.speaking
                    ? "Sound detected. Wait for quiet to enable alerts."
                    : "Say a few words to test your mic."}{" "}
                No alerts during this test.
              </p>
              <Field>
                <FieldLabel>Sensitivity</FieldLabel>
                <SwitchGroup
                  label="Sensitivity"
                  value={sensitivity}
                  onChange={setSensitivity}
                  options={[
                    ["low", "Low"],
                    ["normal", "Normal"],
                    ["high", "High"],
                  ]}
                />
              </Field>
            </FieldGroup>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                stop();
                setOpen(false);
              }}
            >
              Keep mic off
            </Button>
            {meter ? (
              <Button
                disabled={meter.calibrating || meter.speaking}
                onClick={() => {
                  armed.current = true;
                  setActive(true);
                  setOpen(false);
                }}
              >
                Enable alerts
              </Button>
            ) : (
              <Button disabled={pending} onClick={testMic}>
                <Mic data-icon="inline-start" />
                {pending ? "Waiting for mic…" : "Test microphone"}
              </Button>
            )}
          </div>
          <p className="quiet">
            Tap the mic to turn it off. Leaving the tab or finishing the match
            also stops the mic.
          </p>
        </Dialog>
      )}
    </>
  );
}
