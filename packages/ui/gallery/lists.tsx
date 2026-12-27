import { Bell, KeyRound, Plug, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  ActionBar,
  Alert,
  AlertDescription,
  AlertTitle,
  AppLogo,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CountBadge,
  DetailHeader,
  Icon,
  InlineEmpty,
  ListCard,
  ListRow,
  LogoTile,
  NativeSelect,
  NativeSelectOption,
  SectionHeader,
  Switch,
} from "../src/index";

function Group({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <SectionHeader title={title} count={count} />
      {children}
    </section>
  );
}

/** Card, List Row, Badge, and empty states: each variant one time (#29). */
export function Lists() {
  const [on, setOn] = useState(true);
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <Group title="One control at the end" count={5}>
        <ListCard>
          <ListRow media={<Icon as={Bell} />} title="No control" description="Only text" />
          <ListRow
            media={<AppLogo app="gmail" size={16} />}
            title="Chevron"
            value="3 of 4 on"
            chevron
            onSelect={() => {}}
          />
          <ListRow title="Switch" actions={<Switch aria-label="Switch" checked={on} onCheckedChange={setOn} />} />
          <ListRow
            media={<Icon as={KeyRound} />}
            title="Button"
            description="Used by Research Bot"
            actions={
              <Button size="sm" variant="outline">
                Update
              </Button>
            }
          />
          <ListRow
            title="Select"
            actions={
              <NativeSelect aria-label="Select" defaultValue="ask">
                <NativeSelectOption value="ask">Ask</NativeSelectOption>
                <NativeSelectOption value="allow">Allow</NativeSelectOption>
              </NativeSelect>
            }
          />
        </ListCard>
      </Group>
      <Group title="Values">
        <ListCard>
          <ListRow title="Quiet" value="Connected" />
          <ListRow title="Needs the User" value="Needs your Approval" valueTone="warning" />
          <ListRow title="Failed" value="Couldn’t connect" valueTone="destructive" />
          <ListRow
            title="A long title that does not fit in one line of a small card"
            description="A long description that also goes to a second line, because the card is narrow."
            value="Yesterday"
            chevron
            onSelect={() => {}}
          />
        </ListCard>
        <div className="flex items-center gap-2">
          <CountBadge count={2} />
          <CountBadge count={140} />
          <Badge>Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="outline">Outline</Badge>
        </div>
      </Group>
      <Group title="Card and Alert">
        <Card>
          <CardHeader>
            <CardTitle>Card</CardTitle>
          </CardHeader>
          <CardContent>One thin line and a small shadow.</CardContent>
        </Card>
        <Alert>
          <AlertTitle>Alert</AlertTitle>
          <AlertDescription>Neutral information.</AlertDescription>
        </Alert>
        <Alert variant="warning">
          <AlertTitle>Warning</AlertTitle>
          <AlertDescription>Only the title is orange.</AlertDescription>
        </Alert>
        <Alert variant="destructive">
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>Only the title is red.</AlertDescription>
        </Alert>
      </Group>
      <Group title="Details page">
        <DetailHeader
          media={<LogoTile app="gmail" name="Gmail" />}
          title="Gmail"
          description="Connected"
          action={
            <Button size="sm" variant="outline">
              Manage
            </Button>
          }
        />
        <DetailHeader
          layout="stacked"
          media={<LogoTile name="Linear" size={56} />}
          title="Linear"
          description="Not connected"
        />
        <ActionBar>
          <Button className="h-11 flex-1">Try in chat</Button>
          <Button aria-label="Add" size="icon" variant="outline" className="size-11">
            <Icon as={Plus} />
          </Button>
        </ActionBar>
      </Group>
      <Group title="Empty states">
        <InlineEmpty title="No Tasks yet" />
        <InlineEmpty title="No match" description="Try another word." icon={<Icon as={Plug} className="size-6" />} />
        <InlineEmpty
          title="Couldn’t load Apps"
          description="Check your connection."
          icon={<Icon as={Plug} className="size-6" />}
          tile
        >
          <Button size="sm" variant="outline">
            Try again
          </Button>
        </InlineEmpty>
      </Group>
    </div>
  );
}
