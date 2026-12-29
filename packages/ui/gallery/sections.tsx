import { Fields } from "./fields";
import { Lists } from "./lists";
import { SolidLayers } from "./solid-layers";
import { SwitchComparison } from "./switch-comparison";
import { Bell, Blocks, Check, KeyRound, Monitor, Plus, UserRound } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ActionDialog,
  ActivityLogRow,
  AgendaRow,
  AgendaSection,
  ApprovalCard,
  ApprovalResult,
  AppLogo,
  AuthCard,
  AuthEmailForm,
  Badge,
  BoardColumn,
  BotIdentity,
  BotMarkdown,
  BotPanel,
  BrandMark,
  BrandPanel,
  BrowserPermissionPrompt,
  Button,
  ButtonAction,
  ChatDivider,
  ChatMessage,
  ChatMessageFooter,
  type MessageAction,
  ChatTurn,
  Checkbox,
  ChoiceListCard,
  ChoiceSection,
  CodingAgentRun,
  Composer,
  type ComposerDictation,
  SpeechPlayer,
  type SpeechPlayerProps,
  ConnectionNotice,
  AppSidebar,
  DateRangePopover,
  DeskCard,
  DockedApproval,
  DockedQuestion,
  DreamingDiffCard,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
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
  Input,
  JumpButton,
  KeepAccountForm,
  LimitMeter,
  ListCard,
  ListSection,
  AttachmentTile,
  ChatPicture,
  ChatPictures,
  NotificationPreview,
  NowLine,
  PageHeader,
  PairingCode,
  Picker,
  PlanCard,
  Progress,
  RepliesDivider,
  ReplySummary,
  ResetPasswordForm,
  RunsChart,
  RequestSecretCard,
  RoundLimit,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  SettingsModal,
  Skeleton,
  Sources,
  Spinner,
  SuggestionChips,
  SurfaceOutput,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  TaskCard,
  TasksViewTabs,
  Textarea,
  ThreadPanel,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  TopBar,
  UsagePopoverBody,
  UsageRing,
  UsageRingButton,
  UserMenu,
  WeekStrip,
  WelcomeActions,
  WorkedTrace,
  type ApprovalStatus,
  type BotPanelView,
  type SettingsModalGroup,
  type TasksView,
} from "../src/index";
import { failedSteps, mentionItems, sidebarPinned, sidebarRecent, skillItems, steps, turn, week } from "./data";

const MESSAGE_ACTIONS: MessageAction[] = [
  { id: "copy", label: "Copy", places: ["bar", "touch", "selection"], shortcut: "c" },
  { id: "copy-part", label: "Copy this part", places: ["more"] },
  { id: "select-text", label: "Select text", places: ["touch"] },
  { id: "edit", label: "Edit", places: ["more", "touch"] },
];

export interface Section {
  id: string;
  title: string;
  render: () => ReactNode;
}

function Row({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {label ? <p className="text-sm text-muted-foreground">{label}</p> : null}
      <div className="flex flex-wrap items-start gap-4">{children}</div>
    </div>
  );
}

const W = "w-chat-column";
const bots = [
  { value: "all", label: "All bots" },
  { value: "cos", label: "Chief of Staff", character: "chief-of-staff" as const },
  { value: "research", label: "Research Bot", character: "research-bot" as const },
  { value: "code", label: "Code Bot", character: "code-bot" as const },
];
const types = [
  { value: "all", label: "All types" },
  { value: "needs-you", label: "Needs you" },
  { value: "done", label: "Done" },
];

function ApprovalDemo() {
  const [status, setStatus] = useState<ApprovalStatus>("pending");
  return (
    <div className={`${W} flex flex-col gap-2`}>
      <ApprovalCard
        title="Send reply to Dana Lee"
        description="Gmail · from you to dana@example.com"
        details={[
          { label: "Subject", value: "Re: Design review" },
          { label: "Body", value: "Thursday 14:00 works for me." },
        ]}
        status={status}
        onApprove={() => setStatus("approving")}
        onDeny={() => setStatus("denying")}
      />
      <Button variant="ghost" size="sm" className="self-start" onClick={() => setStatus("pending")}>
        Reset demo
      </Button>
    </div>
  );
}

const SETTINGS: SettingsModalGroup[] = [
  { label: "You", tabs: [{ value: "account", label: "Account", icon: <UserRound className="size-4" /> }] },
  {
    label: "Bots",
    tabs: [
      { value: "apps", label: "Apps", icon: <Blocks className="size-4" />, attention: "1 needs sign-in" },
      { value: "vault", label: "Vault", icon: <KeyRound className="size-4" />, status: "3 secrets" },
      { value: "computers", label: "Computers", icon: <Monitor className="size-4" /> },
    ],
  },
];

