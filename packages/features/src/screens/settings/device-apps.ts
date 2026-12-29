import type { DeviceApp } from "@duckbot/domain";
import { Globe, Laptop, MonitorSmartphone, Smartphone } from "lucide-react";

/** The label and the icon of a device in Settings. */
export const APPS: Record<DeviceApp, { label: string; icon: typeof Globe }> = {
  web: { label: "Web", icon: Globe },
  desktop: { label: "Desktop app", icon: Laptop },
  android: { label: "Android app", icon: Smartphone },
  ios: { label: "iPhone app", icon: Smartphone },
};
/** An app from before the server saved it. It says its name after its next update. */
export const SOME_APP = { label: "App", icon: MonitorSmartphone };
