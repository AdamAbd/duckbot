import { skillDate } from "../../skill-date";
import { SKILL_CHECKS, type SkillReview } from "@duckbot/domain";
import { ActionDialog, Box, Button, Icon, ListSection, Text, useIsMobile } from "@duckbot/ui";
import { useState } from "react";
import { TriangleAlert } from "lucide-react";

export const failedCheck = (review: Pick<SkillReview, "checks">) =>
  review.checks?.find((check) => check.result === "fail");

const labels = { pass: "Passed", warn: "Warning", fail: "Failed" };

export function SkillSafety({ review, stopped = false }: { review: Pick<SkillReview, "checks">; stopped?: boolean }) {
  const narrow = useIsMobile();
  const [details, setDetails] = useState(false);
  const checks = review.checks;
  if (!checks?.length)
    return (
      <ListSection
        items={[
          {
            id: "checks",
            title: "Safety checks",
            description: stopped
              ? "No results for this version."
              : "No results. Read the files before you install this Skill.",
          },
        ]}
      />
    );
  const failed = failedCheck(review);
  const notice = stopped ? undefined : (failed ?? checks.find((check) => check.result === "warn"));
  const action = (
    <Button size="sm" variant="outline" onClick={() => setDetails(true)}>
      {failed ? "See problem" : "See warning"}
    </Button>
  );
  const reason =
    notice?.reason || (failed ? "This version failed a safety check." : "Read the files before you continue.");
  return (
    <Box className="flex flex-col gap-6">
      {notice ? (
        <>
          <Box
            role="alert"
            className="flex flex-row items-start gap-3 rounded-xl border border-border bg-card p-3.5 text-sm md:items-center"
          >
            <Icon as={TriangleAlert} className="size-4 shrink-0 text-warning" />
            <Box className="flex min-w-0 flex-1 flex-col">
              <Text className="font-medium text-warning">
                {failed ? "You can't install this Skill" : "Look before you install"}
              </Text>
              <Text className="text-muted-foreground [overflow-wrap:anywhere]">
                {notice.name} · {reason}
              </Text>
              {narrow ? <Box className="mt-2.5 self-start">{action}</Box> : null}
            </Box>
            {narrow ? null : action}
          </Box>
          <ActionDialog
            open={details}
            onOpenChange={setDetails}
            title={notice.name}
            description={`${labels[notice.result]} · ${skillDate(notice.date)}`}
            primaryAction={{ label: "Close", onAction: () => setDetails(false) }}
            secondaryAction={null}
          >
            <Text className="text-sm [overflow-wrap:anywhere]">{reason}</Text>
          </ActionDialog>
        </>
      ) : null}
      <ListSection
        legend="Safety checks"
        items={[...SKILL_CHECKS]
          .sort((a, b) => Number(b === (notice ?? failed)?.name) - Number(a === (notice ?? failed)?.name))
          .map((name) => {
            const check = checks.find((row) => row.name === name);
            return {
              id: name,
              title: (
                <Text as="span" className="font-normal">
                  {name}
                </Text>
              ),
              className: "min-h-11 py-3",
              description:
                check && check !== notice
                  ? [check.reason, skillDate(check.date)].filter(Boolean).join(" · ")
                  : undefined,
              actions: (
                <Text
                  className={
                    check?.result === "fail"
                      ? "font-medium text-destructive"
                      : check?.result === "warn"
                        ? "font-medium text-warning"
                        : "font-medium text-muted-foreground"
                  }
                >
                  {check ? labels[check.result] : "No result"}
                </Text>
              ),
            };
          })}
      />
    </Box>
  );
}
