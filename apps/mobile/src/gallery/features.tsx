/** Gallery sections for Duck Bot feature components (chat, trust, desk, routines, …). */
import {
  ActivityLogRow,
  AgendaRow,
  AgendaSection,
  AppLogo,
  ApprovalCard,
  ApprovalResult,
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  BoardColumn,
  BrandMark,
  Bubble,
  BubbleContent,
  ChatDivider,
  ChatMessage,
  ChatMessageFooter,
  type MessageAction,
  ChatTurn,
  ChoiceListCard,
  ChoiceSection,
  CodeBlock,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
  CodingAgentRun,
  Composer,
  ConnectionNotice,
  DateRangePopover,
  DeskCard,
  DockedApproval,
  DockedQuestion,
  DreamingDiffCard,
  DuckAvatar,
  DuckAvatarPair,
  EmailCard,
  EmailSendPreview,
  ErrorCard,
  ExportFormat,
  FilterMenu,
  FormCard,
  GroupBar,
  GroupHeader,
  JumpButton,
  ListCard,
  ListSection,
  Marker,
  MarkerContent,
  Message,
  AttachmentTile,
  MessageContent,
  ModelError,
  NotificationPreview,
  NowLine,
  PageHeader,
  PairingCode,
  Picker,
  PlanCard,
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSubmit,
  QuestionnaireTitle,
  RepliesDivider,
  ReplySummary,
  RequestSecretCard,
  RoundLimit,
  Sources,
  SuggestionChips,
  SurfaceOutput,
  Switch,
  TaskCard,
  TasksViewTabs,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceLine,
  TraceTitle,
  BrowserPermissionPrompt,
  WeekStrip,
  WorkedTrace,
  type AppLogoName,
  type ApprovalStatus,
} from "@duckbot/ui";
import { File, Loader } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { failedSteps, mentionItems, skillItems, steps, week } from "../../../../packages/ui/gallery/data";
import { Block, type GallerySection } from "./frame";

const LOGOS: AppLogoName[] = ["gmail", "google-calendar", "github", "google", "notion", "slack"];

/** Press and hold the reply to see its menu. */
const ACTIONS: MessageAction[] = [
  { id: "copy", label: "Copy", places: ["bar", "touch", "selection"], shortcut: "c" },
  { id: "copy-part", label: "Copy this part", places: ["more"] },
  { id: "select-text", label: "Select text", places: ["touch"] },
  { id: "retry", label: "Retry", places: ["more", "touch"] },
];

const BOT_REPLY =
  "Dana asked to move the design review. **Thursday 14:00** works for both of you.\n\n- Stand-up at 09:30\n- Design review at 13:00\n- Call with Dana at 16:00\n\nRun `pnpm test` before you merge.\n\n```ts\nconst ok = await review();\n```\n\n> Calm beats busy.";

const bots = [
  { value: "all", label: "All bots" },
  { value: "cos", label: "Chief of Staff", character: "chief-of-staff" as const },
  { value: "research", label: "Research Bot", character: "research-bot" as const },
];

function ApprovalDemo() {
  const [status, setStatus] = useState<ApprovalStatus | "approved">("pending");
  if (status === "approved") return <ApprovalResult result="approved" />;
  return (
    <ApprovalCard
      title="Send reply to Dana Lee"
      description="I wrote a reply about the launch date. It goes out when you approve."
      details={[
        { label: "To", value: "dana@example.com" },
        { label: "From", value: "Your Gmail" },
      ]}
      status={status}
      onApprove={() => {
        setStatus("approving");
        setTimeout(() => setStatus("approved"), 1200);
      }}
      onDeny={() => setStatus("denying")}
    />
  );
}

function ChoiceDemo() {
  const [value, setValue] = useState<string>();
  const [docked, setDocked] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [name, setName] = useState("");
  return (
    <>
      <ChoiceListCard
        title="Which flight works?"
        description="All three land before the 10:00 meeting."
        choices={[
          { id: "a", label: "GA 404 · 06:10", description: "Garuda · 1h 50m" },
          { id: "b", label: "QZ 7510 · 06:45", description: "AirAsia · 1h 55m" },
        ]}
        value={value}
        onValueChange={setValue}
        primaryAction={{ label: "Book" }}
        secondaryAction={{ label: "Not now" }}
      />
      <FormCard
        title="Who should I invite?"
        fields={[
          { id: "name", label: "Name", value: name, placeholder: "Dana Lee" },
          { id: "email", label: "Email", value: "dana@", error: "Enter a full email address." },
        ]}
        onFieldChange={(id, v) => id === "name" && setName(v)}
        primaryAction={{ label: "Send invite" }}
      />
      <DockedQuestion
        meta="Question · 1 of 2"
        question="Which days work for the offsite?"
        multiple
        choices={[
          { id: "thu", label: "Thursday" },
          { id: "fri", label: "Friday" },
        ]}
        value={docked}
        onValueChange={setDocked}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
      />
    </>
  );
}

