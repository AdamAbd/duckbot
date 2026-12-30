import { SKILL_CHECKS, type SkillReview } from "@duckbot/domain";
import { Box, Icon, ListSection, Text } from "@duckbot/ui";
import { TriangleAlert } from "lucide-react";

export const failedCheck = (review: SkillReview) => review.checks?.find((check) => check.result === "fail");

const labels = { pass: "Passed", warn: "Warning", fail: "Failed" };

export function SkillSafety({ review }: { review: SkillReview }) {
  const checks = review.checks;
  if (!checks?.length)
    return (
      <ListSection
        items={[
          {
            id: "checks",
            title: "Safety checks",
            description: "No results. Read the files before you install this Skill.",
          },
        ]}
      />
    );
  const failed = failedCheck(review);
  const notice = failed ?? checks.find((check) => check.result === "warn");
  return (
    <Box className="flex flex-col gap-4">
      {notice ? (
        <Box
          role="alert"
          className="flex flex-row items-center gap-3 rounded-xl border bg-card p-4 text-sm text-warning"
        >
          <Icon as={TriangleAlert} className="size-4 shrink-0" />
          <Box className="flex min-w-0 flex-col">
            <Text className="font-medium">{failed ? "You can't install this Skill" : "Look before you install"}</Text>
            <Text className="text-muted-foreground [overflow-wrap:anywhere]">
              {notice.name} ·{" "}
              {notice.reason ||
                (failed ? "This version failed a safety check." : "Read the files before you continue.")}
            </Text>
          </Box>
        </Box>
      ) : null}
      <ListSection
        legend="Safety checks"
        items={SKILL_CHECKS.map((name) => {
          const check = checks.find((row) => row.name === name);
          return {
            id: name,
            title: name,
            description: check
              ? [check === notice ? undefined : check.reason, check.date].filter(Boolean).join(" · ")
              : undefined,
            actions: (
              <Text
                className={
                  check?.result === "fail"
                    ? "text-destructive"
                    : check?.result === "warn"
                      ? "text-warning"
                      : "text-muted-foreground"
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
