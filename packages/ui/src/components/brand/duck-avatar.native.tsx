import { useEffect, useRef } from "react";
import { AccessibilityInfo, Animated, Easing, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { cn, svgXml } from "../../lib/rn";
import { duckAvatarSrc } from "./duck-avatar-src";
import { DUCK_MOTION, type DuckAvatarPairProps, type DuckAvatarProps } from "./duck-avatar.types";

/**
 * `duckvatar` sticker through `react-native-svg` (duckvatar has no native export). M8: the same six
 * states as web, with `Animated` on the native driver. Reduced motion keeps it still.
 */
export function DuckAvatar({
  character,
  size = 48,
  label,
  state = "idle",
  className,
  style,
}: DuckAvatarProps & { style?: object }) {
  const motion = DUCK_MOTION[state];
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (motion.kind === "none" || motion.kind === "dim") return;
    let anim: Animated.CompositeAnimation | null = null;
    let ignoreInitial = false;
    const update = (reduce: boolean) => {
      anim?.stop();
      anim = null;
      if (reduce) {
        t.setValue(motion.kind === "tilt" ? 0.25 : 1);
        return;
      }

      t.setValue(0);
      const step = Animated.timing(t, {
        toValue: 1,
        duration: motion.ms,
        easing: Easing.inOut((t) => Easing.ease(t)),
        useNativeDriver: true,
      });
      anim = motion.loop ? Animated.loop(step) : step;
      anim.start();
    };
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", (reduce) => {
      ignoreInitial = true;
      update(reduce);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!ignoreInitial) update(reduce);
    });
    return () => {
      ignoreInitial = true;
      listener.remove();
      anim?.stop();
    };
  }, [motion, t]);
  const wave = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 0] });
  const transform =
    motion.kind === "tilt"
      ? [{ rotate: t.interpolate({ inputRange: [0, 0.5, 1], outputRange: ["-4deg", "4deg", "-4deg"] }) }]
      : motion.kind === "bob"
        ? [{ translateY: Animated.multiply(wave, -size * 0.08) }]
        : motion.kind === "breathe"
          ? [{ scale: Animated.add(1, Animated.multiply(wave, 0.05)) }]
          : motion.kind === "pop"
            ? [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }]
            : [];
  return (
    <Animated.View
      role={label ? "img" : undefined}
      aria-label={label}
      importantForAccessibility={label ? "yes" : "no-hide-descendants"}
      className={cn("shrink-0", className)}
      style={[{ width: size, height: size, opacity: motion.kind === "dim" ? 0.55 : 1, transform }, style]}
    >
      <SvgXml xml={svgXml(duckAvatarSrc(character, size))} width={size} height={size} />
    </Animated.View>
  );
}

/** Two overlapping ducks for a Group (Bot Identity Kind=Group, Pinned Tile Kind=Group). */
export function DuckAvatarPair({ characters, size = 48, className }: DuckAvatarPairProps) {
  const inner = Math.round(size * 0.72);
  return (
    <View className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      <DuckAvatar character={characters[0]} size={inner} className="absolute top-0 left-0" />
      <DuckAvatar character={characters[1]} size={inner} className="absolute right-0 bottom-0" />
    </View>
  );
}
