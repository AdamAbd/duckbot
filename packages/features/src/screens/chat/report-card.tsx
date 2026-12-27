import { ApiError, usePlatform, useReport, useRevokeReport } from "@duckbot/data";
import type { PublishedReport } from "@duckbot/domain";
import { ActionDialog, ThreadCard } from "@duckbot/ui";
import { useState } from "react";
import { useOneClick } from "../computer/one-click";

/**
 * A Report behind a public link, in a chat, a Group, or a Channel. The server has the state of the link:
 * the card never says that the link is on or off before the server answers.
 */
export function ReportCard({ reportId, title, url }: PublishedReport) {
  const platform = usePlatform();
  const query = useReport(reportId);
  const revoke = useRevokeReport();
  const turnOff = useOneClick(revoke);
  const [asking, setAsking] = useState(false);
  const report = query.data;
  const card = { meta: "Report", title: report?.title ?? title, quietActions: true };
  if (query.error instanceof ApiError && query.error.status === 404)
    return <ThreadCard {...card} description="This Report is no longer available." />;
  if (!report)
    // `isPaused`: the device is offline, so the request does not start.
    return query.isError || query.isPaused ? (
      <ThreadCard
        {...card}
        description="Could not check the link."
        primaryAction={{ label: "Try again", onAction: () => void query.refetch() }}
      />
    ) : (
      <ThreadCard {...card} description="Checking the link…" />
    );
  if (report.revokedAt) return <ThreadCard {...card} description="The link is off. Nobody can open this Report." />;
  return (
    <>
      <ThreadCard
        {...card}
        description="The link is on. Anyone with the link can open this Report."
        primaryAction={{ label: "Open report", onAction: () => void platform.openExternal(url) }}
        secondaryAction={{
          label: "Turn off link",
          onAction: () => {
            revoke.reset();
            setAsking(true);
          },
        }}
      />
      <ActionDialog
        open={asking}
        danger
        onOpenChange={setAsking}
        title="Turn off link?"
        description="People with the link can no longer open this Report. You also cannot open it, or turn the link on again."
        error={revoke.isError ? "Couldn't turn off the link. Try again." : null}
        primaryAction={{
          label: "Turn off link",
          loading: revoke.isPending,
          loadingLabel: "Turning off…",
          onAction: () => turnOff(reportId),
        }}
      />
    </>
  );
}
