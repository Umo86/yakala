CREATE UNIQUE INDEX profile_email ON profiles(email);
ALTER TABLE profiles ADD COLUMN banned_until INTEGER NOT NULL DEFAULT 0;
CREATE TABLE settings (
 id INTEGER PRIMARY KEY CHECK(id=1), max_open INTEGER NOT NULL, strike_limit INTEGER NOT NULL,
 strike_days INTEGER NOT NULL, ban_days INTEGER NOT NULL
);
INSERT INTO settings VALUES(1,3,3,30,7);
CREATE TABLE login_codes (
 id TEXT PRIMARY KEY, email TEXT NOT NULL, ip TEXT NOT NULL, hash TEXT NOT NULL,
 created INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX login_email ON login_codes(email,created);
CREATE INDEX login_ip ON login_codes(ip,created);
CREATE TABLE sessions (hash TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles, expires INTEGER NOT NULL);
ALTER TABLE deals ADD COLUMN created INTEGER NOT NULL DEFAULT 0;
ALTER TABLE deals ADD COLUMN stock INTEGER CHECK(stock>=0);
UPDATE deals SET stock=json_extract(details,'$.stock');
CREATE TABLE reservations (
 id TEXT PRIMARY KEY, deal TEXT NOT NULL REFERENCES deals, business TEXT NOT NULL REFERENCES businesses,
 customer TEXT NOT NULL REFERENCES profiles, quantity INTEGER NOT NULL CHECK(quantity>0), price INTEGER NOT NULL,
 title TEXT NOT NULL, created INTEGER NOT NULL, starts INTEGER NOT NULL, expires INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','collected','cancelled','expired','no_show','shop_cancelled')),
 settled INTEGER, code TEXT NOT NULL, nonce TEXT NOT NULL UNIQUE
);
CREATE UNIQUE INDEX open_code ON reservations(business,code) WHERE status='reserved';
CREATE INDEX due ON reservations(expires) WHERE status='reserved';
CREATE INDEX by_customer ON reservations(customer,created);
CREATE INDEX by_business ON reservations(business,created);
CREATE TABLE strikes (
 id INTEGER PRIMARY KEY, customer TEXT NOT NULL REFERENCES profiles, reservation TEXT NOT NULL UNIQUE REFERENCES reservations,
 created INTEGER NOT NULL, expires INTEGER NOT NULL, waived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX strike_customer ON strikes(customer,expires);
CREATE TRIGGER take_stock AFTER INSERT ON reservations
BEGIN
 UPDATE deals SET stock=stock-NEW.quantity WHERE id=NEW.deal;
END;
CREATE TRIGGER return_stock AFTER UPDATE OF status ON reservations
WHEN OLD.status='reserved' AND NEW.status IN ('cancelled','expired','no_show')
BEGIN
 UPDATE deals SET stock=stock+NEW.quantity WHERE id=NEW.deal;
END;
CREATE TRIGGER give_strike AFTER UPDATE OF status ON reservations
WHEN OLD.status='reserved' AND NEW.status IN ('expired','no_show')
BEGIN
 INSERT INTO strikes(customer,reservation,created,expires)
  SELECT NEW.customer,NEW.id,NEW.settled,NEW.settled+strike_days*86400000 FROM settings;
 UPDATE profiles SET banned_until=MAX(banned_until,NEW.settled+(SELECT ban_days FROM settings)*86400000)
  WHERE id=NEW.customer AND (SELECT count(*) FROM strikes WHERE customer=NEW.customer AND waived=0 AND expires>NEW.settled)
   >=(SELECT strike_limit FROM settings);
END;
