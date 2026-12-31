/** Gallery section for the shared card, list row, badge, and empty state (#29). */
import {
  ActionBar,
  Alert,
  AlertDescription,
  AlertTitle,
  AppLogo,
  Button,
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
} from "@duckbot/ui";
import { Bell, KeyRound, Plug } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import type { GallerySection } from "./frame";

function ListsDemo() {
  const [on, setOn] = useState(true);
  const [access, setAccess] = useState("ask");
  return (
    <>
      <SectionHeader title="One control at the end" count={5} />
      <ListCard>
        <ListRow media={<Icon as={Bell} />} title="No control" description="Only text" />
        <ListRow
          media={<AppLogo app="gmail" size={16} />}
          title="Chevron"
          value="3 of 4 on"
          chevron
          onSelect={() => undefined}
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
            <NativeSelect aria-label="Select" value={access} onValueChange={setAccess}>
              <NativeSelectOption value="ask">Ask</NativeSelectOption>
              <NativeSelectOption value="allow">Allow</NativeSelectOption>
            </NativeSelect>
          }
        />
      </ListCard>
      <ListCard>
        <ListRow title="Needs the User" value="Needs your Approval" valueTone="warning" />
        <ListRow title="Failed" value="Couldn’t connect" valueTone="destructive" />
      </ListCard>
      <View className="flex-row gap-2">
        <CountBadge count={2} />
        <CountBadge count={140} />
      </View>
      <Alert variant="warning">
        <AlertTitle>Warning</AlertTitle>
        <AlertDescription>Only the title is orange.</AlertDescription>
      </Alert>
      <DetailHeader media={<LogoTile app="gmail" name="Gmail" size={56} />} title="Gmail" description="Connected" />
      <DetailHeader
        layout="stacked"
        media={<LogoTile name="Linear" size={56} />}
        title="Linear"
        description="Not connected"
      />
      <InlineEmpty title="No match" description="Try another word." />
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
    </>
  );
}

export const listSections: GallerySection[] = [
  {
    id: "lists",
    title: "Cards, list rows, badges, empty states",
    render: () => <ListsDemo />,
    footer: (
      <ActionBar>
        <Button size="action" className="flex-1">
          Try in chat
        </Button>
      </ActionBar>
    ),
  },
];
