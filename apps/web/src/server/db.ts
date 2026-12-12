import * as schema from "@duckbot/db/d1";
import { drizzle } from "drizzle-orm/d1";
import { env } from "./env";

export const db = drizzle(env.DB, { schema });
export { schema };
