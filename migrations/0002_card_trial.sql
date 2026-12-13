DROP VIEW active_shops;
CREATE VIEW active_shops AS SELECT * FROM businesses WHERE
 (status='trialing' AND trial_end>unixepoch()*1000)
 OR (status='active' AND period_end>unixepoch()*1000);
DROP TRIGGER approve;
CREATE TRIGGER approve AFTER UPDATE OF status ON applications WHEN NEW.status='approved'
BEGIN
 INSERT INTO businesses(id,trial_end) VALUES(NEW.id,0);
 INSERT INTO memberships VALUES(NEW.applicant,NEW.id,'owner');
END;
