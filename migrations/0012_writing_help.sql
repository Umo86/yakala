-- One row for each time the writing helper was used, so that its cost stays limited.
CREATE TABLE drafts (
 id TEXT PRIMARY KEY, business TEXT NOT NULL REFERENCES businesses, created INTEGER NOT NULL
);
CREATE INDEX drafts_recent ON drafts(created,business);
