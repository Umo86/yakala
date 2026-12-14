-- What a reservation saved, fixed when it was made.
ALTER TABLE reservations ADD COLUMN original INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reservations ADD COLUMN grams INTEGER NOT NULL DEFAULT 0;
UPDATE reservations SET original=coalesce((SELECT json_extract(details,'$.original') FROM deals WHERE id=deal),price);
-- Refer a friend. "extra_until" allows one more open reservation. "pardons" forgive missed pickups.
ALTER TABLE profiles ADD COLUMN created INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN ref_code TEXT;
ALTER TABLE profiles ADD COLUMN invited_by TEXT REFERENCES profiles;
ALTER TABLE profiles ADD COLUMN ref_paid INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN extra_until INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN pardons INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX by_ref ON profiles(ref_code) WHERE ref_code IS NOT NULL;
CREATE INDEX by_inviter ON profiles(invited_by) WHERE invited_by IS NOT NULL;
ALTER TABLE settings ADD COLUMN referral_reward TEXT NOT NULL DEFAULT 'slot' CHECK(referral_reward IN ('off','slot','pardon'));
ALTER TABLE settings ADD COLUMN referral_days INTEGER NOT NULL DEFAULT 30;
-- A pause outlives a deleted account. Only a keyed hash of the address is kept, until the pause ends.
CREATE TABLE bars (hash TEXT PRIMARY KEY, until INTEGER NOT NULL);
CREATE TABLE reviews (
 id INTEGER PRIMARY KEY, reservation TEXT NOT NULL UNIQUE REFERENCES reservations, business TEXT NOT NULL REFERENCES businesses,
 customer TEXT NOT NULL REFERENCES profiles, stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5), words TEXT NOT NULL,
 reply TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, reported INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX shop_reviews ON reviews(business,hidden,created);
CREATE INDEX own_reviews ON reviews(customer);
ALTER TABLE strikes ADD COLUMN appeal TEXT;
ALTER TABLE strikes ADD COLUMN appealed INTEGER;
ALTER TABLE strikes ADD COLUMN answer TEXT;
-- Stamp cards. A full card becomes a reward that keeps the wording it was earned with.
ALTER TABLE businesses ADD COLUMN stamp_goal INTEGER NOT NULL DEFAULT 0;
ALTER TABLE businesses ADD COLUMN stamp_reward TEXT NOT NULL DEFAULT '';
CREATE TABLE cards (
 profile TEXT NOT NULL REFERENCES profiles, business TEXT NOT NULL REFERENCES businesses, stamps INTEGER NOT NULL,
 PRIMARY KEY(profile,business)
);
CREATE TABLE rewards (
 id TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles, business TEXT NOT NULL REFERENCES businesses,
 words TEXT NOT NULL, code TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER
);
CREATE INDEX own_rewards ON rewards(profile);
CREATE INDEX reward_code ON rewards(business,code);
-- Reward codes start with S, which reservation codes never contain.
CREATE TRIGGER give_stamp AFTER UPDATE OF status ON reservations
WHEN OLD.status='reserved' AND NEW.status='collected'
 AND EXISTS (SELECT 1 FROM businesses WHERE id=NEW.business AND stamp_goal>0 AND instr(features,'"stamps"')>0)
 AND NOT EXISTS (SELECT 1 FROM memberships WHERE profile=NEW.customer AND business=NEW.business)
