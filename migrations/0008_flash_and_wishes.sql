-- Where a customer wants to hear about flash deals. Empty until they ask for it.
ALTER TABLE profiles ADD COLUMN near_lat REAL;
ALTER TABLE profiles ADD COLUMN near_lng REAL;
ALTER TABLE profiles ADD COLUMN near_name TEXT;
-- Products a customer wants to hear about, from the list in lib/products.ts.
CREATE TABLE wishes (profile TEXT NOT NULL REFERENCES profiles, product TEXT NOT NULL, PRIMARY KEY(profile,product));
CREATE INDEX wished ON wishes(product);
