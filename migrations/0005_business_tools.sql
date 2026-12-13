ALTER TABLE businesses ADD COLUMN features TEXT NOT NULL DEFAULT '[]';
-- A scheduled deal stays hidden until "opens"; followers hear about it then.
ALTER TABLE deals ADD COLUMN opens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE deals ADD COLUMN announced INTEGER NOT NULL DEFAULT 1;
CREATE INDEX unannounced ON deals(opens) WHERE announced=0;
CREATE TABLE templates (id TEXT PRIMARY KEY, business TEXT NOT NULL REFERENCES businesses, details TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX by_shop ON templates(business,created);
CREATE TABLE invites (
 id TEXT PRIMARY KEY, business TEXT NOT NULL REFERENCES businesses, email TEXT NOT NULL, created INTEGER NOT NULL,
 UNIQUE(business,email)
);
CREATE INDEX invited ON invites(email);
