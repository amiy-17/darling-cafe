# Darling’s Cafe 2.0

A premium café website and management system, inspired by Amiy Singh’s original 2021 Darling’s Cafe project. Built with responsive HTML, CSS, ES modules, Cloudflare Pages Functions and D1.

## What works

- Responsive café homepage, searchable/faceted menu with vegetarian filter, today’s specials
- Persistent order bag, pickup checkout, private reference and order tracking
- Online table requests with date, time, guest count and occasion; status tracking
- Customer contact requests
- Password-protected staff portal: overview, orders, reservations, menu management (new products, categories, product photos, prices, availability and specials), customer messages
- Live Cloudflare D1 persistence, plus a browser-local portfolio demo and Node SQLite development server
- Server-side validation and price calculations; public tracking returns no contact details

This is an independently styled recreation of the user's original project. The original menu listings and historical prices are adapted from the supplied project; new main-course prices, hours and some descriptions are sample data. Product photography is supplied with the existing project; check redistribution rights before publishing those files publicly. No real customer data is included.

## Run locally

Node.js 22.13+ (24 recommended). No runtime dependencies.

```sh
npm run demo
```

Open http://localhost:8788. Demo mode uses fictional test details and browser-local storage. Its staff dashboard only accesses data in that browser.

For full local database mode, set a new long password in your shell before starting (never commit the password).

```sh
export ADMIN_PASSWORD='replace-with-a-new-long-random-password'
npm run dev
```

The server creates a local SQLite database, which is ignored by Git. Use the Staff portal in the website footer to sign in. Windows PowerShell users can use `$env:ADMIN_PASSWORD = 'your-new-secret'` instead of export. The provided server is for local development, not public hosting.

```sh
npm run build
npm test
```

## Deploy the full version to Cloudflare Pages from GitHub

Create a **new** GitHub repository (suggested name `darling-cafe`), so the older website is preserved. Push this project to the new repository, keeping `public/`, `functions/`, and `migrations/` at the repository root.

1. In Cloudflare, open **Workers & Pages**, create a Pages project, and connect the GitHub repository.
2. Choose the `main` production branch. Framework preset: None. Leave the build command blank; output directory: `public`.
3. Create a Cloudflare **D1** database named `darling-cafe`. Run the SQL migrations in `migrations/` in filename order using its D1 console or the Cloudflare CLI.
4. In the Pages project's production **Settings → Bindings**, add a D1 database binding with variable name exactly `DB`, selecting the new D1 database.
5. In **Settings → Variables and Secrets**, add an encrypted secret named `ADMIN_PASSWORD`. Use a unique randomly generated password of at least 16 characters, and store it privately in your password manager.
6. Redeploy and verify `/api/health` returns `{"ready":true}`. Test the menu, place a fictional order, request a fictional reservation, and update their statuses in the Staff portal. Test access in a separate browser.

To run your schema through the Cloudflare CLI after authentication:

```sh
npx wrangler d1 execute darling-cafe-db --remote --file=migrations/0001_initial.sql
npx wrangler d1 execute darling-cafe-db --remote --file=migrations/0002_custom_products.sql
```

Official Cloudflare documentation:
- https://developers.cloudflare.com/pages/get-started/git-integration/
- https://developers.cloudflare.com/pages/functions/bindings/
- https://developers.cloudflare.com/d1/cli-commands/

The source repo may be public while secrets and the D1 database remain private. Configure preview with a **separate** D1 database and secret if you use preview environments. No secret should ever be committed to Git.

## Optional GitHub Pages demo

GitHub Pages hosts static files only; it cannot run Pages Functions or D1. If you want a second portfolio preview, publish the contents of the `public/` directory with a GitHub Pages workflow. The website detects that the API is unavailable and clearly indicates browser-local demo mode. Use Cloudflare as the full-stack live website.

## Catalogue management

Open Staff portal → Menu management → Add product. Enter a name, category (existing or new), description, INR price, optional image, vegetarian flag, available flag and featured flag. The new product is persisted in D1 and appears on the customer menu. To mark any product sold out, uncheck Available and save; check Available again to restock it. Existing products and historical orders are preserved. New product photos are resized in the browser and publicly served from a dedicated image endpoint.

## Scope and production checklist

This is an MVP. The checkout is pay-at-pickup, not a real payment gateway; reservations are requests that staff confirm manually. There is no automated allocation or double-booking guarantee, payment processing, email/SMS sending, inventory tracking by ingredient, or individual staff roles. The dashboard displays up to the most recent 1,000 records per request type.

Before accepting real customer information: replace sample menu/prices/hours and verify photos; add a privacy notice and a retention/deletion policy; use Cloudflare Access and individual staff identities in place of the shared MVP password; add rate limiting and anti-spam protection (e.g., Turnstile) to public write endpoints; set up backups and monitor the API; review accessibility and complete live browser and cross-device testing. The local test suite tests API behavior using SQLite and does not replace a deployed Cloudflare smoke test.
