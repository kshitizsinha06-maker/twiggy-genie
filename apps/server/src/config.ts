import "dotenv/config";
import { z } from "zod";

export const config = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32).refine(s => !s.includes("replace-with") && !s.includes("change-me"), "Generate a random JWT_SECRET"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().url().default("http://localhost:3000"),
  MCP_ALLOWED_ORIGINS: z.string().default(""),
  ENABLE_EVAL_TOKEN: z.enum(["true", "false"]).default("false").transform(v => v === "true"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
}).parse(process.env);
