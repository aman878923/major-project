# AGENTS.md

Wanderlust — Express + Mongoose + EJS vacation-rental app (Airbnb clone). MVC layout: `routes/` → `controllers/` → `models/`, server-rendered EJS views with `ejs-mate` layouts.

## Commands

- **Run server**: `node app.js` — port **8000 is hardcoded** (no `PORT` env var), entry is `app.js` even though `package.json` `main` points to a nonexistent `index.js`.
- **Seed DB**: `node init/index.js` — **destructive**: wipes all listings and reviews. Tries Atlas first, falls back to local MongoDB. Creates demo users `demo_host` / `traveler_alex` (both password `wanderlust123`).
- **No tests**: `npm test` is a placeholder that exits 1. No lint/typecheck/formatter configured — don't invent commands for them.

## Environment (`.env`)

- Required: `ATLASPASSWORD` (Mongo URI), `SECRET` (session secret), `CLOUD_NAME`, `CLOUD_API_KEY`, `CLOUD_API_SECRET`.
- `dotenv` is loaded **only when `NODE_ENV !== "production"`** (app.js:5).
- Fallbacks when missing: local Mongo `mongodb://127.0.0.1:27017/wanderlust`, default session secret (app.js:33-34).

## Architecture & conventions

- Async route handlers must be wrapped in `WrapAsync` (`utils/WrapAsync.js`); unhandled rejection in a route crashes the server.
- Joi schemas live in `schema.js`; `validateListing` is an inline middleware defined in `controllers/listing.js:218` and mounted on create/update routes.
- Auth guards in `middleware.js`: `isLoggedin`, `saveRedirectUrl`, `isOwner`, `isReviewAuthor`. Views rely on `res.locals.currUser`, `success`, `error` (set globally in app.js:162).
- Forms use `methodOverride("_method")` — PUT/DELETE requests go through `?_method=...` query param.
- Images: multer → Cloudinary via `cloudConfig.js` (folder `wandeLust_DEV`). Update/delete controllers manually destroy the old Cloudinary image (controllers/listing.js:148-154, 199-205) — keep that cleanup when touching image logic. URLs get Cloudinary auto-optimization params (`q_auto,f_auto,w_1200`) injected on save.
- Listing `category` is an array; controllers coerce a single string to `[string]`, defaulting to `["trending"]`. Category filtering uses a keyword→regex map in `controllers/listing.js:18-39`.

## Gotchas

- Helmet CSP allowlists specific CDNs in `app.js:53-78` (jsdelivr, unpkg, cloudflare, google fonts, openstreetmap tiles, cloudinary, unsplash). **Any new external script/style/image/font source must be added to the matching allowlist array or the browser blocks it.**
- `express-mongo-sanitize` strips `$`/`.` keys from incoming bodies (app.js:50) — don't pass raw user input containing those into Mongo queries.
- Session store is `connect-mongo` backed by the same `dbUrl`; sessions survive restarts but seeding wipes only listings/reviews, not sessions/users.
- `/health` endpoint exists for uptime monitors (app.js:170).
- Node version pinned to `20.5.0` via `engines`.

## Notes

- `agent.md` at repo root is an older, longer reference guide with overlapping content; `AGENTS.md` is the authoritative version.
- No CI workflows, no `opencode.json`, no other instruction files.