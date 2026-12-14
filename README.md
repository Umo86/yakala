# Yakala

Yakala is a bilingual local deals marketplace. Customers pay in the shop. Only business owners use Stripe, with a separate subscription for each approved business.

## Local demo

Use Node 24 and pnpm 11. Run `pnpm install --frozen-lockfile`, `pnpm build` and `pnpm start`. The default build is a static demonstration with synthetic shops and per-tab applications and listings. Never enter real contact or payment details in the demo. The static export alone cannot run billing.

Run `pnpm test` for SQLite and mocked Stripe tests. Run `pnpm e2e` with Chrome installed and the demo running on port 8787. Use TEST_URL to change the URL.

## Cloudflare backend

Use wrangler.backend.jsonc for the Worker and D1. The default wrangler.jsonc and deploy script are for the demo only. Keep the demo and connected Worker on separate deployments. The backend Worker is called yakala-app so it cannot replace the demo.

1. Run `pnpm exec wrangler d1 migrations apply yakala --local -c wrangler.backend.jsonc` for local development. For a hosted environment create a D1 database called yakala, replace local-yakala with its ID and apply migrations with --remote in the intended account.
2. Customers and shops sign in with an emailed 6-digit code. Set the APP_SECRET secret to at least 32 random characters. It signs QR codes and sign-in codes, so changing it invalidates both. Add the domain to Cloudflare Email Sending (needs Workers Paid) and set EMAIL_FROM to an address on it. Google and Apple sign-in are optional, and each button appears once its secrets are set. Google: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, and register https://YOUR-HOST/api/auth/google/callback. Apple: set APPLE_CLIENT_ID (the Services ID), APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY (the text of the .p8 file), and register https://YOUR-HOST/api/auth/apple/callback. Apple needs HTTPS, so it does not work on localhost. Customers can hide their address from Yakala, so register the email domain with Apple or their emails will not arrive. After a trusted reviewer signs in, verify their profile ID and grant is_admin=1 for that ID in D1. Approval cannot be performed by the applicant. Create an R2 bucket called yakala-media for photos and logos.
3. Use Stripe sandbox price price_1Um1muRpfc7S9gNw1O1XOK83 on the Yakala.co.uk sandbox. Configure the Stripe customer portal to support payment method updates and cancellation. Subscribe a signed webhook at https://YOUR-HOST/api/stripe/webhook to checkout.session.completed, customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, invoice.paid and invoice.payment_failed.
4. Run `pnpm exec wrangler secret put STRIPE_SECRET_KEY -c wrangler.backend.jsonc` and repeat for STRIPE_WEBHOOK_SECRET. Use test credentials only. For local development keep credentials in ignored .dev.vars. Never put secrets in frontend variables. Enable Stripe trial reminders and payment recovery in the sandbox and verify email settings.
5. Set NEXT_PUBLIC_WORKER=1 at build time and run `pnpm build`. Run `pnpm exec wrangler types -c wrangler.backend.jsonc` after configuration changes. Check `pnpm exec wrangler deploy --dry-run -c wrangler.backend.jsonc` before deploying the connected build using the same command without --dry-run. Test the hosted flow with a sandbox card before enabling any public signups.

## Try the connected app locally

1. Copy .dev.vars.example to .dev.vars and fill in APP_SECRET. Run `node scripts/push-key.mjs` and paste the result into VAPID_KEY. Restart Wrangler after changing this file.
2. `pnpm exec wrangler d1 migrations apply yakala --local -c wrangler.backend.jsonc`
3. `node scripts/seed.mjs > .wrangler/seed.sql` then `pnpm exec wrangler d1 execute yakala --local -c wrangler.backend.jsonc --file .wrangler/seed.sql`. Sample deals last a few hours, so run this again when they end. Never run it with --remote.
4. Build with NEXT_PUBLIC_WORKER=1, then `pnpm exec wrangler dev -c wrangler.backend.jsonc --port 8790`.

Sign-in codes are printed in the Wrangler window, not emailed. Sample accounts are owner@yakala.test, staff@yakala.test and admin@yakala.test. Any other address becomes a new customer. Local development does not run the expiry job by itself, but opening any reservation screen settles overdue ones. To test in Chrome, send Wrangler's output to a file and run `pnpm e2e connected` with TEST_URL and SERVER_LOG set to the address and that file.

## Reservation rules

Customers may hold 3 open reservations. A missed pickup or a no-show adds a strike for 30 days, and 3 strikes pause reservations for 7 days. Admins can change these numbers in the admin panel. Customers can cancel free until time runs out. A shop cancellation never adds a strike, and its stock is not put back on sale. Scanning a code close to the deadline allows 5 more minutes to pay, but never past a use-by date. Stock, strikes and bans are applied by database triggers so two customers cannot get the same last item.

## Private test site