function ComposerDemo() {
  const [sent, setSent] = useState<string>("");
  const [running, setRunning] = useState(false);
  return (
    <>
      <Block label="Idle (Tiptap in Expo DOM). Type, try **bold**, `@` and `/`">
        <Composer
          placeholder="Message Chief of Staff"
          mentionItems={mentionItems}
          skillItems={skillItems}
          onMic={() => undefined}
          state={running ? "running" : "idle"}
          onStop={() => setRunning(false)}
          onSubmit={(m) => {
            setSent(
              `${m.markdown}${m.mentions.length > 0 ? `  [mentions: ${m.mentions.map((x) => x.trigger + x.label).join(", ")}]` : ""}`,
            );
            setRunning(true);
          }}
        />
      </Block>
      {sent ? <ChatMessage sender="user" text={sent} viewport="mobile" /> : null}
      <Block label="With attachments">
        <Composer
          placeholder="Add to this while it works"
          state="running"
          attachments={[
            { id: "a1", kind: "file", name: "Q4-plan.pdf", meta: "PDF · 1.2 MB" },
            { id: "a2", kind: "file", name: "notes.md", state: "error" },
          ]}
          onRemoveAttachment={() => undefined}
          onAttachPress={() => undefined}
        />
      </Block>
      <Block label="Picker">
        <Picker items={mentionItems} activeIndex={0} onPick={() => undefined} />
      </Block>
    </>
  );
}

