import type { FeatureRoute } from "../../app/route-frame";
import { ChannelScreen } from "./channel-screen";

export { ChannelScreen } from "./channel-screen";
export { splitLabels } from "./labels";
export const routes: ReadonlyArray<FeatureRoute> = [
  { path: "/channels/$channel", access: "user", component: ChannelScreen },
];