wrangler.test.jsonc publishes the connected app as yakala-claude, with its own D1 database and secrets. Every request, pages included, must carry a valid Cloudflare Access pass; worker/gate.ts checks it and refuses everyone while TEAM_DOMAIN or POLICY_AUD is empty. Photo uploads need an R2 bucket called yakala-claude-media; enable R2 in the dashboard and create it before deploying with this file. Until then, deploy from a temporary copy without the r2_buckets line; photo uploads will fail.

Who can get in is set by the "Yakala testers" policy in Cloudflare: Zero Trust → Access controls → Policies. It lists single email addresses; never use an "email domain" rule for a public provider such as outlook.com. The policy is attached to the Worker under its Access tab, with the scope All traffic.

The test site cannot send email. Invited testers see their sign-in code on screen, for their own address or any address ending in @yakala.test. That includes admin@yakala.test, so everyone invited can act as an admin. Never set TEST_SITE on the real site.

To publish: build with NEXT_PUBLIC_WORKER=1, then run `wrangler deploy -c wrangler.test.jsonc`. Apply new migrations with `wrangler d1 migrations apply yakala-claude --remote -c wrangler.test.jsonc`. `node scripts/seed.mjs 14` prints sample deals that last 14 days.

## Notifications

Customers hear when a reservation is confirmed, about to run out, expired, marked as not collected or cancelled by the shop, and when a strike is removed. They can follow shops, save searches and wait for sold-out deals. Everything appears in the in-app list. Phone alerts use Web Push and need the VAPID_KEY secret. The push itself is empty; the phone fetches the wording from Yakala, so push services never see it. On iPhone the app must first be added to the home screen.

Follower messages are off until the shop owner turns them on under Optional features, and are limited to one every 3 hours per shop. Saved searches send at most 5 messages a day per customer. Reminders depend on the job that runs every minute, so locally trigger it with `curl "http://localhost:8790/cdn-cgi/local/scheduled?cron=*+*+*+*+*"`.

## Reviews, rewards and personal data

These live in worker/perks.ts and app/perks.tsx; the rules are applied by triggers in migration 0006.

- Reviews: one for each collected reservation, within 90 days, shown without a name. Staff cannot review their own shop. Owners can reply, staff can report, and admins can hide a review with a reason.
- Savings: compares the price paid with the original price. Food weight counts only when the shop enters it on the deal.
- Invite a friend: the person who invited is rewarded when the friend, who must be new, first collects. Admins choose the reward under Settings: one more open reservation for a number of days (the default), one missed pickup forgiven, or none.
- Strike disputes: one for each active strike. Admins either remove the strike or keep it with a reason the customer sees.
- Your data: customers can download a JSON copy or delete their account. Deleting keeps past reservations in the shops' figures, joined only to a random ID, and keeps admin log entries, which can contain an email address. If reservations are paused, a keyed hash of the email is kept until the pause ends. An owner's shop closes too; an active Stripe subscription must be cancelled first.

## Flash deals, product alerts and sharing

