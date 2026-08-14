# 🤖 Agent Reference Guide — Wanderlust

This document is a dedicated reference manual for AI agents working on this codebase. It summarizes the architecture, core patterns, coding conventions, and operational workflows.

---

## 🧭 Project Metadata & Tech Stack

- **Application Name**: Wanderlust (Major Project)
- **Primary Runtime**: Node.js (v18+)
- **Server Framework**: Express.js (`app.js`)
- **Database / ODM**: MongoDB with Mongoose (`mongoose`)
- **Session & State**: `express-session`, `connect-mongo` (MongoDB session store)
- **Authentication**: `passport`, `passport-local`, `passport-local-mongoose`
- **View Engine**: EJS with `ejs-mate` layouts and partials
- **Media Storage**: Cloudinary via `multer` and `multer-storage-cloudinary`
- **Validation**: Joi schema validators (`schema.js`)
- **Error Handling**: Custom `ExpressError` & `WrapAsync` wrapper

---

## 📁 Key File Map

| Path | Purpose | Key Notes |
|---|---|---|
| [`app.js`](file:///C:/Users/PC/Documents/personal/major-project/app.js) | Server entry point | Connects MongoDB, sets up session/flash/passport, mounts routes |
| [`cloudConfig.js`](file:///C:/Users/PC/Documents/personal/major-project/cloudConfig.js) | Cloudinary & Multer config | Cloudinary storage config with `wandeLust_DEV` folder |
| [`middleware.js`](file:///C:/Users/PC/Documents/personal/major-project/middleware.js) | Route guards | `isLoggedin`, `saveRedirectUrl`, `isOwner`, `isReviewAuthor` |
| [`schema.js`](file:///C:/Users/PC/Documents/personal/major-project/schema.js) | Joi validation schemas | `listingSchema`, `reviewSchema` |
| [`models/listing.js`](file:///C:/Users/PC/Documents/personal/major-project/models/listing.js) | Listing Model | Refs `Review` array & `User` (owner) |
| [`models/review.js`](file:///C:/Users/PC/Documents/personal/major-project/models/review.js) | Review Model | Post hook: `findOneAndDelete` removes ref from Listing |
| [`models/user.js`](file:///C:/Users/PC/Documents/personal/major-project/models/user.js) | User Model | Uses `passport-local-mongoose` |
| [`controllers/listing.js`](file:///C:/Users/PC/Documents/personal/major-project/controllers/listing.js) | Listing Controller | CRUD operations & keyword search |
| [`controllers/reviewController.js`](file:///C:/Users/PC/Documents/personal/major-project/controllers/reviewController.js) | Review Controller | Review creation and deletion |
| [`controllers/users.js`](file:///C:/Users/PC/Documents/personal/major-project/controllers/users.js) | User Controller | Signup, login, logout |
| [`routes/listings.js`](file:///C:/Users/PC/Documents/personal/major-project/routes/listings.js) | Listing Routes | RESTful routing using `router.route()` |
| [`routes/review.js`](file:///C:/Users/PC/Documents/personal/major-project/routes/review.js) | Review Routes | Nested routes with `{ mergeParams: true }` |
| [`routes/user.js`](file:///C:/Users/PC/Documents/personal/major-project/routes/user.js) | Auth Routes | Login, signup, logout |
| [`views/layouts/boilerplate.ejs`](file:///C:/Users/PC/Documents/personal/major-project/views/layouts/boilerplate.ejs) | Master EJS Layout | Common HTML shell, scripts, CSS |
| [`init/index.js`](file:///C:/Users/PC/Documents/personal/major-project/init/index.js) | DB Seed Script | Seeds sample listings from `data.js` |

---

## 🛡️ Coding Patterns & Conventions

### 1. Route Handlers & Async Errors
All asynchronous controller functions must be wrapped with `WrapAsync`:
```javascript
const WrapAsync = require("../utils/WrapAsync");
router.get("/:id", WrapAsync(listingsController.show));
```

### 2. Request Validation
Server-side validation must be executed via Joi middleware before database mutations:
```javascript
const { listingSchema } = require("../schema.js");
const ExpressError = require("../utils/ExpressError");

validateListing: (req, res, next) => {
  let result = listingSchema.validate(req.body);
  if (result.error) {
    let errMsg = result.error.details.map((el) => el.message).join(",");
    throw new ExpressError(400, errMsg);
  }
  next();
};
```

### 3. Authentication & Authorization Guards
- `isLoggedin`: Checks if `req.isAuthenticated()`. If not, stores `req.originalUrl` in `req.session.redirectUrl` and redirects to `/login`.
- `isOwner`: Verifies that `listing.owner.equals(res.locals.currUser._id)`.
- `isReviewAuthor`: Verifies that `review.author.equals(req.user._id)`.

### 4. File / Image Uploads
- Use `multer({ storage })` from [`cloudConfig.js`](file:///C:/Users/PC/Documents/personal/major-project/cloudConfig.js).
- For new listings: `image = { url: req.file.path, filename: req.file.filename }`.
- For edits: only update image properties if `typeof req.file !== "undefined"`.

### 5. Flash Messages & Locals
Flash messages and the logged-in user are passed globally via middleware in [`app.js`](file:///C:/Users/PC/Documents/personal/major-project/app.js):
```javascript
app.use((req, res, next) => {
  res.locals.success = req.flash("success");
  res.locals.error = req.flash("error");
  res.locals.currUser = req.user;
  next();
});
```

---

## ⚙️ Environment Variables

The project requires the following environment variables (defined in `.env`):
```env
ATLASPASSWORD=<MongoDB Atlas Connection URI>
SECRET=<Session Secret Key>
CLOUD_NAME=<Cloudinary Cloud Name>
CLOUD_API_KEY=<Cloudinary API Key>
CLOUD_API_SECRET=<Cloudinary API Secret>
```

---

## 🚀 Common Commands

- **Run Dev Server**: `node app.js` (runs on `http://localhost:8000`)
- **Seed Database**: `node init/index.js`
- **Install Dependencies**: `npm install`
