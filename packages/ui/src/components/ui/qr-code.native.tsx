import { useMemo } from "react";
import { View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { qrMatrix, qrSvgPath } from "../../lib/qr";
import type { QrCodeProps } from "./qr-code.types";

export function QrCode({ value, size = 192, label = "QR code" }: QrCodeProps) {
  const { viewBox, d } = useMemo(() => qrSvgPath(qrMatrix(value)), [value]);
  return (
    <View
      role="img"
      aria-label={label}
      style={{
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#ffffff",
        borderRadius: 12,
        padding: 8,
      }}
    >
      <Svg width={size} height={size} viewBox={viewBox}>
        <Rect width="100%" height="100%" fill="#ffffff" />
        <Path d={d} fill="#000000" />
      </Svg>
    </View>
  );
}
