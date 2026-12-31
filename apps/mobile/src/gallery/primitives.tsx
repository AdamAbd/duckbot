/** Gallery sections for the shadcn primitives (packages/ui/src/components/ui). */
import {
  ActionDialog,
  Alert,
  AlertDescription,
  AlertTitle,
  Avatar,
  AvatarFallback,
  Badge,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  ButtonAction,
  ButtonGroup,
  Calendar,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Kbd,
  Label,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Progress,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Skeleton,
  Spinner,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Toggle,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  ThemePicker,
  NotificationPicker,
  type NotificationPickerValue,
  type ThemeValue,
} from "@duckbot/ui";
import { toast } from "../../../../packages/ui/src/lib/rn-toast";
import { Bold, Italic, Plus } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";
import { Block, type GallerySection } from "./frame";

function LoadingDemo() {
  const [loading, setLoading] = useState(false);
  return (
    <Button
      loading={loading}
      loadingLabel="Connecting…"
      onPress={() => {
        setLoading(true);
        setTimeout(() => setLoading(false), 6000);
      }}
    >
      Connect
    </Button>
  );
}

function ActionDialogDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onPress={() => setOpen(true)}>
        Dialog / Action
      </Button>
      <ActionDialog
        danger
        open={open}
        onOpenChange={setOpen}
        title="Delete account?"
        description="Removes all Bots and data."
        primaryAction={{ label: "Delete", onAction: () => setOpen(false) }}
      />
    </>
  );
}

/** Focus and press are live: touch a control. */
function FieldStates() {
  return (
    <>
      <Block label="Input Group, Combobox">
        <InputGroup>
          <InputGroupInput placeholder="Search chats" />
          <InputGroupAddon align="inline-end">12 results</InputGroupAddon>
        </InputGroup>
        <InputGroup>
          <InputGroupInput defaultValue="Invalid" aria-invalid />
        </InputGroup>
        <InputGroup>
          <InputGroupInput placeholder="Disabled" disabled />
        </InputGroup>
        <Combobox items={["English", "Indonesian"]}>
          <ComboboxInput placeholder="Language" />
          <ComboboxContent>
            <ComboboxList>
              <ComboboxItem value="English">English</ComboboxItem>
              <ComboboxItem value="Indonesian">Indonesian</ComboboxItem>
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </Block>
      <Block label="Invalid">
        <Textarea defaultValue="Invalid" aria-invalid />
        <Combobox>
          <ComboboxInput placeholder="Combobox" aria-invalid />
        </Combobox>
        <View className="flex-row gap-6">
          <Checkbox aria-label="Invalid" aria-invalid />
          <RadioGroup>
            <RadioGroupItem value="a" aria-label="Invalid" aria-invalid />
          </RadioGroup>
        </View>
      </Block>
      <Block label="Disabled">
        <Input placeholder="Input" disabled />
        <Textarea placeholder="Textarea" disabled />
        <Combobox>
          <ComboboxInput placeholder="Combobox" disabled />
        </Combobox>
        <View className="flex-row items-center gap-6">
          <Switch disabled />
          <Switch checked disabled />
          <Checkbox disabled />
          <Checkbox checked disabled />
          <RadioGroup value="a" className="flex-row gap-4" disabled>
            <RadioGroupItem value="a" disabled />
            <RadioGroupItem value="b" disabled />
          </RadioGroup>
          <Toggle aria-label="Bold" disabled>
            <Bold />
          </Toggle>
        </View>
      </Block>
      <Block label="Tabs on one page">
        <ToggleGroup type="single" variant="track" size="sm" defaultValue="simple">
          <ToggleGroupItem value="simple">Simple</ToggleGroupItem>
          <ToggleGroupItem value="custom">Custom</ToggleGroupItem>
        </ToggleGroup>
        <Button variant="secondary" size="sm" aria-pressed>
          Active filter
        </Button>
      </Block>
    </>
  );
}

