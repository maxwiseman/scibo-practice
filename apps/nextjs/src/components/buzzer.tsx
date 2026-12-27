"use client";

import { Zap } from "lucide-react";

import { Button } from "@scibo/ui/button";
import { Kbd } from "@scibo/ui/kbd";

// The press is the event being timed. Waiting for a click would count
// the time someone holds a key, mouse button or finger on the buzzer.
export function Buzzer({
  buzz,
  disabled = false,
}: {
  buzz: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      size="lg"
      className="min-h-12 w-full touch-manipulation select-none sm:w-44"
      aria-label="Buzz in"
      aria-keyshortcuts="Space"
      disabled={disabled}
      onPointerDown={(event) => {
        if (!disabled && event.isPrimary && event.button === 0) {
          event.preventDefault();
          buzz();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          if (!event.repeat && !disabled) buzz();
        }
      }}
      onClick={(event) => {
        // Assistive technologies can send a click without a pointer event.
        if (!disabled && event.detail === 0) buzz();
      }}
    >
      <Zap data-icon="inline-start" />
      Buzz in <Kbd className="ml-2 hidden sm:inline-flex">Space</Kbd>
    </Button>
  );
}
