import type { FeatureRoute } from "../../app/route-frame";
import { RoutinesScreen } from "./routines-screen";

export { RoutinesScreen };
export const routes: ReadonlyArray<FeatureRoute> = [
  { path: "/routines", access: "user", title: "Routines", component: RoutinesScreen },
];
