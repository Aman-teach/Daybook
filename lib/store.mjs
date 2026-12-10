import { randomUUID, randomBytes, createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { z } from "zod";

export const secret = () => randomBytes(32).toString("base64url");
export const hash = (value) =>
  createHash("sha256").update(value).digest("base64url");
export const moodNames = ["Low", "Uneasy", "Okay", "Good", "Great"];
export const fields = {
  text: z.string().trim().min(1).max(20000),
  occurred_at: z.string().datetime({ offset: true }).optional(),
  mood: z.enum(moodNames).optional(),
};
export async function openStore() {
  let db;
  if (process.env.DATABASE_URL)
    db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  else {
    const dir = process.env.JOURNAL_DATA || ".data";
    await mkdir(dir, { recursive: true, mode: 0o700 });
    db = new PGlite(dir);
  }
  const query = async (sql, params = []) => (await db.query(sql, params)).rows;
  for (const ddl of [
    "CREATE TABLE IF NOT EXISTS owners(id text PRIMARY KEY, zone text NOT NULL DEFAULT 'UTC', theme text NOT NULL DEFAULT 'System', recovery text UNIQUE)",
    "CREATE TABLE IF NOT EXISTS sessions(token text PRIMARY KEY, owner text REFERENCES owners(id), expires timestamptz NOT NULL)",
    "CREATE TABLE IF NOT EXISTS entries(id text PRIMARY KEY, owner text REFERENCES owners(id), text text NOT NULL, occurred_at timestamptz NOT NULL, created_at timestamptz DEFAULT now(), mood text, source text NOT NULL, client text NOT NULL, request_id text, UNIQUE(owner,client,request_id))",
    "CREATE INDEX IF NOT EXISTS entry_day ON entries(owner,occurred_at DESC)",
    "CREATE TABLE IF NOT EXISTS clients(id text PRIMARY KEY, metadata jsonb NOT NULL)",
    "CREATE TABLE IF NOT EXISTS codes(token text PRIMARY KEY, owner text REFERENCES owners(id), client text NOT NULL, redirect text NOT NULL, challenge text NOT NULL, expires timestamptz NOT NULL)",
    "CREATE TABLE IF NOT EXISTS grants(token text PRIMARY KEY, owner text REFERENCES owners(id), client text NOT NULL, expires timestamptz NOT NULL)",
    "ALTER TABLE codes ADD COLUMN IF NOT EXISTS scopes text NOT NULL DEFAULT 'activity:add'",
    "ALTER TABLE grants ADD COLUMN IF NOT EXISTS scopes text NOT NULL DEFAULT 'activity:add'",
  ])
    await query(ddl);
  async function save(owner, input, source, client, requestId) {
    const value = z.object(fields).parse(input);
    const [entry] = await query(
      "INSERT INTO entries(id,owner,text,occurred_at,mood,source,client,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(owner,client,request_id) DO UPDATE SET request_id=excluded.request_id RETURNING id,occurred_at",
      [
        randomUUID(),
        owner,
        value.text,
        value.occurred_at || new Date().toISOString(),
        value.mood || null,
        source,
        client,
        requestId,
      ],
    );
    return entry;
  }
  return {
    query,
    save,
    close: () => (process.env.DATABASE_URL ? db.end() : db.close()),
  };
}
