import type { FeatureRoute } from "../../app/route-frame";
import { TasksScreen } from "./tasks-screen";

export { TasksScreen };
export const routes: ReadonlyArray<FeatureRoute> = [
  { path: "/tasks", access: "user", title: "Tasks", component: TasksScreen },
];
