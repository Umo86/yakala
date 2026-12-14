-- Alerts for people who run a shop: each new reservation, and reminders to post with the monthly report.
ALTER TABLE profiles ADD COLUMN want_orders INTEGER NOT NULL DEFAULT 1;
ALTER TABLE profiles ADD COLUMN want_tips INTEGER NOT NULL DEFAULT 1;
-- When to remind a shop to post: 'auto' (its usual time), 'off' or a London time such as '17:30'.
ALTER TABLE businesses ADD COLUMN nudge TEXT NOT NULL DEFAULT 'auto';
CREATE INDEX deals_made ON deals(created);
-- Staff see what was reserved, never who reserved it.
CREATE TRIGGER notice_booked AFTER INSERT ON reservations WHEN NEW.status='reserved'
BEGIN
 INSERT INTO notices(profile,kind,ref,data,created) SELECT m.profile,'booked','booked:'||NEW.id,
  json_object('title',NEW.quantity||' × '||NEW.title,'shop',json_extract(a.details,'$.name'),'time',NEW.expires,'business',NEW.business),NEW.created
  FROM memberships m JOIN profiles p ON p.id=m.profile JOIN applications a ON a.id=m.business
  WHERE m.business=NEW.business AND m.profile<>NEW.customer AND p.want_orders=1 AND p.suspended=0;
END;
-- Profiles Yakala prepares for shops that have not joined. An owner takes one over by applying with it.
CREATE TABLE prospects (
 id TEXT PRIMARY KEY, details TEXT NOT NULL, shown INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, claimed INTEGER
);
CREATE UNIQUE INDEX unique_prospect ON prospects(lower(json_extract(details,'$.name')),json_extract(details,'$.postcode'));
ALTER TABLE applications ADD COLUMN claim TEXT REFERENCES prospects;
-- A shop that invites another gets a free month once the new shop posts its first deal.
-- ref_paid: 0 waiting, 1 earned, 2 given.
ALTER TABLE businesses ADD COLUMN ref_code TEXT;
CREATE UNIQUE INDEX by_shop_ref ON businesses(ref_code) WHERE ref_code IS NOT NULL;
ALTER TABLE applications ADD COLUMN invited_by TEXT REFERENCES businesses;
ALTER TABLE applications ADD COLUMN ref_paid INTEGER NOT NULL DEFAULT 0;
CREATE INDEX shops_invited ON applications(invited_by) WHERE invited_by IS NOT NULL;
CREATE TRIGGER earn_month AFTER INSERT ON deals
WHEN EXISTS (SELECT 1 FROM applications WHERE id=NEW.business AND invited_by IS NOT NULL AND ref_paid=0)
BEGIN
 UPDATE applications SET ref_paid=1 WHERE id=NEW.business;
END;
