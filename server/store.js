import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
export const dataDir = path.resolve(process.env.DATA_DIR || "data");
mkdirSync(dataDir, { recursive: true });
export const db = new DatabaseSync(path.join(dataDir, "clipforge.sqlite"));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,created INTEGER NOT NULL,stripe_customer TEXT);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS subscriptions (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),status TEXT NOT NULL,period_end INTEGER NOT NULL,updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL,duration REAL NOT NULL,width INTEGER NOT NULL,height INTEGER NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL,transcript TEXT,clips TEXT,charged_period TEXT,error TEXT);
CREATE TABLE IF NOT EXISTS exports (id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,status TEXT NOT NULL,created INTEGER NOT NULL,error TEXT);
CREATE TABLE IF NOT EXISTS usage (project_id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),period TEXT NOT NULL,minutes REAL NOT NULL);
`);
if (
  !db
    .prepare("PRAGMA table_info(users)")
    .all()
    .some((c) => c.name === "supabase_id")
)
  db.exec("ALTER TABLE users ADD COLUMN supabase_id TEXT");
db.exec(
  "CREATE UNIQUE INDEX IF NOT EXISTS users_supabase_id ON users(supabase_id) WHERE supabase_id IS NOT NULL",
);
export const period = () => new Date().toISOString().slice(0, 7);
export const usageFor = (userId) =>
  Number(
    db
      .prepare(
        "SELECT COALESCE(SUM(minutes),0) AS minutes FROM usage WHERE user_id=? AND period=?",
      )
      .get(userId, period()).minutes,
  );
export const hasSubscription = (userId) =>
  !!db
    .prepare(
      "SELECT id FROM subscriptions WHERE user_id=? AND status IN ('active','trialing') AND period_end>? LIMIT 1",
    )
    .get(userId, Math.floor(Date.now() / 1000));
export function projectJson(p) {
  return {
    ...p,
    transcript: p.transcript ? JSON.parse(p.transcript) : [],
    clips: p.clips ? JSON.parse(p.clips) : [],
    user_id: undefined,
    charged_period: undefined,
  };
}
