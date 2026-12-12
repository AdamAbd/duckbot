import { defineConfig } from "drizzle-kit";

// SQL generation only (`vp run db#generate`). D1 migrations are applied with the `cf` CLI (`vp run web#db:migrate`).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/d1/schema.ts",
  out: "./migrations/d1",
});
