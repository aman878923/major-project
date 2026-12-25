const Listing = require("./models/listing");
const Review = require("./models/review");
const User = require("./models/user");
const ExpressError = require("./utils/ExpressError");

const BLOCKED_REDIRECT_PREFIXES = ["/login", "/signup", "/logout", "/forgot-password", "/reset-password"];

module.exports.sanitizeRedirectUrl = (rawUrl) => {
  if (typeof rawUrl !== "string") return "/listings";
  const trimmed = rawUrl.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\r\n]/.test(trimmed)
  ) {
    return "/listings";
  }
  const pathOnly = trimmed.split("?")[0].split("#")[0];
  if (BLOCKED_REDIRECT_PREFIXES.some((prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`))) {
    return "/listings";
  }
  return trimmed;
};

module.exports.getAuthContextMessage = (rawUrl) => {
  if (typeof rawUrl !== "string") return null;
  if (rawUrl.startsWith("/listings/new")) return "Sign in to continue listing your home.";
  if (rawUrl.startsWith("/listings/mine")) return "Sign in to manage your listings.";
  if (/^\/listings\/[^/]+\/edit/.test(rawUrl)) return "Sign in to edit your listing.";
  if (/^\/listings\/[^/]+\/bookings/.test(rawUrl)) return "Sign in to complete your booking request.";
  if (/^\/listings\/[^/]+\/contact/.test(rawUrl)) return "Sign in to send a message to the host.";
  if (/^\/bookings\/[^/]+\/receipt/.test(rawUrl)) return "Sign in to view your booking receipt.";
  if (rawUrl.startsWith("/messages")) return "Sign in to view your messages.";
  if (rawUrl.startsWith("/trips")) return "Sign in to view your trips.";
  if (rawUrl.startsWith("/hosting/availability")) return "Sign in to manage your availability calendar.";
  if (rawUrl.startsWith("/hosting/bookings")) return "Sign in to manage your host bookings.";
  if (rawUrl.startsWith("/booking-notifications")) return "Sign in to view your booking notifications.";
  if (rawUrl.startsWith("/account")) return "Sign in to manage your account settings.";
  return null;
};

module.exports.isLoggedin = (req, res, next) => {
  if (!req.isAuthenticated()) {
    req.session.redirectUrl = module.exports.sanitizeRedirectUrl(req.originalUrl);
    req.flash("error", "Please sign in to continue.");
    return res.redirect("/login");
  }
  next();
};

module.exports.redirectIfAuthenticated = (req, res, next) => {
  if (req.isAuthenticated()) {
    return res.redirect("/listings");
  }
  next();
};

// Store sanitized redirect URL in locals before Passport regenerates the session on success
// (kept on session only if authentication fails so retries still redirect properly)
module.exports.saveRedirectUrl = (req, res, next) => {
  if (req.session.redirectUrl) {
    res.locals.redirectUrl = module.exports.sanitizeRedirectUrl(req.session.redirectUrl);
  }
  next();
};

// Allow signing in with either username or email address, and remember the entered identifier on failure
module.exports.resolveLoginIdentifier = async (req, res, next) => {
  const rawIdentifier = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  req.body.username = rawIdentifier;
  req.session.lastLoginIdentifier = rawIdentifier;

  if (rawIdentifier.includes("@")) {
    const user = await User.findOne({ email: rawIdentifier.toLowerCase() }).select("username").lean();
    if (user) {
      req.body.username = user.username;
    }
  }
  next();
};

module.exports.verifyLogoutToken = (req, res, next) => {
  if (!req.isAuthenticated()) {
    return res.redirect("/listings");
  }
  if (!req.session.bookingToken || req.body?.logoutToken !== req.session.bookingToken) {
    return next(new ExpressError(403, "Your logout form has expired. Reload the page and try again."));
  }
  next();
};

module.exports.verifyAccountToken = (req, res, next) => {
  if (!req.session.bookingToken || req.body?.accountToken !== req.session.bookingToken) {
    if (req.file?.filename) {
      const { destroyPhotos } = require("./utils/listingPhotos");
      destroyPhotos([req.file]).catch(() => {});
    }
    return next(new ExpressError(403, "This account form has expired. Reload the page and try again."));
  }
  next();
};

// For checking if the current user is the listing owner
module.exports.isOwner = async (req, res, next) => {
  let { id } = req.params;
  let listing = await Listing.findById(id);
  if (!listing) {
    req.flash("error", "Listing does not exist");
    return res.redirect("/listings");
  }
  if (!res.locals.currUser || !listing.owner || !listing.owner.equals(res.locals.currUser._id)) {
    req.flash("error", "You don't have permission to edit this listing");
    return res.redirect(`/listings/${id}`);
  }
  next();
};

// For checking if the current user is the review author
module.exports.isReviewAuthor = async (req, res, next) => {
  const { id, reviewId } = req.params;
  const review = await Review.findById(reviewId);
  if (!review) {
    req.flash("error", "Review does not exist");
    return res.redirect(`/listings/${id}`);
  }
  if (!req.user || !review.author || !review.author.equals(req.user._id)) {
    req.flash("error", "You don't have permission to delete this review");
    return res.redirect(`/listings/${id}`);
  }
  next();
};
