const express = require("express");
const booking = require("../controllers/booking");
const { isLoggedin } = require("../middleware");
const WrapAsync = require("../utils/WrapAsync");
const ExpressError = require("../utils/ExpressError");

const router = express.Router();

function verifyToken(req, res, next) {
  if (!req.session.bookingToken || req.body?.bookingToken !== req.session.bookingToken) {
    return next(new ExpressError(403, "This booking form has expired. Reload the page and try again."));
  }
  next();
}

router.get("/trips", isLoggedin, WrapAsync(booking.show(false)));
router.get("/hosting/bookings", isLoggedin, WrapAsync(booking.show(true)));

router.get("/listings/:id/bookings", isLoggedin, (req, res) => {
  res.redirect(`/listings/${encodeURIComponent(req.params.id)}#bookingCard`);
});
router.post("/listings/:id/bookings", isLoggedin, verifyToken, WrapAsync(booking.create));

router.post("/hosting/bookings/:bookingId/accept", isLoggedin, verifyToken, WrapAsync(booking.transition("accept")));
router.post("/hosting/bookings/:bookingId/decline", isLoggedin, verifyToken, WrapAsync(booking.transition("decline")));
router.post("/hosting/bookings/:bookingId/cancel", isLoggedin, verifyToken, WrapAsync(booking.transition("cancel")));
router.post("/trips/:bookingId/withdraw", isLoggedin, verifyToken, WrapAsync(booking.transition("withdraw")));
router.post("/trips/:bookingId/cancel", isLoggedin, verifyToken, WrapAsync(booking.transition("cancelTrip")));

module.exports = router;
