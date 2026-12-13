CREATE TABLE profiles (id TEXT PRIMARY KEY, email TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0);
CREATE TABLE applications (
 id TEXT PRIMARY KEY, applicant TEXT NOT NULL REFERENCES profiles, details TEXT NOT NULL,
 submitted TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 reason TEXT, reviewer TEXT REFERENCES profiles CHECK(reviewer <> applicant), reviewed INTEGER, trial_end INTEGER
);
CREATE UNIQUE INDEX unique_shop ON applications(lower(json_extract(details,'$.name')),json_extract(details,'$.postcode')) WHERE status != 'rejected';
CREATE TABLE businesses (
 id TEXT PRIMARY KEY REFERENCES applications, trial_end INTEGER NOT NULL, customer TEXT UNIQUE,
 subscription TEXT UNIQUE, status TEXT, period_end INTEGER, revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE memberships (profile TEXT REFERENCES profiles, business TEXT REFERENCES businesses, role TEXT NOT NULL CHECK(role IN ('owner','staff')),PRIMARY KEY(profile,business));
CREATE TRIGGER approve AFTER UPDATE OF status ON applications WHEN NEW.status='approved'
BEGIN
 INSERT INTO businesses(id,trial_end) VALUES(NEW.id,NEW.trial_end);
 INSERT INTO memberships VALUES(NEW.applicant,NEW.id,'owner');
END;
CREATE TABLE deals (id TEXT PRIMARY KEY,business TEXT NOT NULL REFERENCES businesses,details TEXT NOT NULL,ends INTEGER NOT NULL,ended INTEGER DEFAULT 0);
CREATE INDEX current_deals ON deals(ended,ends);
CREATE TABLE stripe_events (id TEXT PRIMARY KEY,received INTEGER NOT NULL);
CREATE VIEW active_shops AS SELECT * FROM businesses WHERE trial_end>unixepoch()*1000 OR (status='active' AND period_end>unixepoch()*1000);
