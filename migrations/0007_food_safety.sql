-- Who confirmed that a food deal is within its use-by date, and when.
ALTER TABLE deals ADD COLUMN confirmed INTEGER;
ALTER TABLE deals ADD COLUMN confirmed_by TEXT REFERENCES profiles;
-- Problems customers report about a shop, or about one of its deals.
CREATE TABLE reports (
 id INTEGER PRIMARY KEY, reporter TEXT NOT NULL REFERENCES profiles, business TEXT NOT NULL REFERENCES businesses,
 deal TEXT REFERENCES deals, reason TEXT NOT NULL CHECK(reason IN ('unsafe','allergens','wrong','refused','other')),
 words TEXT NOT NULL, created INTEGER NOT NULL, closed INTEGER, answer TEXT
);
CREATE UNIQUE INDEX one_open_report ON reports(reporter,business,coalesce(deal,'')) WHERE closed IS NULL;
CREATE INDEX report_queue ON reports(closed,created);
-- Admins hear about every report straight away.
CREATE TRIGGER tell_admins AFTER INSERT ON reports
BEGIN
 INSERT INTO notices(profile,kind,ref,data,created)
  SELECT p.id,'report','report:'||NEW.id,json_object('shop',json_extract(a.details,'$.name'),'note',NEW.words),NEW.created
  FROM profiles p JOIN applications a ON a.id=NEW.business WHERE p.is_admin=1;
END;
