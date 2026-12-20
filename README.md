# Wanderlust

Wanderlust is a vacation-rental app built with Express, MongoDB, and server-rendered EJS. Guests can find and request stays. Hosts can publish listings, manage availability, and respond to booking requests.

## What you can do

- **Find a stay.** Search by destination, keyword, category, guest count, dates, base nightly rate, or total stay budget. With dates selected, search shows the estimated stay total and excludes confirmed stays and host-blocked dates.
- **Book a stay.** Review the price and send a request to the host. Use **My Trips** to follow its status, withdraw a pending request, or cancel an upcoming confirmed stay before check-in.
- **Host a property.** Start from **Host a Home** or **My Listings**. Save and preview a private draft, set guest capacity and room details, choose amenities, and manage up to eight photos. Reorder saved photos and choose the cover image before publishing.
- **Manage availability.** In **Availability Calendar**, hosts can see booked and open nights and block dates. In **Host Bookings**, they can accept or decline pending requests and cancel upcoming stays. MongoDB prevents overlapping confirmations and host blocks for the same nights.
- **Set straightforward prices.** Hosts enter a nightly rate and an optional one-time cleaning fee that defaults to ₹0. Search, the host preview, and booking quotes use the same calculation. New requests save the price breakdown so later pricing changes do not change the quoted amount.
- **Set a map location.** Hosts can search for a place and move the map pin before saving. Public listings show an approximate area. If the host provides an exact address, the confirmed guest sees it in **My Trips** before checkout. Listings without a saved pin still show the city and country.
- **Get booking updates and leave reviews.** Booking status changes appear in **Booking Notifications**. Pending requests expire after 48 hours or at the end of the check-in date in UTC, whichever comes first. Signed-in users can also rate and review published listings.
- **Use Gemini assistance.** With a Gemini key configured, guests can turn a plain-language search into editable filters. Hosts can generate and review listing title and description drafts.

## Run locally

Use Node.js 20.5.0, as pinned in `package.json`, and a running MongoDB instance or an Atlas connection. Use Cloudinary credentials to enable photo uploads.

1. Install the locked dependencies from the repository root.

   ```sh
   npm ci
   ```

2. Create a `.env` file next to `app.js`. Replace the placeholders with your own credentials.

   ```env
   ATLASPASSWORD=mongodb://127.0.0.1:27017/wanderlust
   SECRET=replace_with_a_long_random_session_secret
   CLOUD_NAME=your_cloudinary_cloud_name
   CLOUD_API_KEY=your_cloudinary_api_key
   CLOUD_API_SECRET=your_cloudinary_api_secret

   # Optional integrations
   GEMINI_API_KEY=
   GEMINI_MODEL=gemini-3.5-flash-lite
   OPEN_METEO_API_KEY=
   ```

   | Variable | Purpose |
   |---|---|
   | `ATLASPASSWORD` | The full MongoDB URI for listings, bookings, and sessions. If omitted, the app uses the local URI above. |
   | `SECRET` | The session-signing secret. Set a unique value for deployments. |
   | `CLOUD_NAME`, `CLOUD_API_KEY`, `CLOUD_API_SECRET` | Cloudinary settings for listing photo uploads. |
   | `GEMINI_API_KEY` | Optional key for AI search and listing copy. |
   | `GEMINI_MODEL` | Optional Gemini model override. Defaults to `gemini-3.5-flash-lite`. |
   | `OPEN_METEO_API_KEY` | Optional key for the customer geocoding endpoint. Without a key, the app uses the public Open-Meteo geocoding endpoint for place suggestions. |

   When `NODE_ENV=production`, supply these values through the deployment environment because the app only loads `.env` outside production.

3. Start the server.

   ```sh
   node app.js
   ```

   Open [localhost:8000](http://localhost:8000). The root page redirects to `/listings`.

### Optional demo data

Run `node init/index.js` against a disposable development database. **This replaces all existing listings and reviews.** The seed script tries the configured MongoDB URI first and falls back to local MongoDB if the connection fails. It leaves booking records in place, so start with a fresh database if you want a clean booking demo.

The seed creates `demo_host` and `traveler_alex` if they do not already exist. Both newly created demo accounts use the local demo password `wanderlust123`.

## Main pages

| Path | Purpose |
|---|---|
| `/`, `/listings` | Browse and search published listings |
| `/listings/new`, `/listings/mine` | Create and manage your listings |
| `/listings/:id` | View a published listing and request a stay |
| `/listings/:id/edit`, `/listings/:id/preview` | Edit and preview a listing as its owner |
| `/trips` | View and manage your booking requests and stays |
| `/hosting/bookings` | Respond to requests and manage confirmed stays |
| `/hosting/availability` | View or block nights on your listings |
| `/booking-notifications` | View in-app booking activity |
| `/signup`, `/login` | Create an account or sign in |
| `/health` | Check that the HTTP server is responding |

## Project layout

```text
app.js          Express entry point, middleware, and route registration
routes/         Listing, booking, review, and authentication routes
controllers/    Request handlers and host or guest workflows
models/         Mongoose models for listings, bookings, users, and reviews
schema.js       Joi validation rules
views/          EJS pages, layouts, and shared components
public/         Styles and browser scripts
utils/          Shared pricing, date, media, and Gemini helpers
init/           Development seed data and script
```

The main stack is Node.js, Express, MongoDB, Mongoose, EJS, and Bootstrap. Passport handles authentication, `connect-mongo` stores sessions, and Multer and Cloudinary handle uploads. Maps use Leaflet and OpenStreetMap tiles, with place suggestions from Open-Meteo geocoding.

`npm test` is a placeholder. For a quick manual check, publish a listing as a host, request a stay from a second account, accept it as the host, and check that it appears as confirmed in **My Trips** and unavailable for overlapping dates.

## License

ISC, as declared in `package.json`.
