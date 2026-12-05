import { DatabaseSync } from "node:sqlite";
import { randomBytes, scryptSync } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeId } from "./domain.js";

const dbFile = process.env.DB_FILE ||
  (process.env.VERCEL ? join(tmpdir(), "korex-data.sqlite") : "./data.sqlite");
export const db = new DatabaseSync(dbFile);
db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('organizer','attendee','staff')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS events (
 id TEXT PRIMARY KEY, organizer_id TEXT NOT NULL REFERENCES users(id),
 title TEXT NOT NULL, description TEXT NOT NULL, venue TEXT NOT NULL,
 starts_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','cancelled')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ticket_tiers (
 id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 name TEXT NOT NULL, price_kobo INTEGER NOT NULL CHECK(price_kobo >= 0),
 capacity INTEGER NOT NULL CHECK(capacity > 0), sold INTEGER NOT NULL DEFAULT 0 CHECK(sold >= 0),
 UNIQUE(event_id, name)
);
CREATE TABLE IF NOT EXISTS bookings (
 id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, attendee_id TEXT NOT NULL REFERENCES users(id),
 event_id TEXT NOT NULL REFERENCES events(id), tier_id TEXT NOT NULL REFERENCES ticket_tiers(id),
 quantity INTEGER NOT NULL CHECK(quantity > 0), amount_kobo INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('confirmed','cancelled','refunded','waitlisted','expired')),
 payment_status TEXT NOT NULL CHECK(payment_status IN ('paid','refunded','mock_pending')),
 ticket_token TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS waitlist (
 id TEXT PRIMARY KEY, attendee_id TEXT NOT NULL REFERENCES users(id),
 event_id TEXT NOT NULL REFERENCES events(id), tier_id TEXT NOT NULL REFERENCES ticket_tiers(id),
 quantity INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','offered','accepted','expired')),
 offered_until TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS checkins (
 id TEXT PRIMARY KEY, booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
 staff_id TEXT NOT NULL REFERENCES users(id), checked_in_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
 token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_status_date ON events(status, starts_at);
CREATE INDEX IF NOT EXISTS idx_bookings_attendee ON bookings(attendee_id);
CREATE INDEX IF NOT EXISTS idx_waitlist_queue ON waitlist(tier_id, status, created_at);
`);

export function passwordHash(password, salt = randomBytes(16).toString("hex")) {
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  const actual = scryptSync(password, salt, 64).toString("hex");
  return actual.length === hash.length && actual === hash;
}
export function createUser({name,email,password,role="attendee"}) {
  const id = makeId("usr_");
  db.prepare("INSERT INTO users(id,name,email,password_hash,role) VALUES(?,?,?,?,?)")
    .run(id,name,email.toLowerCase(),passwordHash(password),role);
  return db.prepare("SELECT id,name,email,role FROM users WHERE id=?").get(id);
}
