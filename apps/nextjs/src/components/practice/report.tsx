"use client";

import { useId, useState } from "react";
import { Flag } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@scibo/ui/button";
import { Checkbox } from "@scibo/ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "@scibo/ui/field";
import { Input } from "@scibo/ui/input";
import { NativeSelect, NativeSelectOption } from "@scibo/ui/native-select";

import type { QuestionReport } from "~/lib/progress";
import type { Question } from "~/lib/questions";
import { downloadCSV } from "~/lib/download";
import { markQuestion, saveReport, useProfile } from "~/lib/profile";
import { issueLabels } from "~/lib/progress";
import { answerText, topics } from "~/lib/questions";
import { Dialog } from "../controls";

export function exportReports(reports: QuestionReport[]) {
  downloadCSV("scibo-question-reports.csv", [
    [
      "Time",
      "Question ID",
      "Source",
      "Number",
      "Topic",
      "Type",
      "Format",
      "Prompt",
      "Choices",
      "Key",
      "Issue",
      "Note",
    ],
    ...reports.map(({ at, question: q, issue, note }) => [
      new Date(at).toISOString(),
      q.id,
      q.source,
      q.number,
      topics[q.topic],
      q.bonus ? "Bonus" : "Toss-up",
      q.type,
      q.prompt,
      q.choices.map((c) => c.letter + ") " + c.answer).join("\n"),
      answerText(q),
      issueLabels[issue],
      note,
    ]),
  ]);
}

export function ReportButton({ question }: { question: Question }) {
  const [open, setOpen] = useState(false);
  const { profile } = useProfile();
  const report = profile?.reports?.find((r) => r.id === question.id);
  return (
    <>
      <button
        className="text-action"
        disabled={!profile}
        onClick={() => setOpen(true)}
      >
        <Flag size={14} fill={report ? "currentColor" : "none"} />
        {report ? "Edit report" : "Report question"}
      </button>
      {open && (
        <ReportDialog
          question={question}
          report={report}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function ReportDialog({
  question,
  report,
  close,
}: {
  question: Question;
  report?: QuestionReport;
  close: () => void;
}) {
  const id = useId();
  const { profile, volatile } = useProfile();
  const hidden = profile?.hidden.some((q) => q.id === question.id);
  const [issue, setIssue] = useState<QuestionReport["issue"]>(
    report?.issue ?? "extraction",
  );
  const [note, setNote] = useState(report?.note ?? "");
  const [hide, setHide] = useState(false);
  return (
    <Dialog title={report ? "Edit report" : "Report question"} close={close}>
      <p className="quiet">
        {volatile
          ? "Storage is unavailable. This report is temporary."
          : "Reports stay in this browser. You can review or export them from Progress."}{" "}
        The answer key and match score stay unchanged.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!profile) return;
          saveReport({
            id: question.id,
            question,
            issue,
            note: note.trim(),
            at: Date.now(),
          });
          if (hide && !hidden) markQuestion("hidden", question);
          toast.success("Report saved in Progress");
          close();
        }}
      >
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor={id}>Issue</FieldLabel>
            <NativeSelect
              id={id}
              value={issue}
              onChange={(e) =>
                setIssue(e.target.value as QuestionReport["issue"])
              }
              className="w-full"
            >
              {Object.entries(issueLabels).map(([value, label]) => (
                <NativeSelectOption key={value} value={value}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor={id + "-note"}>Note (optional)</FieldLabel>
            <Input
              id={id + "-note"}
              maxLength={400}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What needs fixing?"
            />
          </Field>
          {!hidden && (
            <Field orientation="horizontal">
              <Checkbox
                id={id + "-hide"}
                checked={hide}
                onCheckedChange={(v) => setHide(v === true)}
              />
              <FieldLabel htmlFor={id + "-hide"}>
                Hide from future solo sets
              </FieldLabel>
            </Field>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {report && (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto"
                onClick={() => {
                  saveReport(report, true);
                  toast("Report removed", {
                    action: {
                      label: "Undo",
                      onClick: () => saveReport(report),
                    },
                  });
                  close();
                }}
              >
                Remove report
              </Button>
            )}
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit">Save report</Button>
          </div>
        </FieldGroup>
      </form>
    </Dialog>
  );
}
