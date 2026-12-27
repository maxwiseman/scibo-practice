"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@scibo/ui/button";
import { Field, FieldLabel } from "@scibo/ui/field";
import { Input } from "@scibo/ui/input";

import type { Profile } from "~/lib/progress";
import { additions, parseProfile, serializeProfile } from "~/lib/backup";
import { downloadFile } from "~/lib/download";
import { importProfile } from "~/lib/profile";
import { Dialog } from "../controls";

export function saveBackup(profile: Profile) {
  const file = new Blob([serializeProfile(profile)], {
    type: "application/json",
  });
  downloadFile(
    "scibo-progress-" + new Date().toISOString().slice(0, 10) + ".json",
    file,
  );
}

export function Restore({
  profile,
  close,
}: {
  profile: Profile;
  close: () => void;
}) {
  const [incoming, setIncoming] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fresh = incoming && additions(profile, incoming);
  const count = fresh
    ? fresh.attempts.length +
      fresh.saved.length +
      fresh.hidden.length +
      (fresh.presets?.length ?? 0) +
      (fresh.reports?.length ?? 0)
    : 0;
  async function read(file?: File) {
    setError("");
    setIncoming(null);
    if (!file) return;
    if (file.size > 64 * 1024 * 1024) {
      setError("This file is larger than 64 MB. Choose a smaller backup.");
      return;
    }
    setBusy(true);
    try {
      setIncoming(parseProfile(await file.text()));
    } catch {
      setError("Couldn’t read this backup. Choose a Scibo progress JSON file.");
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!fresh || !count || busy) return;
    setError("");
    setBusy(true);
    try {
      await importProfile(fresh);
      toast.success("Backup merged with your progress.");
      close();
    } catch {
      setError(
        "Couldn’t save the backup. Check your available storage and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Restore progress"
      close={() => {
        if (!busy) close();
      }}
    >
      <p className="quiet">
        Add attempts, bookmarks, hidden questions, saved drills, room settings
        and reports from another browser. Your current answers and corrections
        take priority. The file stays on this device.
      </p>
      <Field>
        <FieldLabel htmlFor="backup">Scibo backup (.json)</FieldLabel>
        <Input
          id="backup"
          type="file"
          disabled={busy}
          accept=".json,application/json"
          onChange={(e) => void read(e.target.files?.[0])}
        />
      </Field>
      {fresh && (
        <p className="text-sm" role="status">
          {count
            ? `New entries · ${fresh.attempts.length} attempts · ${fresh.saved.length} bookmarks · ${fresh.hidden.length} hidden · ${fresh.presets?.length ?? 0} presets · ${fresh.reports?.length ?? 0} reports`
            : "Everything in this backup is already here."}
        </p>
      )}
      {error && (
        <p role="alert" className="negative text-sm">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={close} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={restore} disabled={!count || busy}>
          Merge progress
        </Button>
      </div>
    </Dialog>
  );
}
