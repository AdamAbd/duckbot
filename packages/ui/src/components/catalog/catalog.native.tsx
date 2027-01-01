import { ChevronRight, Plus, Search } from "lucide-react-native";
import { Children, isValidElement, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, ScrollView, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import type { ListValueTone } from "../list/list.types";
import { Button } from "../ui/button.native";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group.native";
import { Skeleton } from "../ui/skeleton.native";
import {
  nameRows,
  type CatalogCardProps,
  type CatalogName,
  type CatalogProps,
  type CatalogSectionProps,
} from "./catalog.types";

const TONE = {
  muted: "text-muted-foreground",
  warning: "text-warning",
  destructive: "text-destructive",
} as const satisfies Record<ListValueTone, string>;

/** Pixels each second. */
const SPEED = 16;

function NameRow({
  row,
  still,
  onPick,
}: {
  row: readonly CatalogName[];
  still: boolean;
  onPick: (label: string) => void;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (still || width === 0) return;
    x.setValue(0);
    const move = Animated.loop(
      Animated.timing(x, {
        toValue: -width,
        duration: (width / SPEED) * 1000,
        easing: (t) => Easing.linear(t),
        useNativeDriver: true,
      }),
    );
    move.start();
    return () => move.stop();
  }, [still, width, x]);
  return (
    <Animated.View className="flex-row" style={{ transform: [{ translateX: x }] }}>
      {[0, 1].map((copy) => (
        <View
          key={copy}
          className="shrink-0 flex-row gap-2 pr-2"
          onLayout={copy === 0 ? (e) => setWidth(e.nativeEvent.layout.width) : undefined}
        >
          {row.map((name) => (
            <Pressable
              key={name.label}
              hitSlop={{ top: 6, bottom: 6 }}
              onPress={() => onPick(name.label)}
              className="min-h-9 min-w-12 shrink-0 flex-row items-center gap-2 rounded-full border border-border bg-raised shadow-solid-raised px-3"
            >
              {name.media}
              <Text className="font-medium">{name.label}</Text>
            </Pressable>
          ))}
        </View>
      ))}
    </Animated.View>
  );
}

/** Three rows that move slowly. They stop on touch and with Reduce Motion. TalkBack skips them. */
function Names({ names, onPick }: { names: readonly CatalogName[]; onPick: (label: string) => void }) {
  // Still until the phone says that motion is permitted.
  const [still, setStill] = useState(true);
  const touched = useRef(false);
  useEffect(() => {
    let pending = true;
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", (reduce) => {
      pending = false;
      setStill(reduce || touched.current);
    });
    // A change on the phone takes priority over the initial answer.
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (reduce) => {
        if (pending) setStill(reduce || touched.current);
      },
      () => {},
    );
    return () => {
      pending = false;
      listener.remove();
    };
  }, []);
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      onTouchStart={() => {
        touched.current = true;
        setStill(true);
      }}
      className="gap-2 overflow-hidden"
    >
      {nameRows(names).map((row) => (
        <NameRow key={row[0]!.label} row={row} still={still} onPick={onPick} />
      ))}
    </View>
  );
}

