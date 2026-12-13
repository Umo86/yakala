ALTER TABLE profiles ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN lang TEXT NOT NULL DEFAULT 'en' CHECK(lang IN ('en','tr'));
ALTER TABLE profiles ADD COLUMN want_reminders INTEGER NOT NULL DEFAULT 1;
ALTER TABLE profiles ADD COLUMN want_shops INTEGER NOT NULL DEFAULT 1;
ALTER TABLE profiles ADD COLUMN want_searches INTEGER NOT NULL DEFAULT 1;
ALTER TABLE settings ADD COLUMN reminder_minutes INTEGER NOT NULL DEFAULT 10;
ALTER TABLE businesses ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0;
ALTER TABLE businesses ADD COLUMN suspend_reason TEXT;
ALTER TABLE businesses ADD COLUMN free_until INTEGER NOT NULL DEFAULT 0;
ALTER TABLE businesses ADD COLUMN featured INTEGER NOT NULL DEFAULT 0;
ALTER TABLE businesses ADD COLUMN tell_followers INTEGER NOT NULL DEFAULT 0;
ALTER TABLE businesses ADD COLUMN told INTEGER NOT NULL DEFAULT 0;
DROP VIEW active_shops;
CREATE VIEW active_shops AS SELECT * FROM businesses WHERE suspended=0 AND (
 (status='trialing' AND trial_end>unixepoch()*1000)
 OR (status='active' AND period_end>unixepoch()*1000)
 OR free_until>unixepoch()*1000);
CREATE TABLE audit (
 id INTEGER PRIMARY KEY, admin TEXT NOT NULL REFERENCES profiles, action TEXT NOT NULL,
 target TEXT NOT NULL, label TEXT NOT NULL, note TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE TRIGGER audit_keep BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'audit entries cannot change'); END;
CREATE TRIGGER audit_stay BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'audit entries cannot change'); END;
CREATE TABLE follows (profile TEXT NOT NULL REFERENCES profiles, business TEXT NOT NULL REFERENCES businesses, PRIMARY KEY(profile,business));
CREATE INDEX followers ON follows(business);
CREATE TABLE waits (profile TEXT NOT NULL REFERENCES profiles, deal TEXT NOT NULL REFERENCES deals, PRIMARY KEY(profile,deal));
CREATE INDEX waiting ON waits(deal);
CREATE TABLE searches (
 id TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles, words TEXT NOT NULL, needle TEXT NOT NULL,
 category TEXT NOT NULL, max INTEGER, radius REAL, tags TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX by_searcher ON searches(profile);
CREATE TABLE devices (endpoint TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles, created INTEGER NOT NULL);
CREATE INDEX by_owner ON devices(profile);
CREATE TABLE notices (
 id INTEGER PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles, kind TEXT NOT NULL, ref TEXT NOT NULL,
 data TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL DEFAULT 0,
 UNIQUE(profile,ref)
);
CREATE INDEX unsent ON notices(id) WHERE sent=0;
CREATE INDEX inbox ON notices(profile,created);
CREATE TRIGGER notice_reserved AFTER INSERT ON reservations WHEN NEW.status='reserved'
BEGIN
 INSERT INTO notices(profile,kind,ref,data,created) SELECT NEW.customer,'reserved','reserved:'||NEW.id,
  json_object('title',NEW.title,'shop',json_extract(details,'$.name'),'time',NEW.expires),NEW.created FROM applications WHERE id=NEW.business;
END;
CREATE TRIGGER notice_settled AFTER UPDATE OF status ON reservations
WHEN OLD.status='reserved' AND NEW.status IN ('expired','no_show','shop_cancelled')
BEGIN
 INSERT INTO notices(profile,kind,ref,data,created) SELECT NEW.customer,NEW.status,NEW.status||':'||NEW.id,
  json_object('title',NEW.title,'shop',json_extract(details,'$.name')),NEW.settled FROM applications WHERE id=NEW.business;
END;
CREATE TRIGGER notice_waived AFTER UPDATE OF waived ON strikes WHEN OLD.waived=0 AND NEW.waived=1
BEGIN
 INSERT INTO notices(profile,kind,ref,data,created) SELECT NEW.customer,'waived','waived:'||NEW.id,
  json_object('title',title),unixepoch()*1000 FROM reservations WHERE id=NEW.reservation;
END;
CREATE TRIGGER notice_restock AFTER UPDATE OF stock ON deals WHEN OLD.stock=0 AND NEW.stock>0 AND NEW.ended=0
BEGIN
 INSERT INTO notices(profile,kind,ref,data,created) SELECT w.profile,'restock','restock:'||NEW.id||':'||unixepoch('subsec'),
  json_object('title',json_extract(NEW.details,'$.title'),'shop',json_extract(a.details,'$.name'),'deal',NEW.id),unixepoch()*1000
  FROM waits w JOIN applications a ON a.id=NEW.business WHERE w.deal=NEW.id;
 DELETE FROM waits WHERE deal=NEW.id;
END;
CREATE TRIGGER notice_reviewed AFTER UPDATE OF status ON applications WHEN OLD.status='pending' AND NEW.status IN ('approved','rejected')
BEGIN
 INSERT INTO notices(profile,kind,ref,data,created) VALUES(NEW.applicant,'shop_'||NEW.status,'review:'||NEW.id,
  json_object('shop',json_extract(NEW.details,'$.name')),unixepoch()*1000);
END;