- Flash deals are an optional feature for shops: three hours at most, three a day, and never extended once live. Customers who turned on flash alerts within a mile are told, up to three times a day. The place they chose is saved to about 100 metres.
- Customers follow products from the fixed list in lib/products.ts, which also holds the patterns that spot a product in a deal's title. To add a product, add a pattern there and a p_<name> text in both message files.
- The business sign-up page is at `/#business`. Admins can prepare a profile for a shop that has not joined and send its `/#claim/...` link. It stays private unless an admin shows it. A claim is a normal application, and the reviewer sees which number to ring.
- A shop that invites another earns one free month when the new shop posts its first deal. Shops billed through Stripe get one month as credit on the next bill; others get a month of free access.
- Owners and staff are told about each reservation. Shops that have not posted by their usual time (or a time the owner picks) get one reminder that day. Owners are told on the 1st that last month is ready to read.
- Each shop location is looked up once. Later deals reuse it.
- First pick is the default reward for inviting a friend. After the friend's first collection, both can reserve scheduled deals up to 24 hours before they open, for the number of days set under Rules. Flash deals are left out. It only does something when shops use Scheduled deals.
- Offers can repeat on chosen days and London times. With a limit per customer or in total, the customer signs in and taps "Use now" in the shop, which counts one use and shows a 15-minute timer for staff.
- The booking page in a shop profile must be an https address. The food-saving badge counts only collected items that have a weight.
- Owner, admin and other rarely opened screens load when needed (`app/lazy.tsx`). If an update removed their files, the page refreshes itself once. The deals and the main picture start loading before the app does (`lib/install.ts`).
- The install card appears on phones after a reservation or on a return visit, and "Not now" hides it for two months. The account menu always offers it.
- `tests/audit.ts` checks names, labels, contrast, tap size and headings on every screen. It does not replace trying the app with a screen reader.
- `demo/yakala-tanitim-tr.mp4` is filmed from the real app by `scripts/video.mjs`. To film it again after a design change, load the output of `node scripts/seed.mjs 0 video` into the local database, start the connected app with its output going to `.wrangler/dev.log`, then run `node scripts/video.mjs`. It needs Google Chrome.
- The writing helper (`worker/writer.ts`) appears in the deal form once the ANTHROPIC_API_KEY secret is set. It uses Claude Opus 5.5 and stops at 20 drafts per shop and 300 in total in any 24 hours; set a spending limit in the Claude Console too. It leaves out any claim about diet, allergens or freshness that the shop did not write itself.
- A branch is an approved shop with its own deals, staff and page. It has no plan of its own: it is live while its main shop is. The number allowed comes from the plan.
- Categories, plans and the boost price are edited in the admin panel. Whether a category is food is fixed when it is added. The Standard plan uses `STRIPE_PRICE`, so keep its amount the same in Stripe. Changing a plan's price creates a new Stripe price for new shops only.
- A boost is a one-off Stripe payment that starts when the `checkout.session.completed` webhook arrives. It lifts the deal for customers within 3 miles in the default order, marked as sponsored. If the deal has already ended, the payment is refunded.
- "Most wanted" shows shops how many customers want each product, never who they are or what they typed.
- Every deal has a link (#deal/<id>), a WhatsApp button and a story-sized picture for Instagram, drawn on the phone by lib/share.ts.

## Food safety

- Food cannot be posted past its use-by date. Somebody must confirm the date each time a food deal is posted or changed, including from a template; deals.confirmed and deals.confirmed_by record when and who.
- Food businesses must confirm that they are registered with their local council when they apply. Shops can add their hygiene rating, which is their own statement and links to the official site.
- "Report a problem" is on every deal and shop page. Every admin is notified, and can remove the deal, suspend the business and answer the customer from the Problems tab. Closed reports are deleted after a year. The code is in worker/safety.ts and app/safety.tsx.
- The About, Terms and Privacy pages are in app/legal.tsx, at #about, #terms and #privacy. Terms and Privacy are drafts: fill in the text in [brackets], have a solicitor check them, then remove the draft notice. Update Privacy whenever the app stores something new.

The seed adds customer@yakala.test, with sample reviews, and a stamp card at Anadolu Bakery.

## Admin panel

Sign in as an admin, then Account → Administrator. Admins can see totals, suspend or restore shops and customers, give a shop free access until a date, show a shop first on the homepage, remove strikes and deals, and change the reservation rules. Every change is written to a log that cannot be edited, in the same transaction as the change.

## Trial and access

Approval grants the owner role. Stripe-hosted subscription Checkout requires a card and uses a three-calendar-month trial in London time. To ensure a full three months, the trial end is calculated from the Checkout session expiry, 40–50 minutes after opening. This can add up to 50 minutes. Stripe shows the intended payment date. No upfront line items or one-time charges are configured. Stripe keeps card details. A bank may display a temporary verification hold. The subscription renews at £29.99 monthly unless cancelled before the trial ends.

Only a verified webhook followed by a current Stripe subscription lookup grants publishing. A return URL grants nothing. Past due and expired accounts lose visibility. A cancelled subscription cannot automatically claim another trial. Returning owners currently need manual support. Verify cancellation, renewal, declined payment, duplicate event delivery and any VAT obligations before launch. Live keys are deliberately blocked.

## Current scope

Applications, review, marketplace filters, postcode search, mapping, listing management and test billing are implemented. Maps use OpenStreetMap by default with an optional public Mapbox token. Postcodes are looked up with postcodes.io. Sign-in, reservations, QR collection, expiry and strikes work in the connected build. The listing feed is capped at 200 entries. Notifications and the admin panel work in the connected build too.

## Vendor profiles

On Explore, select a featured shop or nearby shop. All shops searches the current feed by business name and address. Each #shop/ link shows the shop’s available listings across both deal types, independent of feed filters. Shops without a listing in the active feed do not appear. The first nearby shop is featured by default.

In Sign in → Manage deals → Shop profile, owners can change public hours, a description and an optional public phone number. Approved names, addresses, categories and logos come from the application. The application phone stays private. Only owners can update a real profile. In the demo, edits and new listings stay in the current tab, so shared links to sample shops show default details on another device.

## Optional business tools

Owners switch these on under Manage deals → Optional features; each is off by default and enforced by the Worker (worker/tools.ts).

- Templates: save a deal and repost it. Deals with a use-by or best-before date always ask for new dates.
- Scheduled deals: hidden until the chosen time; the every-minute job then tells followers.
- Surprise bag and automatic price drops: the price falls in four steps to the owner's lowest price (lib/features.ts). A reservation keeps the price at which it was made.

- Stamp cards: one stamp for each collection, whatever the quantity. A full card becomes a reward with its own code, scanned or typed in the same place as reservation codes. A reward keeps the wording it was earned with, even if the owner changes the rule or switches the cards off.

Sales figures, the CSV download, staff invitations and removal are always available to owners, never to staff. The export contains no customer details.

Connected browser tests need fresh sample data and allow five sign-in codes per address per hour. Run them with SERVER_LOG and TEST_URL set and --workers=1.
