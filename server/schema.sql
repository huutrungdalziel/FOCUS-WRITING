-- Focus Writing: shared sessions. Created automatically on first start.
-- Invitation links and access keys are stored only as SHA-256 hashes.

CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY, status TEXT NOT NULL, link TEXT UNIQUE, meta TEXT NOT NULL, main BLOB NOT NULL, scratch BLOB NOT NULL, record TEXT, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS people(pid TEXT PRIMARY KEY, sid TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL, joined INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS images(sid TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE, id TEXT NOT NULL, type TEXT NOT NULL, body BLOB NOT NULL, PRIMARY KEY(sid, id));
CREATE TABLE IF NOT EXISTS versions(sid TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE, at INTEGER NOT NULL, text TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS people_sid ON people(sid);
CREATE INDEX IF NOT EXISTS versions_sid ON versions(sid);
