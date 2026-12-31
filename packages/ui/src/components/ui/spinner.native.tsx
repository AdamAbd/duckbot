import { LoaderCircle } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated } from "react-native";
import { COLOR, cn } from "../../lib/rn";
import type { SpinnerProps } from "./spinner.types";

/** Fade in a still icon when the User turns off motion. */
function Spinner({ className, color, ...props }: SpinnerProps) {
  const [reduced, setReduced] = useState(false);
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let current = true;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => {
      current = false;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (current) setReduced(value);
    });
    return () => {
      current = false;
      subscription.remove();
    };
  }, []);
  useEffect(() => {
    if (!reduced) return;
    opacity.setValue(0);
    const fade = Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true });
    fade.start();
    return () => fade.stop();
  }, [opacity, reduced]);
  const tint = typeof color === "string" ? color : COLOR.mutedForeground;
  const label = typeof props["aria-label"] === "string" ? props["aria-label"] : "Loading";
  const size = cn("size-4", className);
  return reduced ? (
    <Animated.View role="progressbar" accessibilityLabel={label} className={size} style={{ opacity }}>
      <LoaderCircle size={16} color={tint} />
    </Animated.View>
  ) : (
    <ActivityIndicator size={16} color={tint} accessibilityLabel={label} className={size} />
  );
}

export { Spinner };
