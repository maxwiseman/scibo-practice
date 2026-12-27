"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@scibo/ui/button";
import { InputGroupButton } from "@scibo/ui/input-group";

import type { PromptData } from "~/lib/questions";
import { useVoiceFocus } from "~/lib/use-reading";
import { fromRecognition } from "~/lib/voice";
import { Dialog } from "./controls";

interface Recognition {
  lang: string;
  processLocally?: boolean;
  maxAlternatives?: number;
  phrases?: unknown[];
  onerror: (event: { error: string }) => void;
  onend: () => void;
  onresult: (event: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  start: () => void;
  abort: () => void;
}
const localEnglish = { langs: ["en-US"], processLocally: true };
interface SpeechEngine {
  new (): Recognition;
  available?: (options: typeof localEnglish) => Promise<string>;
  install?: (options: typeof localEnglish) => Promise<boolean>;
}
function speechEngine() {
  const browser = window as Window & {
    SpeechRecognition?: SpeechEngine;
    webkitSpeechRecognition?: SpeechEngine;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

type Policy = "device" | "browser";
type Support =
  | Policy
  | "unavailable"
  | "checking"
  | "setup"
  | "installing"
  | "failed";
let consent: Policy | undefined;

// Give the local recognizer equal context for all four letters. No
// question content or answer key enters the recognizer.
function hintLetters(recognition: Recognition) {
  const { SpeechRecognitionPhrase: Phrase } = window as Window & {
    SpeechRecognitionPhrase?: new (phrase: string, boost: number) => unknown;
  };
  if (!Phrase || !("phrases" in recognition)) return;
  try {
    recognition.phrases = ["W", "X", "Y", "Z"].map(
      (letter) => new Phrase(letter, 3),
    );
  } catch {
    // Older implementations can transcribe without phrase hints.
  }
}

export function Dictate({
  question,
  onText,
  disabled,
  interrupted,
}: {
  question: PromptData;
  onText: (v: string) => void;
  disabled?: boolean;
  interrupted?: boolean;
}) {
  const engine = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [policy, setPolicy] = useState<Support>("checking");
  const version = useRef(0);

  useEffect(() => {
    if (!dialog) return;
    const id = ++version.current;
    setPolicy("checking");
    async function check() {
      const Engine = speechEngine();
      if (!Engine || !window.isSecureContext) {
        setPolicy("unavailable");
        return;
      }
      const status = await Engine.available?.(localEnglish).catch(
        () => "unavailable",
      );
      if (version.current !== id) return;
      if (status === "available") setPolicy("device");
      else if (
        Engine.install &&
        (status === "downloadable" || status === "downloading")
      )
        setPolicy("setup");
      else setPolicy("browser");
    }
    void check();
    return () => {
      version.current = id + 1;
    };
  }, [dialog]);

  async function install() {
    const id = version.current;
    setPolicy("installing");
    let ready = false;
    try {
      ready = (await speechEngine()?.install?.(localEnglish)) ?? false;
    } catch {
      // The player may have declined a language pack in the browser.
    }
    if (id === version.current) setPolicy(ready ? "device" : "failed");
  }

  function stop() {
    const active = engine.current;
    engine.current = null;
    active?.abort();
    setListening(false);
  }

  useVoiceFocus(listening, stop);
  useEffect(() => {
    if (disabled) stop();
    const onVisibility = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      const active = engine.current;
      engine.current = null;
      active?.abort();
    };
  }, [disabled]);

  useEffect(() => {
    if (!listening) return;
    const timeout = setTimeout(stop, 12000);
    return () => clearTimeout(timeout);
  }, [listening]);

  function start(mode: Policy) {
    const Engine = speechEngine();
    if (!Engine || disabled) return;
    setDialog(false);
    try {
      const recognition = new Engine();
      if (mode === "device") {
        if (!("processLocally" in recognition)) throw new Error();
        recognition.processLocally = true;
        if (question.type === "multipleChoice") hintLetters(recognition);
      }
      recognition.lang = "en-US";
      if (question.type === "multipleChoice") recognition.maxAlternatives = 3;
      recognition.onresult = (e) => {
        if (engine.current !== recognition) return;
        const transcripts = Array.from(
          e.results[0] ?? [],
          (result) => result.transcript,
        );
        const answer = fromRecognition(question, transcripts, interrupted);
        if (answer) onText(answer);
        else toast("Try saying the letter or the exact choice.");
        stop();
      };
      recognition.onerror = (e) => {
        if (engine.current !== recognition) return;
        if (
          mode === "device" &&
          (e.error === "language-not-supported" ||
            e.error === "service-not-allowed")
        )
          toast.error(
            "On-device English recognition is unavailable. Try setting it up again.",
          );
        else if (e.error === "not-allowed" || e.error === "service-not-allowed")
          toast.error(
            "Allow microphone access in your browser or type an answer.",
          );
        else if (e.error !== "aborted")
          toast.error("Couldn’t recognize an answer. Try again or type it.");
        consent = undefined;
        stop();
      };
      recognition.onend = () => {
        if (engine.current === recognition) {
          engine.current = null;
          setListening(false);
        }
      };
      engine.current = recognition;
      consent = mode;
      setListening(true);
      recognition.start();
    } catch {
      consent = undefined;
      stop();
      toast.error(
        "Dictation is unavailable. You can still type or select an answer.",
      );
    }
  }

  function toggle() {
    if (disabled) return;
    if (listening) stop();
    else if (consent) start(consent);
    else setDialog(true);
  }
  const title = listening ? "Cancel listening" : "Speak an answer";
  return (
    <>
      <InputGroupButton
        type="button"
        variant={listening ? "destructive" : "ghost"}
        size="icon-sm"
        aria-label={title}
        title={title}
        disabled={disabled}
        aria-pressed={listening}
        onClick={toggle}
      >
        {listening ? (
          <Square className="fill-current" />
        ) : (
          <Mic className="text-muted-foreground" />
        )}
      </InputGroupButton>
      {dialog && (
        <Dialog title="Speak an answer" close={() => setDialog(false)}>
          {policy === "unavailable" ? (
            <p className="quiet">
              Voice input needs a browser with speech recognition on HTTPS or
              localhost. You can still type or choose an answer.
            </p>
          ) : policy === "setup" ||
            policy === "failed" ||
            policy === "installing" ? (
            <>
              <p className="text-sm">
                Your browser can recognize answers on this device. Set up the
                English language pack first. You can start the microphone
                afterward.
              </p>
              {policy === "failed" && (
                <p role="alert" className="quiet">
                  The language pack couldn’t be installed. Try again or type
                  your answer.
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" onClick={() => setDialog(false)}>
                  Cancel
                </Button>
                <Button onClick={install} disabled={policy === "installing"}>
                  {policy === "installing"
                    ? "Setting up…"
                    : "Set up on-device English"}
                </Button>
              </div>
              {policy !== "installing" && (
                <button
                  className="text-action self-start"
                  onClick={() => setPolicy("browser")}
                >
                  Other recognition options
                </button>
              )}
            </>
          ) : (
            <>
              <p className="text-sm">
                Speak once in English. For multiple choice, say the letter.
                Review your answer before submitting it.
              </p>
              <p className="quiet">
                {policy === "checking"
                  ? "Checking speech support…"
                  : policy === "device"
                    ? "This browser can transcribe English on this device. Scibo receives no audio."
                    : "Your browser may send microphone audio to its speech recognition service. Scibo receives no audio. The mic runs only when you tap it."}
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setDialog(false)}>
                  Cancel
                </Button>
                <Button
                  disabled={policy === "checking"}
                  onClick={() => {
                    if (policy !== "checking") start(policy);
                  }}
                >
                  <Mic data-icon="inline-start" /> Start listening
                </Button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}
