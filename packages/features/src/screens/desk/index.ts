import type { FeatureRoute } from "../../app/route-frame";
import { DeskScreen } from "./desk-screen";

export { DeskScreen };
export const routes: ReadonlyArray<FeatureRoute> = [
  { path: "/desk", access: "user", title: "Desk", component: DeskScreen },
];
