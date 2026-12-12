import { defineConfig } from "drizzle-kit";

// SQL generation only (`vp run db#generate`). channel migrations are applied by the Durable Object on start (src/do-migrate.ts).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/channel/schema.ts",
  out: "./migrations/channel",
});
