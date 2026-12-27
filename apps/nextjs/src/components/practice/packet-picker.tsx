"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";

import { Field, FieldLabel } from "@scibo/ui/field";
import { NativeSelect, NativeSelectOption } from "@scibo/ui/native-select";

import { folderOf, isRound, packetName } from "~/lib/questions";

const sort = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export function PacketPicker({
  packet,
  select,
}: {
  packet?: string;
  select: (packet?: string) => void;
}) {
  const [open, setOpen] = useState(!!packet);
  const [packets, setPackets] = useState<string[]>();
  const [error, setError] = useState(false);
  const folder = folderOf(packet ?? "");

  useEffect(() => {
    if (!open || packets) return;
    const controller = new AbortController();
    setError(false);
    void fetch("/api/practice", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = (await response.json()) as { packets: string[] };
        setPackets(
          data.packets.sort((a, b) =>
            sort.compare(packetName(a), packetName(b)),
          ),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [open, packets]);

  const sets = [...new Set(packets?.map(folderOf))];
  return (
    <details
      className="group/source text-sm"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 font-medium">
        <span className="shrink-0">Question source</span>
        <span className="text-muted-foreground ml-auto truncate font-normal">
          {packet ? packetName(packet) : "All sets"}
        </span>
        <ChevronDown size={15} className="group-open/source:rotate-180" />
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        {!packets ? (
          <p className="quiet">
            {error
              ? "Couldn’t load sources. Reopen to retry."
              : "Loading rounds…"}
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="packet-set">Sample set</FieldLabel>
              <NativeSelect
                id="packet-set"
                className="w-full"
                value={folder}
                onChange={(e) => select(e.target.value || undefined)}
              >
                <NativeSelectOption value="">All sets</NativeSelectOption>
                {sets.map((s) => (
                  <NativeSelectOption value={s} key={s}>
                    {packetName(s)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="packet-round">Round</FieldLabel>
              <NativeSelect
                id="packet-round"
                className="w-full"
                value={packet ?? ""}
                disabled={!folder}
                onChange={(e) => select(e.target.value)}
              >
                <NativeSelectOption value={folder}>
                  All rounds
                </NativeSelectOption>
                {packets
                  .filter((p) => folderOf(p) === folder)
                  .map((p) => (
                    <NativeSelectOption value={p} key={p}>
                      {packetName(p).split(" · ").at(-1)}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </Field>
          </div>
        )}
        {!!packet && (
          <div className="flex items-start justify-between gap-3">
            <span className="quiet">
              {isRound(packet)
                ? "Only matching, usable questions from this round will be included."
                : "Choose a round to play in packet order."}
            </span>
            <button
              className="text-action shrink-0"
              type="button"
              onClick={() => select()}
            >
              Clear source
            </button>
          </div>
        )}
      </div>
    </details>
  );
}
