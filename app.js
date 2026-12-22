//npm init -y
//npm i express
// npm i ejs
//npm i mongoose
if (process.env.NODE_ENV != "production") {
  require("dotenv").config();
}

const express = require("express");
const app = express();
const port = 8000;

// Trust the first reverse proxy hop (e.g. Render) so req.ip, req.protocol, and express-rate-limit work accurately
app.set("trust proxy", 1);
const path = require("path");
const ejsMate = require("ejs-mate");
const morgan = require("morgan");
const flash = require("connect-flash");
const passport = require("passport");
const localStrategy = require("passport-local");
const User = require("./models/user.js");
const methodOverride = require("method-override");
const ExpressError = require("./utils/ExpressError.js");
const helmet = require("helmet");
const mongoSanitize = require("express-mongo-sanitize");
const compression = require("compression");

const listingsRouter = require("./routes/listings.js");
const reviewsRouter = require("./routes/review.js");
const userRouter = require("./routes/user.js");
const bookingRouter = require("./routes/booking");
const { randomUUID } = require("node:crypto");

const Booking = require("./models/booking.js");
const mongoose = require("mongoose");
const session = require("express-session");
const MongoStore = require("connect-mongo");

const dbUrl = process.env.ATLASPASSWORD || "mongodb://127.0.0.1:27017/wanderlust";
const sessionSecret = process.env.SECRET || "thisshouldbeabettersecret";

main()
  .then(() => console.log("Mongoose connected successfully"))
  .catch((err) => console.log("Mongoose connection error:", err));

async function main() {
  await mongoose.connect(dbUrl);
  await Booking.init();
}

// Performance: Response Compression (Gzip / Brotli)
app.use(compression());

// Security: Sanitization against NoSQL injection
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(mongoSanitize());

// Security: Helmet HTTP Headers & Content Security Policy (CSP)
const scriptSrcUrls = [
  "https://cdn.jsdelivr.net",
  "https://unpkg.com",
  "https://cdnjs.cloudflare.com",
];
const styleSrcUrls = [
  "https://cdn.jsdelivr.net",
  "https://fonts.googleapis.com",
  "https://cdnjs.cloudflare.com",
  "https://unpkg.com",
];
const fontSrcUrls = [
  "https://fonts.gstatic.com",
  "https://cdnjs.cloudflare.com",
  "https://cdn.jsdelivr.net",
];
const imgSrcUrls = [
  "https://res.cloudinary.com",
  "https://images.unsplash.com",
  "https://tile.openstreetmap.org",
  "https://unpkg.com",
];

app.use(
  helmet.contentSecurityPolicy({
    directives: {
      defaultSrc: [],
      connectSrc: ["'self'"],
      scriptSrc: ["'unsafe-inline'", "'self'", ...scriptSrcUrls],
      styleSrc: ["'self'", "'unsafe-inline'", ...styleSrcUrls],
      workerSrc: ["'self'", "blob:"],
      objectSrc: [],
      imgSrc: ["'self'", "blob:", "data:", ...imgSrcUrls],
      fontSrc: ["'self'", ...fontSrcUrls],
    },
  })
);

app.use(methodOverride("_method"));
app.set("view engine", "ejs");
app.engine("ejs", ejsMate);
app.set("views", path.join(__dirname, "views"));

// Performance: Static file caching and template view cache in production
app.use(
  express.static(path.join(__dirname, "public"), {
    maxAge: process.env.NODE_ENV === "production" ? "7d" : "1d",
  })
);

if (process.env.NODE_ENV === "production") {
  app.set("view cache", true);
}

const store = MongoStore.create({
  mongoUrl: dbUrl,
  crypto: {
    secret: sessionSecret,
  },
  touchAfter: 24 * 3600,
});

store.on("error", (err) => {
  console.log("Error in Mongo session store:", err);
});

const cookieOptions = {
  store,
  secret: sessionSecret,
  resave: false,
  saveUninitialized: true,
  cookie: {
    expires: Date.now() + 7 * 24 * 60 * 60 * 1000,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    httpOnly: true,
  },
};

// Session & Flash middleware
app.use(session(cookieOptions));
app.use(flash());

// Passport configuration
app.use(passport.initialize());
app.use(passport.session());
passport.use(new localStrategy(User.authenticate()));
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

// Request logging
app.use(
  morgan(function (tokens, req, res) {
    return [
      tokens.method(req, res),
      tokens.url(req, res),
      tokens.status(req, res),
      tokens.res(req, res, "content-length"),
      "-",
      tokens["response-time"](req, res),
      "ms",
    ].join(" ");
  })
);

// Global view locals middleware
app.use((req, res, next) => {
  res.locals.success = req.flash("success");
  res.locals.error = req.flash("error");
  res.locals.currUser = req.user;
  if (req.user) {
    req.session.bookingToken ||= randomUUID();
    res.locals.logoutToken = req.session.bookingToken;
  } else {
    res.locals.logoutToken = null;
  }
  next();
});

// Health check / Keep-alive endpoint (for uptime monitors & Render pingers)
app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
});

// Route middleware setup
app.get("/", (_req, res) => res.redirect("/listings"));
app.use("/listings", listingsRouter);
app.use("/listings/:id/reviews", reviewsRouter);
app.use("/", bookingRouter);
app.use("/", userRouter);

// 404 & Error-handling middlewares
app.use("*", (req, res, next) => {
  next(new ExpressError(404, "Page Not Found"));
});

app.use((err, req, res, next) => {
  let { statusCode = 500, message = "Something went wrong" } = err;
  res.status(statusCode).render("error.ejs", { err });
});

app.listen(port, () => {
  console.log(`Server started on http://localhost:${port}`);
});
