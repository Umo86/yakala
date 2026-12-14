-- First pick: until this moment a customer can reserve scheduled deals a day before they open.
ALTER TABLE profiles ADD COLUMN early_until INTEGER NOT NULL DEFAULT 0;
-- The reward for inviting a friend gains 'early', which both friends get. It replaces the old default.
DROP TRIGGER pay_referral;
ALTER TABLE settings ADD COLUMN friend_reward TEXT NOT NULL DEFAULT 'early' CHECK(friend_reward IN ('off','slot','pardon','early'));
UPDATE settings SET friend_reward=referral_reward WHERE referral_reward<>'slot';
ALTER TABLE settings DROP COLUMN referral_reward;
ALTER TABLE settings RENAME COLUMN friend_reward TO referral_reward;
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
 UPDATE profiles SET early_until=MAX(early_until,NEW.settled)+(SELECT referral_days FROM settings)*86400000
  WHERE id IN (NEW.customer,(SELECT invited_by FROM profiles WHERE id=NEW.customer)) AND (SELECT referral_reward FROM settings)='early';
 INSERT INTO notices(profile,kind,ref,data,created) SELECT p.invited_by,'ref_'||s.referral_reward,'friend:'||p.id,'{}',NEW.settled
  FROM profiles p JOIN settings s WHERE p.id=NEW.customer;
 INSERT INTO notices(profile,kind,ref,data,created) SELECT NEW.customer,'ref_welcome','welcome','{}',NEW.settled
  FROM settings WHERE referral_reward='early';
 UPDATE profiles SET ref_paid=1 WHERE id=NEW.customer;
END;
-- Offers with a limit are counted when the customer uses them in the shop. "day" is the London date.
CREATE TABLE offer_uses (
 id INTEGER PRIMARY KEY, deal TEXT NOT NULL REFERENCES deals, profile TEXT NOT NULL REFERENCES profiles,
 day TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX uses_of_deal ON offer_uses(deal,profile);
CREATE INDEX uses_by_profile ON offer_uses(profile);