BEGIN
 INSERT INTO cards VALUES(NEW.customer,NEW.business,1) ON CONFLICT(profile,business) DO UPDATE SET stamps=stamps+1;
 INSERT INTO rewards(id,profile,business,words,code,created)
  SELECT lower(hex(randomblob(16))),c.profile,c.business,b.stamp_reward,'S'||
   substr('ACDEFGHJKLMNPQRTUVWXY34679',1+(random()&15),1)||substr('ACDEFGHJKLMNPQRTUVWXY34679',11+(random()&15),1)||
   substr('ACDEFGHJKLMNPQRTUVWXY34679',1+(random()&15),1)||substr('ACDEFGHJKLMNPQRTUVWXY34679',11+(random()&15),1)||
   substr('ACDEFGHJKLMNPQRTUVWXY34679',1+(random()&15),1),NEW.settled
  FROM cards c JOIN businesses b ON b.id=c.business WHERE c.profile=NEW.customer AND c.business=NEW.business AND c.stamps>=b.stamp_goal;
 INSERT INTO notices(profile,kind,ref,data,created) SELECT NEW.customer,'reward','reward:'||NEW.id,
  json_object('title',b.stamp_reward,'shop',json_extract(a.details,'$.name')),NEW.settled
  FROM cards c JOIN businesses b ON b.id=c.business JOIN applications a ON a.id=b.id
  WHERE c.profile=NEW.customer AND c.business=NEW.business AND c.stamps>=b.stamp_goal;
 UPDATE cards SET stamps=stamps-(SELECT stamp_goal FROM businesses WHERE id=NEW.business)
  WHERE profile=NEW.customer AND business=NEW.business AND stamps>=(SELECT stamp_goal FROM businesses WHERE id=NEW.business);
END;
CREATE TRIGGER pay_referral AFTER UPDATE OF status ON reservations
WHEN OLD.status='reserved' AND NEW.status='collected'
 AND EXISTS (SELECT 1 FROM profiles WHERE id=NEW.customer AND invited_by IS NOT NULL AND ref_paid=0)
 AND (SELECT referral_reward FROM settings)<>'off'
 AND NOT EXISTS (SELECT 1 FROM memberships WHERE profile=NEW.customer AND business=NEW.business)
BEGIN
 UPDATE profiles SET extra_until=MAX(extra_until,NEW.settled)+(SELECT referral_days FROM settings)*86400000
  WHERE id=(SELECT invited_by FROM profiles WHERE id=NEW.customer) AND (SELECT referral_reward FROM settings)='slot';
 UPDATE profiles SET pardons=pardons+1
  WHERE id=(SELECT invited_by FROM profiles WHERE id=NEW.customer) AND (SELECT referral_reward FROM settings)='pardon';
 INSERT INTO notices(profile,kind,ref,data,created) SELECT p.invited_by,'ref_'||s.referral_reward,'friend:'||p.id,'{}',NEW.settled
  FROM profiles p JOIN settings s WHERE p.id=NEW.customer;
 UPDATE profiles SET ref_paid=1 WHERE id=NEW.customer;
END;
-- A forgiven pickup is recorded as an already removed strike, and the notice says so.
DROP TRIGGER give_strike;
DROP TRIGGER notice_settled;
CREATE TRIGGER give_strike AFTER UPDATE OF status ON reservations
WHEN OLD.status='reserved' AND NEW.status IN ('expired','no_show')
BEGIN
 INSERT INTO strikes(customer,reservation,created,expires,waived)
  SELECT NEW.customer,NEW.id,NEW.settled,NEW.settled+strike_days*86400000,(SELECT pardons>0 FROM profiles WHERE id=NEW.customer) FROM settings;
 INSERT INTO notices(profile,kind,ref,data,created) SELECT NEW.customer,CASE WHEN s.waived=1 THEN 'pardoned' ELSE NEW.status END,
  NEW.status||':'||NEW.id,json_object('title',NEW.title,'shop',json_extract(a.details,'$.name')),NEW.settled
  FROM applications a JOIN strikes s ON s.reservation=NEW.id WHERE a.id=NEW.business;
 UPDATE profiles SET pardons=pardons-1 WHERE id=NEW.customer AND pardons>0;
 UPDATE profiles SET banned_until=MAX(banned_until,NEW.settled+(SELECT ban_days FROM settings)*86400000)
  WHERE id=NEW.customer AND (SELECT waived FROM strikes WHERE reservation=NEW.id)=0
   AND (SELECT count(*) FROM strikes WHERE customer=NEW.customer AND waived=0 AND expires>NEW.settled)
    >=(SELECT strike_limit FROM settings);
END;
CREATE TRIGGER notice_settled AFTER UPDATE OF status ON reservations
WHEN OLD.status='reserved' AND NEW.status='shop_cancelled'
BEGIN
 INSERT INTO notices(profile,kind,ref,data,created) SELECT NEW.customer,NEW.status,NEW.status||':'||NEW.id,
  json_object('title',NEW.title,'shop',json_extract(details,'$.name')),NEW.settled FROM applications WHERE id=NEW.business;
END;