function LoadingCatalog({ names }: { names: boolean }) {
  return (
    <View role="progressbar" aria-label="Loading" className="gap-6">
      {names ? <Skeleton className="h-32 w-full rounded-none" /> : null}
      <View className="gap-4 px-4">
        {[0, 1, 2, 3, 4].map((i) => (
          <View key={i} className="flex-row items-center gap-3">
            <Skeleton className="size-10 rounded-full" />
            <View className="flex-1 gap-2">
              <Skeleton className="h-2.5 w-24" />
              <Skeleton className="h-2.5 w-40" />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Same props as web. The search and `+` are always at the bottom. */
export function Catalog({
  search,
  onSearchChange,
  searchLabel,
  names = [],
  categories = [],
  category = null,
  onCategoryChange,
  add,
  loading = false,
  children,
}: CatalogProps) {
  const searching = search !== "";
  return (
    <View className="min-h-0 flex-1">
      <ScrollView
        className="min-h-0 flex-1"
        contentContainerClassName="gap-6 pt-2 pb-6"
        keyboardShouldPersistTaps="handled"
      >
        {loading ? (
          <LoadingCatalog names={names.length > 0} />
        ) : (
          <>
            {searching || names.length === 0 ? null : (
              <Names
                names={names}
                onPick={(label) => {
                  onCategoryChange?.(null);
                  onSearchChange(label);
                }}
              />
            )}
            {searching || categories.length === 0 ? null : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                aria-label="Categories"
                className="-my-2.5"
                contentContainerClassName="flex-row gap-1 px-4 py-2.5"
              >
                {[{ id: null, label: "All" }, ...categories].map((c) => (
                  <Button
                    key={c.label}
                    variant="ghost"
                    size="sm"
                    aria-pressed={category === c.id}
                    onPress={() => onCategoryChange?.(c.id)}
                    className={cn("h-8 min-w-12 rounded-full px-3", category === c.id && "bg-track")}
                  >
                    <Text className={category === c.id ? "text-foreground" : "text-muted-foreground"}>{c.label}</Text>
                  </Button>
                ))}
              </ScrollView>
            )}
            <View className="gap-6 px-4">{children}</View>
          </>
        )}
      </ScrollView>
      <View className="flex-row items-center gap-2 px-4 pt-2 pb-4">
        <InputGroup className="h-11 flex-1 rounded-full border-0 bg-track">
          <InputGroupAddon>
            <Icon as={Search} className="text-muted-foreground" />
          </InputGroupAddon>
          <InputGroupInput
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={search}
            onChange={(e: { target: { value: string } }) => onSearchChange(e.target.value)}
          />
        </InputGroup>
        {isValidElement(add) ? (
          add
        ) : add ? (
          <Button variant="outline" size="icon" roundIcon aria-label={add.label} onPress={add.onAction}>
            <Icon as={Plus} />
          </Button>
        ) : null}
      </View>
    </View>
  );
}

export function CatalogSection({ title, children }: CatalogSectionProps) {
  return (
    <View className="gap-1">
      <Text role="heading" className="font-medium">
        {title}
      </Text>
      <View role="list" className="gap-1">
        {Children.toArray(children).map((card, i) => (
          <View role="listitem" key={i} className={cn(i > 0 && "border-t border-divider")}>
            {card}
          </View>
        ))}
      </View>
    </View>
  );
}

export function CatalogCard({
  media,
  title,
  description,
  tone = "muted",
  action,
  onSelect,
  "data-testid": testID,
}: CatalogCardProps) {
  const inner = (
    <>
      {media === undefined ? null : (
        <View className="size-10 shrink-0 items-center justify-center rounded-full border border-border bg-raised shadow-solid-raised">
          {media}
        </View>
      )}
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} className="font-medium">
          {title}
        </Text>
        {description ? (
          <Text numberOfLines={2} className={TONE[tone]}>
            {description}
          </Text>
        ) : null}
      </View>
      {onSelect && !action ? <Icon as={ChevronRight} className="shrink-0 text-muted-foreground" /> : null}
    </>
  );
  const row = "min-h-12 w-full flex-row items-center gap-3 py-2.5";
  if (onSelect && !action)
    return (
      <Pressable role="button" testID={testID} onPress={onSelect} className={cn(row, "active:bg-muted")}>
        {inner}
      </Pressable>
    );
  return (
    <View testID={testID} className={onSelect ? "w-full flex-row items-center gap-3" : row}>
      {onSelect ? (
        <Pressable
          role="button"
          onPress={onSelect}
          className="min-h-12 min-w-0 flex-1 flex-row items-center gap-3 py-2.5 active:bg-muted"
        >
          {inner}
        </Pressable>
      ) : (
        inner
      )}
      {action}
    </View>
  );
}

export function CatalogStrip({ children }: Pick<CatalogProps, "children">) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="grow-0"
      contentContainerClassName="flex-row gap-3 pb-0.5"
    >
      {children}
    </ScrollView>
  );
}