function Controls() {
  const [on, setOn] = useState(true);
  const [checked, setChecked] = useState(true);
  const [radio, setRadio] = useState("a");
  const [theme, setTheme] = useState<ThemeValue>("system");
  const [hear, setHear] = useState<NotificationPickerValue>("needs-you");
  return (
    <>
      <Block label="Switch, Checkbox, Radio">
        <View className="min-h-12 flex-row items-center gap-8">
          <Switch aria-label="Notifications" checked={on} onCheckedChange={setOn} />
          <Checkbox aria-label="Use default" checked={checked} onCheckedChange={(v: boolean) => setChecked(v)} />
          <RadioGroup value={radio} onValueChange={setRadio} className="min-h-12 flex-row items-center gap-8">
            <RadioGroupItem aria-label="First" value="a" />
            <RadioGroupItem aria-label="Second" value="b" />
          </RadioGroup>
        </View>
      </Block>
      <Block label="Theme Picker">
        <ThemePicker label="Theme" value={theme} onValueChange={setTheme} />
      </Block>
      <Block label="Notification Picker">
        <NotificationPicker label="Tell me about" value={hear} onValueChange={setHear} />
      </Block>
      <Block label="Progress">
        <Progress value={40} />
      </Block>
    </>
  );
}

const SOLID = [
  ["card", "bg-raised shadow-solid-card"],
  ["raised", "bg-raised shadow-solid-raised"],
  ["primary", "bg-primary shadow-solid-primary"],
  ["inset", "bg-track shadow-solid-inset"],
  ["switch-on", "bg-primary shadow-solid-switch-on"],
  ["switch-off", "bg-track shadow-solid-switch-off"],
  ["thumb", "bg-switch-thumb shadow-solid-thumb"],
  ["round", "bg-raised shadow-solid-round"],
  ["composer", "bg-raised shadow-solid-composer"],
  ["menu", "bg-popover shadow-solid-menu"],
  ["dialog", "bg-popover shadow-solid-dialog"],
  ["drawer", "bg-popover shadow-solid-drawer"],
  ["tint/chief-of-staff", "bg-tint-chief-of-staff"],
  ["tint/research-bot", "bg-tint-research-bot"],
  ["tint/code-bot", "bg-tint-code-bot"],
  ["tint/blue", "bg-tint-blue"],
  ["tint/violet", "bg-tint-violet"],
  ["tint/pink", "bg-tint-pink"],
  ["tint/cyan", "bg-tint-cyan"],
  ["tint/yellow", "bg-tint-yellow"],
] as const;

