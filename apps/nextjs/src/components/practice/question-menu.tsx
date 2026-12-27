"use client";

import { useState } from "react";
import { CircleX, Ellipsis, Eye, EyeOff, Flag } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@scibo/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@scibo/ui/dropdown-menu";

import type { Question } from "~/lib/questions";
import { markQuestion, useProfile } from "~/lib/profile";
import { ReportDialog } from "./report";

export function QuestionMenu({
  question,
  markIncorrect,
}: {
  question: Question;
  markIncorrect?: () => void;
}) {
  const { profile } = useProfile();
  const [reporting, setReporting] = useState(false);
  const hidden = profile?.hidden.some((q) => q.id === question.id);
  const report = profile?.reports?.find((r) => r.id === question.id);
  function hide() {
    if (markQuestion("hidden", question)) {
      toast("Hidden from future sets", {
        action: {
          label: "Undo",
          onClick: () => {
            markQuestion("hidden", question);
          },
        },
      });
    } else toast("Question restored");
  }
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Question options"
            title="Question options"
            className="text-muted-foreground"
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="w-max max-w-[min(18rem,90vw)]"
          align="end"
        >
          <DropdownMenuGroup>
            {markIncorrect && (
              <DropdownMenuItem onSelect={markIncorrect}>
                <CircleX /> Mark incorrect
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              disabled={!profile}
              onSelect={() => setReporting(true)}
            >
              <Flag />
              {report ? "Edit report" : "Report question"}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!profile} onSelect={hide}>
              {hidden ? (
                <>
                  <Eye /> Restore question
                </>
              ) : (
                <>
                  <EyeOff /> Hide question
                </>
              )}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {reporting && (
        <ReportDialog
          question={question}
          report={report}
          close={() => setReporting(false)}
        />
      )}
    </>
  );
}
