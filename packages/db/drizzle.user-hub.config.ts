import { defineConfig } from "drizzle-kit";

// SQL generation only (`vp run db#generate`). user-hub migrations are applied by the Durable Object on start (src/do-migrate.ts).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/user-hub/schema.ts",
  out: "./migrations/user-hub",
});