export const featureSections: GallerySection[] = [
  {
    id: "brand",
    title: "Brand: Duck Avatar, App Logo, Brand Mark",
    render: () => (
      <>
        <Block label="Duck Avatar 48 / 32 / 20 / 16, pair">
          <View className="flex-row flex-wrap items-end gap-3">
            <DuckAvatar character="chief-of-staff" size={48} />
            <DuckAvatar character="research-bot" size={48} />
            <DuckAvatar character="code-bot" size={48} />
            <DuckAvatar character="chief-of-staff" size={32} />
            <DuckAvatar character="research-bot" size={20} />
            <DuckAvatar character="code-bot" size={16} />
            <DuckAvatarPair characters={["chief-of-staff", "code-bot"]} size={48} />
          </View>
        </Block>
        <Block label="App logos, Brand Mark">
          <View className="flex-row flex-wrap items-center gap-3">
            {LOGOS.map((app) => (
              <AppLogo key={app} app={app} size={24} />
            ))}
            <BrandMark size={32} />
          </View>
        </Block>
      </>
    ),
  },
  {
    id: "chat",
    title: "Chat: messages, Markdown, footer, attachments, dividers",
    render: () => (
      <>
        <ChatTurn>
          <ChatMessage sender="user" text="What does my week look like?" viewport="mobile" />
        </ChatTurn>
        <ChatTurn>
          <ChatMessage sender="bot" text={BOT_REPLY} viewport="mobile" actions={ACTIONS} />
        </ChatTurn>
        <ChatMessage
          sender="bot"
          header={{ name: "Research Bot", character: "research-bot", meta: "09:12" }}
          text="3 new sources on pricing."
          viewport="mobile"
        />
        <ChatMessage
          sender="bot"
          streaming
          text={"Looking at your calendar now. Tuesday is busy, Friday is light. Here is the plan:\n\n- Move the 1:1s"}
          viewport="mobile"
        />
        <ChatMessageFooter type="waiting" />
        <AttachmentTile attachment={{ id: "i", kind: "file", name: "Q4-plan.pdf", meta: "PDF · 1.2 MB" }} />
        <AttachmentTile attachment={{ id: "e", kind: "file", name: "notes.md", state: "error" }} />
        <AttachmentTile attachment={{ id: "u", kind: "file", name: "plan.csv", state: "uploading", progress: 62 }} />
        <ChatDivider label="Code Bot joined" />
        <ChatDivider kind="new" />
        <RepliesDivider label="2 replies" />
        <ReplySummary characters={["research-bot", "code-bot"]} replies="2 replies" lastReply="Last reply 10:12" />
        <Sources
          sources={[
            { id: "1", label: "stripe.com", kind: "web" },
            { id: "2", label: "Pricing.pdf", kind: "doc" },
            { id: "3", label: "paddle.com", kind: "web" },
            { id: "4", label: "lemonsqueezy.com", kind: "web" },
          ]}
        />
        <SuggestionChips suggestions={["Plan my week", "Clear my inbox", "Brief me"]} />
        <GroupBar
          characters={["chief-of-staff", "research-bot"]}
          members="Chief of Staff, Research Bot"
          round="Round 2 of 6"
        />
        <ConnectionNotice />
        <View className="flex-row gap-2">
          <JumpButton kind="new-reply" />
          <JumpButton kind="needs-you" />
        </View>
      </>
    ),
  },
  {
    id: "trace",
    title: "Worked Trace: Working, Done, Failed, Advanced; Coding Agent Run",
    render: () => (
      <>
        <WorkedTrace
          state="working"
          steps={[{ id: "w", label: "Checking Gmail", status: "running" }]}
          elapsedMs={12_000}
        />
        <WorkedTrace state="done" steps={steps} elapsedMs={72_000} />
        <WorkedTrace state="done" steps={steps} elapsedMs={72_000} defaultOpen />
        <WorkedTrace state="stopped" steps={steps.slice(0, 2)} elapsedMs={20_000} />
        <WorkedTrace state="failed" steps={failedSteps} elapsedMs={40_000} />
        <WorkedTrace
          state="done"
          steps={steps}
          elapsedMs={72_000}
          mode="advanced"
          defaultOpen
          thinkingAfter="Dana prefers afternoons."
        />
        <CodingAgentRun
          agent={{ name: "Claude Code", logo: "claude-code" }}
          state="done"
          steps={[
            { id: "r1", label: "Edited src/price.ts", status: "done" },
            { id: "r2", label: "Ran tests", status: "done" },
          ]}
          elapsedMs={95_000}
          place="MacBook Pro · ~/Code/duckbot"
          file="src/price.ts"
          diff={[
            { kind: "context", text: "export function price(plan: Plan) {" },
            { kind: "removed", text: "  return plan.base;" },
            { kind: "added", text: "  return plan.base * (1 - plan.discount);" },
            { kind: "context", text: "}" },
          ]}
          onOpenRun={() => undefined}
        />
      </>
    ),
  },
  {
    id: "cards",
    title: "Chat cards: Plan, Error, Model Error, Round Limit, Choice List, Form, Docked Question",
    render: () => (
      <>
        <PlanCard
          title="Plan for the offsite"
          description="I'll do this in three steps."
          steps={["Find dates that work", "Book a room", "Send invites"]}
        />
        <ErrorCard
          title="Couldn't finish the digest"
          description="Notion didn't answer. Nothing was sent."
          onRetry={() => undefined}
        />
        <ModelError onRetry={() => undefined} />
        <RoundLimit />
        <ChoiceDemo />
      </>
    ),
  },
  {
    id: "trust",
    title: "Trust: Approval, Docked Approval, Request Secret, Email",
    render: () => (
      <>
        <ApprovalDemo />
        <ApprovalCard title="Send reply to Dana Lee" description="Sends from your Gmail." status="expired" />
        <ApprovalResult result="denied" />
        <DockedApproval meta="1 of 2" title="Reply to Dana Lee" description="Send from your Gmail." />
        <RequestSecretCard
          title="OpenAI key"
          host="api.openai.com"
          onSave={() => undefined}
          onCancel={() => undefined}
        />
        <RequestSecretCard title="OpenAI key" status="error" message="That key didn't work. Check it and try again." />
        <RequestSecretCard title="OpenAI key" status="saved" />
        <EmailCard
          meta="Inbox · 09:12"
          subject="Launch date"
          route="dana@example.com → Chief of Staff"
          preview="Can we move Thursday to 2pm?"
        />
        <EmailSendPreview
          title="Reply to Dana"
          description="Sends from your Gmail."
          to="dana@example.com"
          subject="Re: Launch date"
          body={"Thursday at 2 works.\n\nAlex"}
          state="preview"
        />
      </>
    ),
  },
  { id: "composer", title: "Composer: idle, running, attachments, picker", render: () => <ComposerDemo /> },
  {
    id: "desk",
    title: "Desk: Page Header, Filter Bar, Desk Card kinds",
    render: () => (
      <>
        <PageHeader title="Desk" description="What your Bots finished and what needs you." />
        <FilterMenu
          label="Filter Desk"
          groups={[
            { label: "Bot", options: bots, value: "all", onValueChange: () => {} },
            { label: "Type", options: [{ value: "all", label: "All types" }], value: "all", onValueChange: () => {} },
          ]}
        />
        <GroupHeader label="Needs you" count={2} size="lg" />
        <DeskCard
          kind="needs-you"
          bot="Code Bot"
          character="code-bot"
          source="Nightly test check · Missed"
          title="Nightly test check didn’t run"
          body="Code Bot could not run the nightly test check. Your Desktop was offline."
        />
        <DeskCard
          kind="proposal"
          bot="Chief of Staff"
          character="chief-of-staff"
          source="Profile"
          title="Update your work hours?"
          field="Work hours"
          change={{ from: "09:00–17:00", to: "10:00–18:00" }}
          body="You started later all week."
        />
        <GroupHeader label="Done while you were away" size="lg" />
        <DeskCard
          kind="done"
          bot="Research Bot"
          character="research-bot"
          source="Weekly digest · 09:00"
          title="Pricing brief ready"
          body="3 new sources since Monday."
        />
        <DeskCard
          kind="expired"
          bot="Chief of Staff"
          character="chief-of-staff"
          source="Inbox"
          title="Reply to Sam"
          body="No answer in 24 hours, so nothing was sent."
        />
        <DeskCard
          kind="usage"
          bot="Code Bot"
          character="code-bot"
          source="Usage"
          title="80% of the 5-hour limit used"
          body="Resets at 14:30."
        />
      </>
    ),
  },
  {
    id: "routines",
    title: "Routines: Week Strip, Agenda Row, Now Line, Date Range",
    render: () => (
      <>
        <WeekStrip days={week} rangeLabel="7–13 Dec" selectedDate="2026-12-09" />
        <AgendaSection label="Today" meta="Wed 9 Dec">
          <AgendaRow
            time="09:00"
            title="Morning brief"
            bot="Chief of Staff"
            character="chief-of-staff"
            detail="Daily"
            state="done"
          />
          <NowLine label="10:12" />
          <AgendaRow
            time="13:00"
            title="Pricing digest"
            bot="Research Bot"
            character="research-bot"
            detail="Weekly"
            onSelect={() => undefined}
          />
        </AgendaSection>
        <DateRangePopover from={new Date(2026, 11, 7)} to={new Date(2026, 11, 13)} />
      </>
    ),
  },
  {
    id: "tasks",
    title: "Tasks: View Tabs, Board Column, Task Card",
    render: () => (
      <>
        <TasksViewTabs view="board" />
        <ScrollView horizontal className="grow-0" contentContainerClassName="gap-3">
          <BoardColumn label="To do" count={2}>
            <TaskCard
              title="Draft launch email"
              detail="Due Friday"
              bot="Chief of Staff"
              character="chief-of-staff"
              onSelect={() => undefined}
            />
            <TaskCard title="Compare pricing pages" bot="Research Bot" character="research-bot" />
          </BoardColumn>
          <BoardColumn label="Done" count={1}>
            <TaskCard title="Fix flaky test" bot="Code Bot" character="code-bot" state="done" />
          </BoardColumn>
        </ScrollView>
      </>
    ),
  },
  {
    id: "pages",
    title: "Memory, Page blocks, Run, Computer",
    render: () => (
      <>
        <DreamingDiffCard
          changes={[
            { id: "1", kind: "added", text: "Prefers meetings after 10:00" },
            { id: "2", kind: "updated", text: "Works from Jakarta" },
            { id: "3", kind: "removed", text: "Old phone number" },
          ]}
          pendingIds={["3"]}
        />
        <ListCard>
          <ActivityLogRow
            kind="approval"
            time="09:14"
            title="Asked to send a reply"
            detail="Needs your Approval"
            waiting
          />
          <ActivityLogRow kind="trigger" time="09:12" title="Email" detail="Email Run · sent to Desk" />
        </ListCard>
        <ExportFormat />
        <ListSection
          legend="You"
          items={[
            { id: "n", title: "Name", description: "Alex Adams", onSelect: () => undefined },
            { id: "notif", title: "Desk notifications", actions: <Switch checked onCheckedChange={() => undefined} /> },
          ]}
        />
        <ChoiceSection
          legend="If a Run is missed"
          value="once"
          options={[
            { value: "once", title: "Run once", description: "Catch up with one Run when the Desktop wakes." },
            { value: "skip", title: "Skip", description: "Wait for the next time." },
          ]}
        />
        <SurfaceOutput
          metrics={[
            { label: "Open PRs", value: "4" },
            { label: "Failing", value: "1" },
          ]}
          items={[
            { id: "1", label: "Fix checkout rounding", badge: "Ready" },
            { id: "2", label: "Bump Expo SDK" },
          ]}
          primaryAction={{ label: "Open" }}
        />
        <PairingCode value="AB3" onChange={() => undefined} />
        <PairingCode value="AB3XY7Q2Z" invalid error="That code expired. Get a new one on your Desktop." />
      </>
    ),
  },
  {
    id: "notifications",
    title: "Notifications and permission prompt",
    render: () => (
      <>
        <NotificationPreview
          surface="mobile-push"
          kind="approval-needed"
          bot="Chief of Staff"
          character="chief-of-staff"
          body="Send reply to Dana Lee?"
        />
        <NotificationPreview
          surface="mobile-push"
          kind="missed-run"
          bot="Code Bot"
          character="code-bot"
          body="Nightly test check didn’t run."
        />
        <NotificationPreview
          surface="web-push"
          kind="secret-needed"
          bot="Research Bot"
          character="research-bot"
          body="Needs a Notion token."
        />
        <BrowserPermissionPrompt />
      </>
    ),
  },
  {
    id: "chat-primitives",
    title: "Chat primitives: Bubble, Message, Trace, Attachment, Code Block, Marker, Questionnaire",
    render: () => (
      <>
        <Message align="end">
          <MessageContent>
            <Bubble align="end">
              <BubbleContent>Default bubble</BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
        <View className="flex-row flex-wrap gap-2">
          <Bubble variant="secondary">
            <BubbleContent>Secondary</BubbleContent>
          </Bubble>
          <Bubble variant="muted">
            <BubbleContent>Muted</BubbleContent>
          </Bubble>
          <Bubble variant="outline">
            <BubbleContent>Outline</BubbleContent>
          </Bubble>
          <Bubble variant="destructive">
            <BubbleContent>Destructive</BubbleContent>
          </Bubble>
        </View>
        <Trace>
          <TraceLine>
            <TraceTitle>Checked Gmail</TraceTitle>
          </TraceLine>
          <TraceLine status="error">
            <TraceTitle>Couldn’t reach Notion</TraceTitle>
          </TraceLine>
          <TraceCollapsible>
            <TraceCollapsibleTrigger>
              <TraceLine>
                <TraceTitle>Thought for 4s</TraceTitle>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>Start with unread mail from today.</TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
        <Attachment>
          <AttachmentMedia>
            <File />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>Q4-plan.pdf</AttachmentTitle>
            <AttachmentDescription>PDF · 1.2 MB</AttachmentDescription>
          </AttachmentContent>
        </Attachment>
        <Attachment state="uploading" size="sm">
          <AttachmentMedia>
            <Loader />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>photo.png</AttachmentTitle>
          </AttachmentContent>
        </Attachment>
        <CodeBlock>
          <CodeBlockHeader>
            <CodeBlockTitle>price.ts</CodeBlockTitle>
            <View className="ml-auto">
              <CodeBlockCopyButton value="export const price = 9;" />
            </View>
          </CodeBlockHeader>
          <CodeBlockContent lineNumbers>{'export const price = 9;\nexport const plan = "pro";'}</CodeBlockContent>
        </CodeBlock>
        <Marker variant="separator">
          <MarkerContent>Today</MarkerContent>
        </Marker>
        <Questionnaire>
          <QuestionnaireProgress />
          <QuestionnaireItem name="days" multiple>
            <QuestionnaireTitle>Which days work?</QuestionnaireTitle>
            <QuestionnaireChoices>
              <QuestionnaireChoice value="thu">Thursday</QuestionnaireChoice>
              <QuestionnaireChoice value="fri">Friday</QuestionnaireChoice>
            </QuestionnaireChoices>
          </QuestionnaireItem>
          <QuestionnaireItem name="room">
            <QuestionnaireTitle>Which room?</QuestionnaireTitle>
            <QuestionnaireChoices>
              <QuestionnaireChoice value="a">Room A</QuestionnaireChoice>
              <QuestionnaireChoice value="b">Room B</QuestionnaireChoice>
            </QuestionnaireChoices>
          </QuestionnaireItem>
          <QuestionnaireActions>
            <QuestionnairePrevious />
            <QuestionnaireNext />
            <QuestionnaireSubmit />
          </QuestionnaireActions>
        </Questionnaire>
      </>
    ),
  },
];
