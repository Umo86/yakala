# Yakala

Yakala is a bilingual local deals marketplace. Customers pay in the shop. Only business owners use Stripe, with a separate subscription for each approved business.

## Local demo

Use Node 24 and pnpm 11. Run `pnpm install --frozen-lockfile`, `pnpm build` and `pnpm start`. The default build is a static demonstration with synthetic shops and per-tab applications and listings. Never enter real contact or payment details in the demo. The static export alone cannot run billing.

Run `pnpm test` for SQLite and mocked Stripe tests. Run `pnpm e2e` with Chrome installed and the demo running on port 8787. Use TEST_URL to change the URL.

## Cloudflare backend

Use wrangler.backend.jsonc for the Worker and D1. The default wrangler.jsonc and deploy script are for the demo only. Keep the demo and connected Worker on separate deployments. Change the backend Worker name before deploying to avoid replacing the demo.

1. Run `pnpm exec wrangler d1 migrations apply yakala --local -c wrangler.backend.jsonc` for local development. For a hosted environment create a D1 database called yakala, replace local-yakala with its ID and apply migrations with --remote in the intended account.
2. On the hosted domain protect /api/private/* using Cloudflare Access with the intended sign-in policy. Leave /api/marketplace and /api/stripe/webhook public. Set ACCESS_TEAM to the team slug and ACCESS_AUD to the application audience. The Worker checks signed identity tokens. After a trusted reviewer signs in, verify their profile ID and grant is_admin=1 for that ID in D1. Approval cannot be performed by the applicant.
3. Use Stripe sandbox price price_1Um1muRpfc7S9gNw1O1XOK83 on the Yakala.co.uk sandbox. Configure the Stripe customer portal to support payment method updates and cancellation. Subscribe a signed webhook at https://YOUR-HOST/api/stripe/webhook to checkout.session.completed, customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, invoice.paid and invoice.payment_failed.
4. Run `pnpm exec wrangler secret put STRIPE_SECRET_KEY -c wrangler.backend.jsonc` and repeat for STRIPE_WEBHOOK_SECRET. Use test credentials only. For local development keep credentials in ignored .dev.vars. Never put secrets in frontend variables. Enable Stripe trial reminders and payment recovery in the sandbox and verify email settings.
5. Set NEXT_PUBLIC_WORKER=1 at build time and run `pnpm build`. Run `pnpm exec wrangler types -c wrangler.backend.jsonc` after configuration changes. Check `pnpm exec wrangler deploy --dry-run -c wrangler.backend.jsonc` before deploying the connected build using the same command without --dry-run. Test the hosted flow with a sandbox card before enabling any public signups.

## Trial and access

Approval grants the owner role. Stripe-hosted subscription Checkout requires a card and uses a three-calendar-month trial in London time. To ensure a full three months, the trial end is calculated from the Checkout session expiry, 40–50 minutes after opening. This can add up to 50 minutes. Stripe shows the intended payment date. No upfront line items or one-time charges are configured. Stripe keeps card details. A bank may display a temporary verification hold. The subscription renews at £29.99 monthly unless cancelled before the trial ends.

Only a verified webhook followed by a current Stripe subscription lookup grants publishing. A return URL grants nothing. Past due and expired accounts lose visibility. A cancelled subscription cannot automatically claim another trial. Returning owners currently need manual support. Verify cancellation, renewal, declined payment, duplicate event delivery and any VAT obligations before launch. Live keys are deliberately blocked.

## Current scope

Applications, review, marketplace filters, postcode search, mapping, listing management and test billing are implemented. Maps use OpenStreetMap by default with an optional public Mapbox token. Postcodes are looked up with postcodes.io. The listing feed is capped at 50 entries. QR reservations, notifications and full operational dashboards remain future work.

## Vendor profiles

On Explore, select a featured shop or nearby shop. All shops searches the current feed by business name and address. Each #shop/ link shows the shop’s available listings across both deal types, independent of feed filters. Shops without a listing in the active feed do not appear. The first nearby shop is featured by default.

In Sign in → Manage deals → Shop profile, owners can change public hours, a description and an optional public phone number. Approved names, addresses, categories and logos come from the application. The application phone stays private. Only owners can update a real profile. In the demo, edits and new listings stay in the current tab, so shared links to sample shops show default details on another device.