export const primitiveSections: GallerySection[] = [
  {
    id: "solid-layers",
    title: "Solid Layers",
    render: () => (
      <View className="gap-6 rounded-surface bg-sidebar p-6">
        {SOLID.map(([name, swatch]) => (
          <Block key={name} label={name}>
            <View className={`h-12 rounded-surface ${swatch}`} />
          </Block>
        ))}
      </View>
    ),
  },
  {
    id: "buttons",
    title: "Button, Badge, Kbd, Toggle",
    render: () => (
      <>
        <Block label="Button variants">
          <View className="flex-row flex-wrap gap-2">
            <Button>Approve</Button>
            <Button variant="outline">Deny</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Delete</Button>
            <Button variant="link">Link</Button>
          </View>
        </Block>
        <Block label="Sizes and icons">
          <View className="flex-row flex-wrap items-center gap-2">
            <Button size="xs">Extra small</Button>
            <Button size="sm">Small</Button>
            <Button size="lg">Large</Button>
            <Button size="icon" variant="outline" aria-label="Add">
              <Plus />
            </Button>
            <Button disabled>Disabled</Button>
          </View>
        </Block>
        <Block label="Loading and the 44 dialog button">
          <View className="gap-2">
            <LoadingDemo />
            <ButtonAction loading loadingLabel="Saving…">
              Save
            </ButtonAction>
            <ButtonAction tone="secondary">Cancel</ButtonAction>
            <ButtonAction tone="danger">Delete</ButtonAction>
            <ButtonAction disabled>Disabled</ButtonAction>
          </View>
        </Block>
        <Block label="Button Group">
          <ButtonGroup>
            <Button variant="outline">Day</Button>
            <Button variant="outline">Week</Button>
            <Button variant="outline">Month</Button>
          </ButtonGroup>
        </Block>
        <Block label="Badge, Kbd">
          <View className="flex-row flex-wrap items-center gap-2">
            <Badge>Default</Badge>
            <Badge variant="secondary">2</Badge>
            <Badge variant="outline">Expired</Badge>
            <Badge variant="destructive">Failed</Badge>
            <Kbd>⌘K</Kbd>
          </View>
        </Block>
        <Block label="Toggle, Toggle Group">
          <View className="flex-row items-center gap-3">
            <Toggle aria-label="Bold">
              <Bold />
            </Toggle>
            <ToggleGroup type="single" defaultValue="i">
              <ToggleGroupItem value="b" aria-label="Bold">
                <Bold />
              </ToggleGroupItem>
              <ToggleGroupItem value="i" aria-label="Italic">
                <Italic />
              </ToggleGroupItem>
            </ToggleGroup>
          </View>
        </Block>
      </>
    ),
  },
  {
    id: "forms",
    title: "Input, Field, Select, OTP, controls",
    render: () => (
      <>
        <Block label="Field + Input">
          <Field>
            <FieldLabel>Name</FieldLabel>
            <Input placeholder="Alex Adams" />
            <FieldDescription>Shown to your Bots.</FieldDescription>
          </Field>
          <Field data-invalid>
            <FieldLabel>Email</FieldLabel>
            <Input defaultValue="alex@" aria-invalid />
          </Field>
          <Label>Notes</Label>
          <Textarea placeholder="Anything your Bots should know" />
        </Block>
        <Block label="Select">
          <Select defaultValue="jkt">
            <SelectTrigger>
              <SelectValue placeholder="Time zone" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="jkt">Jakarta (GMT+7)</SelectItem>
              <SelectItem value="sgp">Singapore (GMT+8)</SelectItem>
              <SelectItem value="lon">London (GMT+0)</SelectItem>
            </SelectContent>
          </Select>
          <Select>
            <SelectTrigger aria-invalid>
              <SelectValue placeholder="Invalid" />
            </SelectTrigger>
          </Select>
          <Select>
            <SelectTrigger disabled>
              <SelectValue placeholder="Disabled" />
            </SelectTrigger>
          </Select>
        </Block>
        <FieldStates />
        <Block label="Input OTP">
          <InputOTP maxLength={4}>
            <InputOTPGroup>
              <InputOTPSlot index={0} />
              <InputOTPSlot index={1} />
              <InputOTPSlot index={2} />
              <InputOTPSlot index={3} />
            </InputOTPGroup>
          </InputOTP>
        </Block>
        <Controls />
      </>
    ),
  },
  {
    id: "display",
    title: "Card, Alert, Avatar, Item, Empty, Table",
    render: () => (
      <>
        <Card>
          <CardHeader>
            <CardTitle>Weekly digest</CardTitle>
            <CardDescription>Every Monday at 09:00</CardDescription>
          </CardHeader>
          <CardContent>
            <Text className="font-sans text-sm text-foreground">Research Bot sends new sources on pricing.</Text>
          </CardContent>
          <CardFooter>
            <Button variant="outline">Edit</Button>
          </CardFooter>
        </Card>
        <Alert>
          <AlertTitle>Desktop is offline</AlertTitle>
          <AlertDescription>Runs wait until it wakes.</AlertDescription>
        </Alert>
        <Alert variant="destructive">
          <AlertTitle>Your model key was rejected</AlertTitle>
          <AlertDescription>Update it in Settings.</AlertDescription>
        </Alert>
        <View className="flex-row gap-2">
          <Avatar>
            <AvatarFallback>AA</AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarFallback>DL</AvatarFallback>
          </Avatar>
        </View>
        <Item variant="outline">
          <ItemContent>
            <ItemTitle>Gmail</ItemTitle>
            <ItemDescription>Connected · alex@example.com</ItemDescription>
          </ItemContent>
        </Item>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No Routines yet</EmptyTitle>
            <EmptyDescription>Ask a Bot in chat to make one.</EmptyDescription>
          </EmptyHeader>
        </Empty>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Bot</TableHead>
              <TableHead>Runs</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Chief of Staff</TableCell>
              <TableCell>12</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Code Bot</TableCell>
              <TableCell>4</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <Separator />
        <View className="gap-2">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-4 w-32" />
          <Spinner />
        </View>
      </>
    ),
  },
  {
    id: "overlays",
    title: "Dialog, Sheet, Drawer, Menu, Popover, Tooltip, Toast",
    render: () => (
      <>
        <Block label="Tap to open">
          <View className="flex-row flex-wrap gap-2">
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline">Dialog</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Rename chat</DialogTitle>
                  <DialogDescription>Only you see this name.</DialogDescription>
                </DialogHeader>
                <Input defaultValue="Launch plan" />
                <DialogFooter>
                  <Button>Save</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <ActionDialogDemo />
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline">Sheet</Button>
              </SheetTrigger>
              <SheetContent side="bottom">
                <SheetHeader>
                  <SheetTitle>Sheet</SheetTitle>
                  <SheetDescription>Bottom sheet with a grabber.</SheetDescription>
                </SheetHeader>
              </SheetContent>
            </Sheet>
            <Drawer>
              <DrawerTrigger asChild>
                <Button variant="outline">Drawer</Button>
              </DrawerTrigger>
              <DrawerContent>
                <DrawerHeader>
                  <DrawerTitle>Sign in with email</DrawerTitle>
                  <DrawerDescription>Drawer content.</DrawerDescription>
                </DrawerHeader>
              </DrawerContent>
            </Drawer>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">Menu</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem>Rename</DropdownMenuItem>
                <DropdownMenuItem>Pin</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline">Popover</Button>
              </PopoverTrigger>
              <PopoverContent>
                <Text className="font-sans text-sm text-foreground">Popover body, 288 wide.</Text>
              </PopoverContent>
            </Popover>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline">Tooltip (hold)</Button>
              </TooltipTrigger>
              <TooltipContent>
                <Text className="font-sans text-xs text-primary-foreground">Settings</Text>
              </TooltipContent>
            </Tooltip>
            <Button
              variant="outline"
              onPress={() =>
                toast("Chat moved to archive", {
                  description: "Today at 9:00 AM",
                  action: { label: "Undo", onClick: () => toast("Chat restored") },
                })
              }
            >
              Toast
            </Button>
          </View>
        </Block>
      </>
    ),
  },
  {
    id: "navigation",
    title: "Tabs, Collapsible, Breadcrumb, Pagination, Command, Calendar",
    render: () => (
      <>
        <Tabs defaultValue="profile">
          <TabsList>
            <TabsTrigger value="profile">Profile</TabsTrigger>
            <TabsTrigger value="policy">Policy</TabsTrigger>
            <TabsTrigger value="memory">Memory</TabsTrigger>
          </TabsList>
          <TabsContent value="profile">
            <Text className="pt-2 font-sans text-sm text-muted-foreground">Profile tab</Text>
          </TabsContent>
        </Tabs>
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button variant="ghost">Show more</Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <Text className="font-sans text-sm text-muted-foreground">Hidden content.</Text>
          </CollapsibleContent>
        </Collapsible>
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink>Settings</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Models</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <Pagination>
          <PaginationContent>
            <PaginationItem>
              <PaginationLink>1</PaginationLink>
            </PaginationItem>
            <PaginationItem>
              <PaginationLink isActive>2</PaginationLink>
            </PaginationItem>
            <PaginationItem>
              <PaginationLink>3</PaginationLink>
            </PaginationItem>
          </PaginationContent>
        </Pagination>
        <Command className="rounded-surface border border-border">
          <CommandInput placeholder="Search Bots" />
          <CommandList>
            <CommandEmpty>No matches</CommandEmpty>
            <CommandGroup heading="Bots">
              <CommandItem>Chief of Staff</CommandItem>
              <CommandItem>Research Bot</CommandItem>
              <CommandItem>Code Bot</CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
        <Calendar mode="single" selected={new Date(2026, 11, 11)} />
      </>
    ),
  },
];
