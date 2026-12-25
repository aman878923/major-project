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
const messageRouter = require("./routes/message");
const http = require("node:http");
const { randomUUID } = require("node:crypto");
const { thumbnailUrl } = require("./utils/listingPhotos.js");
const { initSocket } = require("./utils/socket.js");

const Booking = require("./models/booking.js");
const Conversation = require("./models/conversation.js");
const Review = require("./models/review.js");
const { RESPONSE_WINDOW, todayKey } = require("./utils/bookingDates.js");
const { countUnreadNotifications } = require("./utils/bookingNotifications.js");
const { countUnreadMessages } = require("./utils/conversations.js");
const mongoose = require("mongoose");
const session = require("express-session");
const MongoStore = require("connect-mongo");

const dbUrl = process.env.ATLASPASSWORD || "mongodb://127.0.0.1:27017/wanderlust";
const sessionSecret = process.env.SECRET || "thisshouldbeabettersecret";
if (process.env.NODE_ENV === "production" && !process.env.SECRET) {
  console.error("SECURITY WARNING: SECRET environment variable is not set in production! Sessions and receipt signatures are using an insecure default.");
}

async function expireStaleBookings() {
  const cutoff = new Date(Date.now() - RESPONSE_WINDOW);
  const now = new Date();
  await Booking.updateMany(
    { kind: { $ne: "block" }, status: "pending", createdAt: { $lte: cutoff } },
    {
      $set: { status: "expired" },
      $push: {
        notifications: { audience: "both", message: "The booking request expired.", at: now },
        statusHistory: { from: "pending", to: "expired", actorRole: "system", note: "Response window expired", at: now },
      },
    }
  );
}

async function completePastBookings() {
  const today = todayKey();
  const now = new Date();
  await Booking.updateMany(
    { kind: { $ne: "block" }, status: "confirmed", checkOut: { $lte: today } },
    {
      $set: { status: "completed", completedAt: now },
      $push: {
        notifications: { audience: "guest", message: "Your stay is complete! Leave a verified review on the listing page.", at: now },
        statusHistory: { from: "confirmed", to: "completed", actorRole: "system", note: "Stay checkout date passed", at: now },
      },
    }
  );
}

async function runBookingSweeps() {
  await Promise.all([expireStaleBookings(), completePastBookings()]);
}

main()
  .then(() => console.log("Mongoose connected successfully"))
  .catch((err) => console.log("Mongoose connection error:", err));

async function main() {
  await mongoose.connect(dbUrl, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 5000,
  });
  await Promise.all([Booking.init(), Conversation.init(), Review.init()]);
  await runBookingSweeps().catch(() => {});
  setInterval(() => {
    runBookingSweeps().catch((err) => console.warn("Booking lifecycle sweep failed:", err.message));
  }, 15 * 60 * 1000).unref();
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
      connectSrc: ["'self'", "ws:", "wss:"],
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

// Health check / Keep-alive endpoint (before session/DB middleware to avoid unnecessary session writes)
app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
});

const cookieOptions = {
  store,
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 7 * 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  },
};

// Session & Flash middleware
const sessionMiddleware = session(cookieOptions);
app.use(sessionMiddleware);
app.use(flash());

// Passport configuration
app.use(passport.initialize());
app.use(passport.session());
passport.use(new localStrategy(User.authenticate()));
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

// Invalidate sessions signed in before a "sign out other devices" revocation
app.use((req, res, next) => {
  if (req.user) {
    const userVersion = req.user.sessionVersion || 1;
    const sessionVersion = req.session.sessionVersion ?? 1;
    if (sessionVersion !== userVersion) {
      return req.logout((err) => {
        if (err) return next(err);
        req.flash("error", "You were signed out from another device. Please sign in again.");
        return req.session.save(() => res.redirect("/login"));
      });
    }
    req.session.sessionVersion = userVersion;
  }
  next();
});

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
app.use(async (req, res, next) => {
  res.locals.success = req.flash("success");
  res.locals.error = req.flash("error");
  res.locals.currUser = req.user;
  res.locals.thumbUrl = thumbnailUrl;
  res.locals.unreadNotifications = 0;
  res.locals.unreadMessages = 0;
  if (req.user) {
    req.session.bookingToken ||= randomUUID();
    res.locals.logoutToken = req.session.bookingToken;
    const isHtmlGet =
      req.method === "GET" &&
      !req.path.startsWith("/listings/price-estimate") &&
      !req.path.startsWith("/listings/places") &&
      !req.path.startsWith("/account/export") &&
      !req.path.endsWith("/receipt.pdf") &&
      req.path !== "/booking-notifications";
    if (isHtmlGet) {
      try {
        const [notifs, msgs] = await Promise.all([
          countUnreadNotifications(req.user),
          req.path.startsWith("/messages/") ? Promise.resolve(0) : countUnreadMessages(req.user._id),
        ]);
        res.locals.unreadNotifications = notifs;
        res.locals.unreadMessages = msgs;
      } catch {
        res.locals.unreadNotifications = 0;
        res.locals.unreadMessages = 0;
      }
    }
  } else {
    res.locals.logoutToken = null;
  }
  next();
});

// Route middleware setup
app.get("/", (_req, res) => res.redirect("/listings"));
app.use("/listings", listingsRouter);
app.use("/listings/:id/reviews", reviewsRouter);
app.use("/", bookingRouter);
app.use("/", messageRouter);
app.use("/", userRouter);

// 404 & Error-handling middlewares
app.use("*", (req, res, next) => {
  next(new ExpressError(404, "Page Not Found"));
});

app.use((err, req, res, next) => {
  let { statusCode = 500, message = "Something went wrong" } = err;
  res.status(statusCode).render("error.ejs", { err });
});

const server = http.createServer(app);
initSocket(server, { sessionMiddleware, passport });

server.listen(port, () => {
  console.log(`Server started on http://localhost:${port}`);
});
