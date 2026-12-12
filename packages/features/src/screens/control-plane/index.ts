import type { FeatureRoute } from "../../app/route-frame";
import { ConsentScreen } from "./consent-screen";

export { ConsentScreen };
export { AgentsSection } from "./agents-section";
export const routes: ReadonlyArray<FeatureRoute> = [
  { path: "/oauth/consent", access: "user", title: "Allow access", component: ConsentScreen },
];