function SettingsDemo() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("vault");
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Open Settings
      </Button>
      <SettingsModal
        open={open}
        onOpenChange={setOpen}
        groups={SETTINGS}
        tab={tab}
        onTabChange={setTab}
        action={
          tab === "vault" ? { label: "Add secret" } : tab === "computers" ? { label: "Pair a Desktop" } : undefined
        }
      >
        <ListSection
          legend="Secrets"
          items={[
            {
              id: "a",
              title: "OpenAI key",
              description: "Used by Chief of Staff",
              actions: <Badge variant="secondary">In use</Badge>,
            },
            { id: "b", title: "Notion token", description: "Used by Research Bot" },
          ]}
        />
      </SettingsModal>
    </>
  );
}

function BotPanelDemo() {
  const [view, setView] = useState<BotPanelView>("profile");
  const [drill, setDrill] = useState(false);
  return (
    <div className="h-[600px] border border-dashed border-border">
      <BotPanel
        bot="Chief of Staff"
        character="chief-of-staff"
        view={view}
        onViewChange={setView}
        onClose={() => {}}
        drillIn={drill ? { title: "Models", onBack: () => setDrill(false) } : undefined}
      >
        {drill ? (
          <ListSection items={[{ id: "m", title: "Model", description: "Claude Sonnet 5.5" }]} />
        ) : (
          <ListSection
            items={[
              { id: "models", title: "Models", description: "Default models", onSelect: () => setDrill(true) },
              { id: "apps", title: "Apps", description: "Gmail, Google Calendar" },
            ]}
          />
        )}
      </BotPanel>
    </div>
  );
}

function TasksViewDemo() {
  const [view, setView] = useState<TasksView>("board");
  return <TasksViewTabs view={view} onViewChange={setView} />;
}

function DialogDemo() {
  const [open, setOpen] = useState<"form" | "delete" | null>(null);
  const [name, setName] = useState("Launch plan");
  const onOpenChange = (next: boolean) => (next ? undefined : setOpen(null));
  return (
    <>
      <Button variant="outline" onClick={() => setOpen("form")}>
        Rename
      </Button>
      <Button variant="outline" onClick={() => setOpen("delete")}>
        Delete
      </Button>
      <ActionDialog
        open={open === "form"}
        onOpenChange={onOpenChange}
        title="Rename chat"
        description="Only you see this name."
        primaryAction={{ label: "Save", disabled: !name, onAction: () => setOpen(null) }}
      >
        <Input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
      </ActionDialog>
      <ActionDialog
        danger
        open={open === "delete"}
        onOpenChange={onOpenChange}
        title="Delete Launch plan?"
        description="You can't undo it."
        primaryAction={{ label: "Delete", onAction: () => setOpen(null) }}
      />
    </>
  );
}

const VOICE_NOTE = "OpenAI gets your recording. Duck Bot does not store it.";
const NOTHING = () => {};
/** Speak to type (Figma 21.04 B51, B52, B54, B55). */
const DICTATIONS: ComposerDictation[] = [
  {
    state: "recording",
    note: VOICE_NOTE,
    startedAt: Date.now() - 12_000,
    level: () => Math.random(),
    onDone: NOTHING,
    onCancel: NOTHING,
  },
  { state: "writing", note: VOICE_NOTE, onCancel: NOTHING },
  {
    state: "line",
    icon: "alert",
    text: "Can’t write your words. The recording is kept on this device.",
    action: { label: "Try again", onAction: NOTHING },
    onCancel: NOTHING,
  },
  {
    state: "line",
    icon: "microphone",
    text: "Duck Bot can’t use the microphone",
    action: { label: "Open settings", onAction: NOTHING },
    onCancel: NOTHING,
  },
];

const POSITION = () => ({ at: 8, length: 21 });
/** Read aloud (Figma 21.03 B48, B49, B50). */
const PLAYERS: Pick<SpeechPlayerProps, "state" | "problem" | "onRetry" | "onChoose">[] = [
  { state: "loading" },
  { state: "playing" },
  { state: "paused" },
  { state: "failed", problem: "Can’t read this aloud right now.", onRetry: NOTHING },
  {
    state: "failed",
    problem: "OpenAI stopped its speech models on 6 January 2027. Choose an ElevenLabs model.",
    onChoose: NOTHING,
  },
];

