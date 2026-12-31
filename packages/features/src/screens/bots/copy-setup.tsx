import { useAllowAppAccount, useApps, useInstallSkill, useMcpServers, useReviewSkill, useSkills } from "@duckbot/data";
import {
  ACTION_CLASS_LABELS,
  accountChoiceKey,
  accountsOnForBot,
  appAccountLabel,
  appAccounts,
  appName,
  appsOfUser,
  sameSkillPin,
  type AppAccount,
  type BotSettings,
  type SharedSkill,
} from "@duckbot/domain";
import { ActionDialog, Box, Button, ListCard, ListRow, LogoTile, Text } from "@duckbot/ui";
import { useRef, useState } from "react";
import { useNavigation } from "../../navigation";
import { SkillSafety, failedCheck } from "../settings/pages/skill-safety";
import { appLogo } from "../settings/catalog";

export function CopySetup({ bot, settings }: { bot: string; settings: BotSettings }) {
  const apps = useApps();
  const servers = useMcpServers();
  const all = appsOfUser(apps.data?.connections ?? [], servers.data ?? []);
  return (
    <Box className="flex w-full flex-col gap-3">
      {settings.copy?.apps.map((app) => {
        const connection = all.find((c) => c.toolkit === app);
        if (connection && accountsOnForBot(connection, settings).length) return null;
        return (
          <Permission
            key={app}
            bot={bot}
            app={app}
            ready={!!apps.data && !!servers.data}
            accounts={connection ? appAccounts(connection).filter((a) => a.status === "connected") : []}
          />
        );
      })}
      <CopiedSkills bot={bot} skills={settings.copy?.skills ?? []} />
    </Box>
  );
}

function Permission({
  bot,
  app,
  accounts,
  ready,
}: {
  bot: string;
  app: string;
  accounts: AppAccount[];
  ready: boolean;
}) {
  const [dismissed, dismiss] = useState(false);
  const nav = useNavigation();
  const allow = useAllowAppAccount(bot);
  const name = appName(app);
  if (dismissed) return null;
  return (
    <Box className="flex w-full flex-col gap-2 rounded-xl border bg-muted/50 p-3">
      <Box className="flex flex-row items-center gap-2">
        <LogoTile name={name} app={appLogo(app)} size={24} />
        <Text className="text-sm font-medium">
          {!ready ? name : accounts.length ? "This Bot wants to read " + name + ". Allow it?" : "Connect " + name}
        </Text>
      </Box>
      <Text className="text-sm text-muted-foreground">
        {accounts.length > 1
          ? "Choose one account to allow."
          : accounts.length
            ? "Your Policy still applies."
            : "After you connect, choose whether to allow this Bot."}
      </Text>
      <Box className="flex flex-row flex-wrap items-center gap-2">
        {accounts.length ? (
          accounts.map((account) => (
            <Button
              key={accountChoiceKey(account)}
              className="h-auto min-h-7 max-w-full whitespace-normal [overflow-wrap:anywhere]"
              size="sm"
              disabled={!ready || allow.isPending}
              onClick={() => allow.mutate({ app, accountId: accountChoiceKey(account) })}
            >
              {accounts.length === 1 ? "Allow" : appAccountLabel(account, name)}
            </Button>
          ))
        ) : (
          <Button
            size="sm"
            disabled={!ready}
            onClick={() => nav.navigate("/chat/" + bot + "?settings=apps&app=" + encodeURIComponent(app))}
          >
            Connect
          </Button>
        )}
        <Button variant="outline" size="sm" disabled={allow.isPending} onClick={() => dismiss(true)}>
          Not now
        </Button>
      </Box>
      {allow.isError ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">Could not allow this account. Check it in Settings.</Text>
        </Box>
      ) : null}
    </Box>
  );
}

export function CopiedSkills({ bot, skills }: { bot: string; skills: SharedSkill[] }) {
  if (!skills.length) return null;
  return (
    <ListCard>
      {skills.map((skill) => (
        <Review key={skill.slug} bot={bot} skill={skill} />
      ))}
    </ListCard>
  );
}

function Review({ bot, skill }: { bot: string; skill: SharedSkill }) {
  const review = useReviewSkill();
  const install = useInstallSkill();
  const sending = useRef(false);
  const skills = useSkills();
  const installed = skills.data?.find((s) => s.slug === skill.slug);
  const conflict = installed && !sameSkillPin(installed, skill);
  const info = review.data;
  return (
    <>
      <ListRow
        title={skill.name}
        description={
          review.isError
            ? "Could not review this version. The Skill stays off."
            : conflict
              ? "You already have a different Skill or version. Your Skill stays unchanged."
              : skill.repo + " · Off"
        }
        actions={
          <Button
            size="sm"
            variant="outline"
            disabled={!skills.data || review.isPending}
            onClick={() => {
              sending.current = false;
              install.reset();
              review.mutate({
                source: skill.source,
                repo: skill.repo,
                path: skill.path,
                ref: skill.commitSha,
                expectedCommit: skill.commitSha,
                copy: { bot, slug: skill.slug },
              });
            }}
          >
            {review.isPending ? "Checking…" : "Review"}
          </Button>
        }
      />
      {info ? (
        <ActionDialog
          open
          wide
          title={"Review " + skill.name}
          description={info.repo + " · " + info.commitSha.slice(0, 8)}
          onOpenChange={(next) => {
            if (!next) review.reset();
          }}
          error={install.isError ? "Could not enable this Skill. Check the version and review it again." : undefined}
          primaryAction={
            failedCheck(info) || install.isError
              ? undefined
              : {
                  label: installed ? "Enable" : "Install and enable",
                  loading: install.isPending,
                  loadingLabel: "Saving…",
                  disabled: !!conflict || !sameSkillPin(info, skill),
                  onAction: () => {
                    if (sending.current) return;
                    sending.current = true;
                    install.mutate({ copyBot: bot, reviewId: info.reviewId }, { onSuccess: () => review.reset() });
                  },
                }
          }
        >
          <SkillSafety review={info} />
          <Text className="text-sm">
            Action Classes · {info.actionClasses.map((c) => ACTION_CLASS_LABELS[c]).join(", ")}
          </Text>
          {conflict ? (
            <Text className="text-sm text-muted-foreground">
              To enable this Skill, install this version in Settings → Skills first. This change can affect other Bots.
            </Text>
          ) : null}
          {info.files.map((file) => (
            <Box key={file.path} className="flex flex-col gap-1">
              <Text className="text-sm font-medium [overflow-wrap:anywhere]">{file.path}</Text>
              <Text className="whitespace-pre-wrap rounded-lg bg-muted p-2 font-mono text-xs [overflow-wrap:anywhere]">
                {file.content ?? "Binary file"}
              </Text>
            </Box>
          ))}
        </ActionDialog>
      ) : null}
    </>
  );
}
