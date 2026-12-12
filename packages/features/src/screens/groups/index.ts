import type { FeatureRoute } from "../../app/route-frame";
import { GroupScreen } from "./group-screen";

export { GroupScreen };
export const routes: ReadonlyArray<FeatureRoute> = [{ path: "/groups/$group", access: "user", component: GroupScreen }];
