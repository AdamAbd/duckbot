import { ArrowLeft, ArrowRight } from "lucide-react-native";
import * as React from "react";
import {
  ScrollView,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { cn, type BoxProps } from "../../lib/rn";
import { Button } from "./button.native";

interface CarouselState {
  scrollPrev: () => void;
  scrollNext: () => void;
  canScrollPrev: boolean;
  canScrollNext: boolean;
  orientation: "horizontal" | "vertical";
  api: undefined;
}
interface Inner extends CarouselState {
  width: number;
  count: React.MutableRefObject<number>;
  ref: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onLayout: (e: LayoutChangeEvent) => void;
}
const CarouselContext = React.createContext<Inner | null>(null);

function useCarousel(): CarouselState {
  const ctx = React.useContext(CarouselContext);
  if (!ctx) throw new Error("useCarousel must be used within a <Carousel />");
  return ctx;
}

/** Paging horizontal scroll (embla on web). One item per page. */
function Carousel({
  className,
  children,
  orientation = "horizontal",
}: BoxProps & { orientation?: "horizontal" | "vertical" }) {
  const ref = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const count = React.useRef(0);
  const [width, setWidth] = React.useState(0);
  const [index, setIndex] = React.useState(0);
  const scrollTo = (i: number) => ref.current?.scrollTo({ x: i * width, animated: true });
  const ctx: Inner = {
    scrollPrev: () => scrollTo(Math.max(0, index - 1)),
    scrollNext: () => scrollTo(Math.min(count.current - 1, index + 1)),
    canScrollPrev: index > 0,
    canScrollNext: index < count.current - 1,
    orientation,
    api: undefined,
    width,
    count,
    ref,
    onScroll: (e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width))),
    onLayout: (e) => setWidth(e.nativeEvent.layout.width),
  };
  return (
    <CarouselContext.Provider value={ctx}>
      <View role="region" aria-roledescription="carousel" className={cn("relative", className)}>
        {children}
      </View>
    </CarouselContext.Provider>
  );
}

function CarouselContent({ className, children }: BoxProps) {
  const ctx = React.useContext(CarouselContext)!;
  ctx.count.current = React.Children.count(children);
  return (
    <ScrollView
      ref={ctx.ref}
      horizontal
      pagingEnabled
      className="grow-0"
      showsHorizontalScrollIndicator={false}
      onLayout={ctx.onLayout}
      onMomentumScrollEnd={ctx.onScroll}
      contentContainerClassName={cn("flex-row", className)}
    >
      {children}
    </ScrollView>
  );
}

function CarouselItem({ className, children }: BoxProps) {
  const ctx = React.useContext(CarouselContext)!;
  return (
    <View
      role="group"
      aria-roledescription="slide"
      style={{ width: ctx.width || undefined }}
      className={cn("shrink-0", className)}
    >
      {children}
    </View>
  );
}

function CarouselPrevious({ className }: BoxProps) {
  const { scrollPrev, canScrollPrev } = useCarousel();
  return (
    <Button
      variant="outline"
      size="icon-sm"
      aria-label="Previous slide"
      disabled={!canScrollPrev}
      onPress={scrollPrev}
      className={cn("absolute left-2 top-1/2 -mt-3.5", className)}
    >
      <ArrowLeft />
    </Button>
  );
}
function CarouselNext({ className }: BoxProps) {
  const { scrollNext, canScrollNext } = useCarousel();
  return (
    <Button
      variant="outline"
      size="icon-sm"
      aria-label="Next slide"
      disabled={!canScrollNext}
      onPress={scrollNext}
      className={cn("absolute right-2 top-1/2 -mt-3.5", className)}
    >
      <ArrowRight />
    </Button>
  );
}

export { Carousel, CarouselContent, CarouselItem, CarouselPrevious, CarouselNext, useCarousel };
