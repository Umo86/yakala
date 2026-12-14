-- Categories an admin can rename, hide and add to. Food categories follow the food rules, so that never changes.
CREATE TABLE categories (
 id TEXT PRIMARY KEY, en TEXT NOT NULL, tr TEXT NOT NULL, food INTEGER NOT NULL DEFAULT 0,
 shown INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 100
);
INSERT INTO categories VALUES
 ('food','Restaurant or café','Restoran veya kafe',1,1,10),
 ('grocery','Groceries','Market',1,1,20),
 ('bakery','Bakery','Fırın',1,1,30),
 ('household','Household','Ev ürünleri',0,1,40),
 ('beauty','Beauty products','Kozmetik',0,1,50),
 ('clothing','Clothing','Giyim',0,1,60),
 ('other','Other','Diğer',0,1,70);
-- stripe: 'default' means the STRIPE_PRICE setting. Empty means the price is created at the next sign-up.
CREATE TABLE plans (
 id TEXT PRIMARY KEY, en TEXT NOT NULL, tr TEXT NOT NULL, pence INTEGER NOT NULL, months INTEGER NOT NULL,
 branches INTEGER NOT NULL, shown INTEGER NOT NULL DEFAULT 1, stripe TEXT, created INTEGER NOT NULL
);
INSERT INTO plans VALUES('standard','Standard','Standart',2999,3,3,1,'default',0);
ALTER TABLE businesses ADD COLUMN plan TEXT NOT NULL DEFAULT 'standard';
-- A branch has its own page, deals and staff, and is covered by the plan of its main shop.
ALTER TABLE applications ADD COLUMN branch_of TEXT REFERENCES businesses;
ALTER TABLE businesses ADD COLUMN parent TEXT REFERENCES businesses;
CREATE INDEX branches ON businesses(parent) WHERE parent IS NOT NULL;
DROP TRIGGER approve;
CREATE TRIGGER approve AFTER UPDATE OF status ON applications WHEN NEW.status='approved'
BEGIN
 INSERT INTO businesses(id,trial_end,parent) VALUES(NEW.id,0,NEW.branch_of);
 INSERT INTO memberships VALUES(NEW.applicant,NEW.id,'owner');
END;
DROP VIEW active_shops;
CREATE VIEW paid_shops AS SELECT id FROM businesses WHERE suspended=0 AND (
 (status='trialing' AND trial_end>unixepoch()*1000)
 OR (status='active' AND period_end>unixepoch()*1000)
 OR free_until>unixepoch()*1000);
CREATE VIEW active_shops AS SELECT * FROM businesses WHERE suspended=0 AND
 (id IN (SELECT id FROM paid_shops) OR parent IN (SELECT id FROM paid_shops));
-- A boost lifts one deal to the top of nearby results. It starts when Stripe confirms the payment.
ALTER TABLE settings ADD COLUMN boost_pence INTEGER NOT NULL DEFAULT 200;
ALTER TABLE settings ADD COLUMN boost_hours INTEGER NOT NULL DEFAULT 24;
CREATE TABLE boosts (
 id TEXT PRIMARY KEY, deal TEXT NOT NULL REFERENCES deals, business TEXT NOT NULL REFERENCES businesses,
 pence INTEGER NOT NULL, hours INTEGER NOT NULL, created INTEGER NOT NULL,
 paid INTEGER, until INTEGER NOT NULL DEFAULT 0, refunded INTEGER
);
CREATE INDEX boosts_on ON boosts(deal,until);
