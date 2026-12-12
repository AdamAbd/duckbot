import { defineConfig } from "drizzle-kit";

// SQL generation only (`vp run db#generate`). group migrations are applied by the Durable Object on start (src/do-migrate.ts).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/group/schema.ts",
  out: "./migrations/group",
});