export const sections: Section[] = [
  { id: "solid-layers", title: "Solid Layers", render: () => <SolidLayers /> },
  { id: "fields", title: "Fields and choices", render: () => <Fields /> },
  { id: "lists", title: "Cards, list rows, badges, empty states", render: () => <Lists /> },
  { id: "switch-comparison", title: "Switch comparison", render: () => <SwitchComparison /> },
  {
    id: "primitives",
    title: "Global primitives",
    render: () => (
      <TooltipProvider>
        <Row label="Button variants (Size default 32, sm 28)">
          <Button>Approve</Button>
          <Button variant="outline">Deny</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Delete</Button>
          <Button variant="link">Link</Button>
          <Button size="sm">Small</Button>
          <Button size="lg">Large</Button>
          <Button size="icon" aria-label="Add">
            <Plus />
          </Button>
          <Button disabled>Disabled</Button>
        </Row>
        <Row label="Button Loading: never narrower than at rest">
          {(["default", "outline", "secondary", "ghost", "destructive"] as const).map((variant) => (
            <div key={variant} className="flex flex-col items-start gap-2">
              <Button variant={variant} loadingLabel="Connecting…">
                Connect
              </Button>
              <Button variant={variant} loading loadingLabel="Connecting…">
                Connect
              </Button>
              <Button variant={variant} disabled>
                Connect
              </Button>
            </div>
          ))}
          <Button size="sm" variant="outline" loading loadingLabel="Saving…">
            Save
          </Button>
          <Button size="icon" loading loadingLabel="Adding…" aria-label="Add">
            <Plus />
          </Button>
        </Row>
        <Row label="Button / Action (44): Primary, Secondary, Danger">
          <div className="grid w-[640px] grid-cols-3 gap-3">
            {(["primary", "secondary", "danger"] as const).map((tone) => (
              <Fragment key={tone}>
                <ButtonAction tone={tone}>Save</ButtonAction>
                <ButtonAction tone={tone} loading loadingLabel="Saving…">
                  Save
                </ButtonAction>
                <ButtonAction tone={tone} disabled>
                  Save
                </ButtonAction>
              </Fragment>
            ))}
          </div>
        </Row>
        <Row label="Badge">
          <Badge>Default</Badge>
          <Badge variant="secondary">Expired</Badge>
          <Badge variant="outline">figma.com</Badge>
          <Badge variant="destructive">Failed</Badge>
        </Row>
        <Row label="Inputs">
          <Input className="w-64" placeholder="name@email.com" />
          <Input className="w-64" aria-invalid placeholder="Invalid" />
          <Textarea className="w-64" placeholder="Textarea" />
          <Select defaultValue="a">
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="a">Markdown</SelectItem>
              <SelectItem value="b">JSON</SelectItem>
            </SelectContent>
          </Select>
          <Switch defaultChecked aria-label="Switch" />
          <Checkbox defaultChecked aria-label="Checkbox" />
        </Row>
        <Row label="Dialog / Action (a drawer in a narrow window)">
          <DialogDemo />
        </Row>
        <Row label="Tabs, menus, tooltip, toast">
          <Tabs defaultValue="profile">
            <TabsList>
              <TabsTrigger value="profile">Profile</TabsTrigger>
              <TabsTrigger value="policy">Policy</TabsTrigger>
              <TabsTrigger value="memory">Memory</TabsTrigger>
            </TabsList>
          </Tabs>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline">Menu</Button>} />
            <DropdownMenuContent className="w-popover">
              <DropdownMenuItem>
                <Check /> Mark all read
              </DropdownMenuItem>
              <DropdownMenuItem>
                <Bell /> Notifications
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip>
            <TooltipTrigger render={<Button variant="outline">Tooltip</Button>} />
            <TooltipContent>Desk</TooltipContent>
          </Tooltip>
          <Button
            variant="outline"
            onClick={() => toast("Secret saved", { description: "Only your Bots can use it." })}
          >
            Toast
          </Button>
        </Row>
        <Row label="Feedback">
          <Spinner />
          <Progress value={60} className="w-40" />
          <Skeleton className="h-4 w-40" />
          <Separator className="w-40" />
        </Row>
      </TooltipProvider>
    ),
  },
  {
    id: "brand",
    title: "Brand: Duck Avatar, App Logo, Brand Mark",
    render: () => (
      <>
        <Row label="Duck Avatar 48 / 36 / 16 and Pair">
          <DuckAvatar character="chief-of-staff" />
          <DuckAvatar character="research-bot" />
          <DuckAvatar character="code-bot" />
          <DuckAvatar character="chief-of-staff" size={36} />
          <DuckAvatar character="code-bot" size={16} />
          <DuckAvatarPair characters={["research-bot", "code-bot"]} size={48} />
        </Row>
        <Row label="App logos">
          {(
            [
              "anthropic",
              "antigravity",
              "claude",
              "claude-code",
              "codex",
              "gemini",
              "github",
              "gmail",
              "google",
              "google-calendar",
              "linear",
              "notion",
              "openai",
              "openrouter",
              "elevenlabs",
              "slack",
            ] as const
          ).map((app) => (
            <AppLogo key={app} app={app} size={24} label={app} />
          ))}
        </Row>
        <Row label="Brand Mark">
          <BrandMark size={32} />
          <BrandMark size={48} />
        </Row>
      </>
    ),
  },
  {
    id: "shell",
    title: "Shell: Sidebar, Top Bar, Usage, User Menu",
    render: () => (
      <TooltipProvider>
        <Row>
          <div className="flex h-[700px] border border-border">
            <AppSidebar
              active="chats"
              deskCount={3}
              usage={
                <UsageRingButton
                  ringLimits={[0.3, 0.7]}
                  botLines={["Chief of Staff · 40 of 50 Runs today"]}
                  codingAgents={{
                    desktopName: "MacBook Pro",
                    agentName: "Claude Code",
                    checked: "Checked 10:12",
                    limits: [
                      { label: "5-hour limit", used: 0.3, resets: "Resets 13:00" },
                      { label: "Weekly limit", used: 0.7, resets: "Resets Mon" },
                    ],
                  }}
                />
              }
              user={<UserMenu name="Alex Adams" email="alex@example.com" initials="AA" />}
              pinned={[{ ...sidebarPinned, active: true }]}
              recent={sidebarRecent}
            />
          </div>
          <div className="flex flex-col gap-6">
            <div className="w-[1120px] border border-border">
              <TopBar
                identity={{
                  name: "Quarterly finance reporter for the whole team",
                  characters: ["chief-of-staff"],
                  detail: "Gemini 3 Pro · Backup",
                  logo: "gemini",
                  onSelect: () => {},
                }}
                onWork={() => {}}
                onMore={() => {}}
              />
            </div>
            <BotIdentity name="Launch team" characters={["research-bot", "code-bot"]} detail="3 Bots" />
            <BotIdentity name="pricing-desk" />
            <Row label="Limit Meter: left, may run out, reached, reset">
              <ListCard className="w-[602px]">
                <LimitMeter name="5-hour" label="5-hour limit" left={67} evenLeft={56} detail="Resets 13:00" />
                <LimitMeter
                  name="Weekly"
                  label="Weekly limit"
                  left={34}
                  evenLeft={71}
                  detail="Resets Monday"
                  warning="May run out Saturday"
                />
                <LimitMeter name="5-hour" label="5-hour limit" left={0} evenLeft={40} detail="Resets 13:00" />
                <LimitMeter name="Weekly" label="Weekly limit" left={null} detail="Waiting for next check" />
              </ListCard>
            </Row>
            <Row label="Runs chart: 7 days, 30 days">
              {[7, 30].map((days) => (
                <RunsChart
                  key={days}
                  className="w-[602px]"
                  total="69 runs"
                  period={`in the last ${days} days`}
                  bars={Array.from({ length: days }, (_, i) => {
                    const left = days - 1 - i;
                    const value = [12, 16, 14, 3, 0, 12, 8][left % 7]!;
                    const label = left === 0 ? "Today" : days === 7 ? "Mon" : left % 7 === 0 ? "7 Dec" : null;
                    return { id: String(i), label, value, description: `${left} days ago: ${value} runs` };
                  })}
                />
              ))}
            </Row>
            <Row label="Usage Ring + popover body">
              <UsageRing limits={[0.3, 0.7]} />
              <UsageRing limits={[0.95]} />
              <div className="w-popover rounded-surface border border-border p-4">
                <UsagePopoverBody
                  botLines={["Chief of Staff · 40 of 50 Runs today", "Research Bot · 4 of 20 Runs today"]}
                />
              </div>
            </Row>
          </div>
        </Row>
      </TooltipProvider>
    ),
  },
  {
    id: "chat-messages",
    title: "Chat: messages, footer, attachments, dividers",
    render: () => (
      <div className={`${W} flex flex-col gap-6`}>
        <ChatTurn>
          <ChatMessage sender="user" text="Can you move the design review with Dana?" actions={MESSAGE_ACTIONS} />
        </ChatTurn>
        <ChatTurn>
          <WorkedTrace {...turn.trace!} />
          <ChatMessage sender="bot">
            <BotMarkdown>{turn.messages[0]!.text}</BotMarkdown>
          </ChatMessage>
          <Sources
            sources={[
              { id: "1", label: "figma.com", kind: "web" },
              { id: "2", label: "Finance notes", kind: "doc" },
              { id: "3", label: "stripe.com", kind: "web" },
              { id: "4", label: "linear.app", kind: "web" },
            ]}
          />
        </ChatTurn>
        <ChatTurn>
          <ChatMessage sender="bot" streaming>
            <BotMarkdown streaming>{"Checking the **calendar** now and drafting a"}</BotMarkdown>
          </ChatMessage>
        </ChatTurn>
        <ChatMessageFooter type="waiting" />
        <ChatMessage
          sender="bot"
          header={{ name: "Research Bot", character: "research-bot", meta: "10:40" }}
          text="Three new sources on pricing."
        />
        <Row label="Attachments">
          <AttachmentTile attachment={{ id: "a", kind: "file", name: "Q4-plan.pdf", meta: "PDF · 2 MB" }} />
          <AttachmentTile attachment={{ id: "b", kind: "file", name: "notes.md", state: "uploading", progress: 62 }} />
          <AttachmentTile attachment={{ id: "w", kind: "file", name: "plan.csv", state: "waiting" }} />
          <AttachmentTile attachment={{ id: "l", kind: "image", name: "photo.png", state: "loading" }} />
          <AttachmentTile attachment={{ id: "c", kind: "file", name: "big.zip", state: "error" }} onRemove={() => {}} />
          <AttachmentTile attachment={{ id: "d", kind: "file", name: "renewal.pdf", state: "missing" }} />
          <AttachmentTile attachment={{ id: "e", kind: "file", name: "log.txt", state: "partial" }} />
        </Row>
        <Row label="Made pictures">
          <ChatPicture
            name="Picture"
            width={3}
            height={2}
            doing="Making the image…"
            note="OpenAI gets your description."
          />
          <ChatPictures>
            {["Picture 1", "Picture 2"].map((name) => (
              <ChatPicture
                key={name}
                name={name}
                width={3}
                height={2}
                small
                lost="Not available"
                note="Made with OpenAI"
                onDownload={NOTHING}
                onCopy={NOTHING}
                onAgain={NOTHING}
              />
            ))}
          </ChatPictures>
        </Row>
        <ChatDivider kind="new" label="New since you left" />
        <ChatDivider kind="system" label="Research Bot joined" />
        <RepliesDivider label="2 replies" />
        <ReplySummary characters={["research-bot", "code-bot"]} replies="2 replies" lastReply="Last reply 10:40" />
        <ConnectionNotice />
        <Row>
          <JumpButton />
        </Row>
        <SuggestionChips suggestions={["Draft the reply", "Show my week", "Find a time with Sam"]} />
        <GroupBar
          characters={["chief-of-staff", "research-bot"]}
          members="Chief of Staff, Research Bot"
          round="Round 2 of 6"
        />
      </div>
    ),
  },
  {
    id: "worked-trace",
    title: "Worked Trace: Working, Done, Expanded, Stopped, Failed, Advanced",
    render: () => (
      <div className={`${W} flex flex-col gap-6`}>
        <WorkedTrace
          state="working"
          elapsedMs={12_000}
          steps={[{ id: "w", label: "Checking Gmail", status: "running" }]}
        />
        <WorkedTrace state="done" elapsedMs={72_000} steps={steps} />
        <WorkedTrace state="done" elapsedMs={72_000} steps={steps} defaultOpen />
        <WorkedTrace state="stopped" elapsedMs={40_000} steps={steps.slice(0, 2)} />
        <WorkedTrace state="failed" elapsedMs={30_000} steps={failedSteps} />
        <WorkedTrace
          state="done"
          mode="advanced"
          defaultOpen
          elapsedMs={72_000}
          steps={steps}
          thinkingAfter="Dana prefers afternoons, so suggest Thursday."
        />
        <WorkedTrace
          state="working"
          elapsedMs={30_000}
          actor={{ kind: "bot", name: "Research Bot", character: "research-bot" }}
          steps={[{ id: "d", label: "Reading 3 sources", status: "running" }]}
        />
      </div>
    ),
  },
  {
    id: "chat-cards",
    title: "Chat cards: Plan, Error, Model Error, Round Limit, Choice List, Form, Docked Question",
    render: () => (
      <div className={`${W} flex flex-col gap-6`}>
        <PlanCard
          title="Unsubscribe from newsletters you never open"
          description="Here is my plan. Nothing changes until you say go."
          steps={[
            "Find newsletters you have not opened in 90 days",
            "Show you the list",
            "Unsubscribe from the ones you keep ticked",
          ]}
        />
        <ErrorCard title="Couldn't finish" description="Notion didn't answer. Nothing was changed." />
        <RoundLimit />
        <ChoiceListCard
          title="Which calendar?"
          choices={[
            { id: "work", label: "Work", description: "alex@company.com" },
            { id: "home", label: "Home" },
          ]}
          value="work"
          primaryAction={{ label: "Continue" }}
          secondaryAction={{ label: "Skip" }}
        />
        <FormCard
          title="Add Dana's details"
          fields={[
            { id: "name", label: "Name", value: "Dana Lee" },
            { id: "email", label: "Email", value: "dana@", error: "Enter a full email address." },
          ]}
          primaryAction={{ label: "Save" }}
          secondaryAction={{ label: "Cancel" }}
        />
        <DockedQuestion
          meta="Question · 1 of 2"
          question="When should I send the weekly digest?"
          choices={[
            { id: "mon", label: "Monday morning" },
            { id: "fri", label: "Friday afternoon" },
          ]}
          value={["mon"]}
        />
      </div>
    ),
  },
  {
    id: "trust",
    title: "Trust: Approval, Request Secret, Email",
    render: () => (
      <div className={`${W} flex flex-col gap-6`}>
        <ApprovalDemo />
        <ApprovalCard title="Send reply to Dana Lee" description="Gmail" status="denying" />
        <ApprovalCard title="Reply to Dana Lee" description="Gmail" status="expired" />
        <ApprovalResult result="approved" />
        <ApprovalResult result="denied" />
        <DockedApproval
          meta="1 of 2"
          title="Send reply to Dana Lee"
          description="Gmail · dana@example.com"
          onApprove={() => {}}
        />
        <RequestSecretCard title="Notion key needed" host="api.notion.com" onCancel={() => {}} />
        <RequestSecretCard
          title="Connect Workers AI"
          host="api.cloudflare.com"
          placeholder="API token"
          extraField={{ label: "Account ID" }}
          check={(value, extra) => ({
            ...(value ? {} : { value: "Paste the API token." }),
            ...(extra ? {} : { extra: "Enter the 32-character account ID." }),
          })}
          onCancel={() => {}}
        />
        <RequestSecretCard title="Notion key needed" status="saved" />
        <RequestSecretCard
          title="Notion key needed"
          status="error"
          message="That key didn't work. Check it and try again."
        />
        <EmailCard
          meta="Chief of Staff · Gmail · 09:12"
          subject="Re: Design review"
          route="To dana@example.com"
          preview="Thursday 14:00 works for me. See you then."
        />
        <EmailSendPreview
          title="Send this email?"
          description="Gmail · from alex@example.com"
          to="dana@example.com"
          subject="Re: Design review"
          body="Thursday 14:00 works for me. See you then."
          state="preview"
        />
        <EmailSendPreview
          title="Send this email?"
          description="Gmail"
          to="dana@example.com"
          subject="Re: Design review"
          body="Thursday 14:00 works for me."
          state="limit"
        />
      </div>
    ),
  },
  {
    id: "composer",
    title: "Composer: idle, running, attachments, picker",
    render: () => (
      <div className={`${W} flex flex-col gap-8 pt-48`}>
        <Composer
          placeholder="Message Chief of Staff"
          mentionItems={mentionItems}
          skillItems={skillItems}
          onAttach={() => {}}
          onMic={() => {}}
        />
        <Composer state="running" defaultValue="Also check **Sam's** calendar" onStop={() => {}} />
        <Composer
          attachments={[
            { id: "a", kind: "file", name: "Q4-plan.pdf", meta: "PDF · 2 MB" },
            { id: "b", kind: "file", name: "notes.md", state: "uploading" },
          ]}
          onRemoveAttachment={() => {}}
          onAttach={() => {}}
        />
        <Composer
          defaultValue="Does the plan match?"
          attachments={[{ id: "c", kind: "file", name: "plan.pdf", state: "uploading", progress: 62 }]}
          sending={{ progress: 62 }}
        />
        <Picker items={mentionItems} activeIndex={1} onPick={() => {}} />
        {DICTATIONS.map((dictation, i) => (
          <Composer key={i} dictation={dictation} />
        ))}
        {PLAYERS.map((player) => (
          <SpeechPlayer
            key={player.problem ?? player.state}
            {...player}
            note={player.onChoose ? undefined : "OpenAI gets the text of this reply."}
            position={POSITION}
            speed={1}
            onToggle={NOTHING}
            onSpeed={NOTHING}
            onClose={NOTHING}
          />
        ))}
      </div>
    ),
  },
  {
    id: "desk",
    title: "Desk: Page Header, Filter Bar, Desk Card kinds",
    render: () => (
      <div className={`${W} flex flex-col gap-4`}>
        <PageHeader
          title="Desk"
          description="What your Bots finished and what needs you."
          actions={
            <Button variant="outline" size="sm">
              <Check /> Mark all read
            </Button>
          }
        />
        <FilterMenu
          label="Filter Desk"
          groups={[
            { label: "Bot", options: bots, value: "all", onValueChange: () => {} },
            { label: "Type", options: types, value: "all", onValueChange: () => {} },
          ]}
        />
        <GroupHeader label="Needs you" count={3} size="lg" />
        <DeskCard
          kind="needs-you"
          bot="Chief of Staff"
          character="chief-of-staff"
          source="Morning brief · 08:02"
          title="3 meetings today, 2 emails need a reply"
          body="Stand-up at 09:30, design review at 13:00 and a call with Dana at 16:00. Dana and Sam are waiting on you."
        />
        <DeskCard
          kind="usage"
          bot="Chief of Staff"
          character="chief-of-staff"
          source="Usage · Checked 10:12"
          title="Chief of Staff used 40 of 50 Runs today"
          body="It stops at 50 Runs and starts again at midnight."
        />
        <DeskCard
          kind="proposal"
          bot="Chief of Staff"
          character="chief-of-staff"
          source="Dreaming · 03:00"
          title="Update your profile?"
          field="Work hours"
          change={{ from: "09:00–17:00", to: "08:00–16:00" }}
          body="You started at 08:00 on 4 of the last 5 days."
        />
        <GroupHeader label="Done while you were away" size="lg" />
        <DeskCard
          kind="done"
          bot="Chief of Staff"
          character="chief-of-staff"
          source="Morning brief · 08:02"
          title="3 meetings today, 2 emails need a reply"
          body="Stand-up at 09:30, design review at 13:00 and a call with Dana at 16:00."
        />
        <DeskCard
          kind="expired"
          bot="Chief of Staff"
          character="chief-of-staff"
          source="Gmail · Expired 09:12"
          title="Reply to Dana Lee"
          body="No answer in 24 hours, so nothing was sent."
        />
        <DeskCard
          viewport="mobile"
          kind="needs-you"
          bot="Chief of Staff"
          character="chief-of-staff"
          source="Morning brief · 08:02"
          title="3 meetings today, 2 emails need a reply"
          body="Stand-up at 09:30, design review at 13:00 and a call with Dana at 16:00."
        />
      </div>
    ),
  },
  {
    id: "routines",
    title: "Routines: Week Strip, Agenda Row, Now Line, Date Range",
    render: () => (
      <div className={`${W} flex flex-col gap-4`}>
        <WeekStrip
          days={week}
          rangeLabel="7 – 13 Dec 2026"
          selectedDate="2026-12-08"
          rangePopover={<DateRangePopover from={new Date(2026, 11, 7)} to={new Date(2026, 11, 13)} />}
        />
        <AgendaSection label="Today" meta="Tue 8 Dec">
          <AgendaRow
            time="08:00"
            title="Morning brief"
            bot="Chief of Staff"
            character="chief-of-staff"
            detail="Every weekday · Done 08:02"
            state="done"
          />
          <NowLine label="Now 10:30" />
          <AgendaRow
            time="14:00"
            title="Repo watcher"
            bot="Code Bot"
            character="code-bot"
            detail="Every day · Only wakes on changes"
          />
        </AgendaSection>
        <div className="w-popover rounded-surface border border-border p-3 shadow-md">
          <DateRangePopover from={new Date(2026, 11, 7)} to={new Date(2026, 11, 13)} />
        </div>
      </div>
    ),
  },
  {
    id: "tasks",
    title: "Tasks: Toolbar, Board Column, Task Card",
    render: () => (
      <div className="flex flex-col gap-4">
        <TasksViewDemo />
        <div className="flex gap-4">
          <BoardColumn label="To do" count={2}>
            <TaskCard title="Draft launch post" detail="From you" bot="Chief of Staff" character="chief-of-staff" />
            <TaskCard title="Compare pricing pages" bot="Research Bot" character="research-bot" />
            <TaskCard
              title="Renew domain"
              attention="Needs your Approval"
              bot="Chief of Staff"
              character="chief-of-staff"
            />
          </BoardColumn>
          <BoardColumn label="Done" count={1}>
            <TaskCard
              title="Fix flaky auth test"
              detail="From Code Bot"
              bot="Code Bot"
              character="code-bot"
              state="done"
            />
          </BoardColumn>
        </div>
      </div>
    ),
  },
  {
    id: "memory-page",
    title: "Memory, Page blocks, Run, Computer",
    render: () => (
      <div className={`${W} flex flex-col gap-6`}>
        <ListCard>
          <ActivityLogRow
            kind="approval"
            time="09:12"
            title="Asked to send a reply to Dana Lee"
            detail="Needs your Approval"
            waiting
          />
          <ActivityLogRow kind="routine" time="08:02" title="Morning brief" detail="Routine Run · sent to Desk" />
          <ActivityLogRow kind="dreaming" time="03:00" title="Dreaming" detail="3 changes to long-term memory" />
        </ListCard>
        <DreamingDiffCard
          changes={[
            { id: "1", kind: "added", text: "Prefers meetings after 13:00" },
            { id: "2", kind: "updated", text: "Works 08:00–16:00" },
            { id: "3", kind: "removed", text: "Old phone number" },
          ]}
        />
        <ExportFormat />
        <ChoiceSection
          legend="Catch-up for Missed Runs"
          value="once"
          options={[
            { value: "once", title: "Run once", description: "Catch up with one Run when the Desktop wakes." },
            { value: "skip", title: "Skip", description: "Wait for the next time." },
          ]}
        />
        <ListSection
          legend="Bots and groups"
          items={[
            {
              id: "a",
              title: "Chief of Staff",
              description: "Asks before making changes",
              media: <DuckAvatar character="chief-of-staff" size={32} />,
              actions: <Switch defaultChecked aria-label="On" />,
            },
            {
              id: "b",
              title: "Research Bot",
              description: "Reads only",
              media: <DuckAvatar character="research-bot" size={32} />,
            },
          ]}
        />
        <CodingAgentRun
          agent={{ name: "Claude Code", logo: "claude-code" }}
          state="working"
          elapsedMs={64_000}
          place="MacBook Pro · ~/Code/duckbot"
          steps={[{ id: "1", label: "Re-running tests", status: "running" }]}
          file="src/auth/session.ts"
          diff={[
            { kind: "context", text: "export function refresh(session: Session) {" },
            { kind: "removed", text: "  return fetch(url);" },
            { kind: "added", text: "  return fetch(url, { signal });" },
            { kind: "context", text: "}" },
          ]}
          onOpenRun={() => {}}
        />
        <SurfaceOutput
          metrics={[
            { label: "Open PRs", value: "6" },
            { label: "Needs review", value: "3" },
            { label: "Avg. cycle", value: "14h" },
          ]}
          items={[
            { id: "128", label: "PR #128 · Auth bridge reconnect", badge: "Review" },
            { id: "124", label: "PR #124 · Vault proxy redaction" },
            { id: "119", label: "PR #119 · Dreaming clock tests" },
          ]}
          secondaryAction={{ label: "Open GitHub" }}
          primaryAction={{ label: "Review #128" }}
        />
        <PairingCode />
        <PairingCode value="ABC123" invalid error="That code expired. Get a new one on your Desktop." />
      </div>
    ),
  },
  {
    id: "panels",
    title: "Panels: Settings Modal, Bot Panel, Thread Panel",
    render: () => (
      <Row>
        <SettingsDemo />
        <BotPanelDemo />
        <div className="h-[600px] border border-dashed border-border">
          <ThreadPanel channel="#pricing-desk" onClose={() => {}} composer={<Composer placeholder="Reply…" />}>
            <ChatMessage
              sender="bot"
              header={{ name: "Research Bot", character: "research-bot", meta: "10:32" }}
              text="Stripe raised prices for Billing."
              viewport="mobile"
            />
            <RepliesDivider label="2 replies" />
            <ChatMessage
              sender="bot"
              header={{ name: "Chief of Staff", character: "chief-of-staff", meta: "10:40" }}
              text="Noted for Friday's review."
              viewport="mobile"
            />
          </ThreadPanel>
        </div>
      </Row>
    ),
  },
  {
    id: "auth",
    title: "Auth: Brand Panel, Sign in, Sign up, mobile",
    render: () => (
      <>
        <Row>
          <div className="h-[560px] w-[460px]">
            <BrandPanel viewport="desktop" />
          </div>
          <AuthCard mode="sign-in" onGoogle={() => {}} onGitHub={() => {}} onSubmit={() => {}} onSwitch={() => {}} />
          <AuthCard
            mode="sign-up"
            onGoogle={() => {}}
            onGitHub={() => {}}
            onSubmit={() => {}}
            onSwitch={() => {}}
            fieldErrors={{ email: "That email already has an account." }}
          />
        </Row>
        <Row>
          <div className="h-[600px] w-[390px]">
            <BrandPanel viewport="mobile" />
          </div>
          <div className="w-[390px] border border-border">
            <WelcomeActions onGoogle={() => {}} onGitHub={() => {}} onEmail={() => {}} />
            <AuthEmailForm mode="sign-in" onSubmit={() => {}} onSwitch={() => {}} onForgot={() => {}} />
          </div>
        </Row>
        <Row>
          {(["request", "sent", "new-password", "expired"] as const).map((view) => (
            <ResetPasswordForm key={view} view={view} email="name@email.com" onSubmit={() => {}} onBack={() => {}} />
          ))}
          {[false, true].map((ended) => (
            <KeepAccountForm
              key={String(ended)}
              date="31 December"
              ended={ended}
              onKeep={() => {}}
              onLogOut={() => {}}
            />
          ))}
        </Row>
      </>
    ),
  },
  {
    id: "notifications",
    title: "Notifications and browser prompt",
    render: () => (
      <Row>
        <NotificationPreview
          surface="mobile-push"
          kind="approval-needed"
          bot="Chief of Staff"
          character="chief-of-staff"
          body="Send the M2 summary to the team?"
        />
        <NotificationPreview
          surface="web-push"
          kind="secret-needed"
          bot="Research Bot"
          character="research-bot"
          body="Needs a Secret for Notion"
        />
        <NotificationPreview
          surface="web-push"
          kind="missed-run"
          bot="Code Bot"
          character="code-bot"
          body="Missed Run · Desktop was offline"
        />
        <NotificationPreview
          surface="desktop-native"
          kind="approval-needed"
          bot="Chief of Staff"
          character="chief-of-staff"
          body="Send the M2 summary to the team?"
        />
        <NotificationPreview
          surface="desktop-native-phase-2"
          kind="run-started"
          bot="Code Bot"
          character="code-bot"
          body="Started Nightly tests on this Desktop"
        />
        <BrowserPermissionPrompt />
      </Row>
    ),
  },
];
