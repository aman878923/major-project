const express = require("express");
const booking = require("../controllers/booking");
const availability = require("../controllers/availability");
const notifications = require("../controllers/bookingNotifications");
const { isLoggedin } = require("../middleware");
const WrapAsync = require("../utils/WrapAsync");
const ExpressError = require("../utils/ExpressError");
const { rateLimit } = require("express-rate-limit");

const router = express.Router();
const messageLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).render("error.ejs", {
      err: { statusCode: 429, message: "Too many messages sent. Please wait a minute and try again." },
    });
  },
});
const bookingCreateLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).render("error.ejs", {
      err: { statusCode: 429, message: "Too many booking attempts. Please wait a few minutes and try again." },
    });
  },
});
const checkInVerifyLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).render("error.ejs", {
      err: { statusCode: 429, message: "Too many check-in verification attempts. Please wait and try again." },
    });
  },
});
const receiptVerifyLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

function verifyToken(req, res, next) {
  if (!req.session.bookingToken || req.body?.bookingToken !== req.session.bookingToken) {
    return next(new ExpressError(403, "This booking form has expired. Reload the page and try again."));
  }
  next();
}

router.get("/trips", isLoggedin, WrapAsync(booking.show(false)));
router.get("/hosting/bookings", isLoggedin, WrapAsync(booking.show(true)));
router.get("/hosting/availability", isLoggedin, WrapAsync(availability.show));
router.post("/hosting/availability/:id/blocks", isLoggedin, verifyToken, WrapAsync(availability.block));
router.post("/hosting/availability/:id/blocks/:blockId/remove", isLoggedin, verifyToken, WrapAsync(availability.unblock));
router.get("/booking-notifications", isLoggedin, WrapAsync(notifications));

router.get("/listings/:id/bookings", isLoggedin, (req, res) => {
  res.redirect(`/listings/${encodeURIComponent(req.params.id)}#bookingCard`);
});
router.post("/listings/:id/bookings", isLoggedin, bookingCreateLimiter, verifyToken, WrapAsync(booking.create));
router.post("/bookings/:bookingId/messages", isLoggedin, messageLimiter, verifyToken, WrapAsync(booking.addMessage));
router.get("/bookings/:bookingId/receipt", isLoggedin, WrapAsync(booking.receipt));
router.get("/bookings/:bookingId/receipt.pdf", isLoggedin, WrapAsync(booking.receiptPdf));
router.get("/receipts/verify/:bookingId", receiptVerifyLimiter, WrapAsync(booking.verifyReceipt));

router.post("/hosting/bookings/:bookingId/accept", isLoggedin, verifyToken, WrapAsync(booking.transition("accept")));
router.post("/hosting/bookings/:bookingId/decline", isLoggedin, verifyToken, WrapAsync(booking.transition("decline")));
router.post("/hosting/bookings/:bookingId/cancel", isLoggedin, verifyToken, WrapAsync(booking.transition("cancel")));
router.post("/hosting/bookings/:bookingId/verify-checkin", isLoggedin, checkInVerifyLimiter, verifyToken, WrapAsync(booking.verifyCheckIn));
router.post("/trips/:bookingId/withdraw", isLoggedin, verifyToken, WrapAsync(booking.transition("withdraw")));
router.post("/trips/:bookingId/cancel", isLoggedin, verifyToken, WrapAsync(booking.transition("cancelTrip")));

module.exports = router;
