import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

// Usa a variável criada pela integração Neon↔Vercel (ou a DATABASE_URL, se existir).
// Durante o `next build` o banco não é consultado; em execução a URL é obrigatória.
const emBuild = process.env.NEXT_PHASE === "phase-production-build";
const url =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL ||
  process.env.DATABASE_URL ||
  (emBuild ? "postgresql://dummy:dummy@ep-dummy-db.us-east-1.aws.neon.tech/neondb?sslmode=require" : "");

if (!url) {
  throw new Error("Nenhuma variável de conexão do banco definida (DATABASE_URL_UNPOOLED, POSTGRES_URL ou DATABASE_URL).");
}

export const db = drizzle(neon(url), { schema });
