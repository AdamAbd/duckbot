import { defineConfig } from "drizzle-kit";

// SQL generation only (`vp run db#generate`). bot-agent migrations are applied by the Durable Object on start (src/do-migrate.ts).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/bot-agent/schema.ts",
  out: "./migrations/bot-agent",
});
