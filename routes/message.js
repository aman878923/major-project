const express = require("express");
const { rateLimit } = require("express-rate-limit");
const messageController = require("../controllers/message");
const { isLoggedin } = require("../middleware");
const WrapAsync = require("../utils/WrapAsync");
const ExpressError = require("../utils/ExpressError");

const router = express.Router();

const inquiryLimiter = rateLimit({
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

function verifyToken(req, _res, next) {
  if (!req.session.bookingToken || req.body?.bookingToken !== req.session.bookingToken) {
    return next(new ExpressError(403, "This message form has expired. Reload the page and try again."));
  }
  next();
}

router.get("/messages", isLoggedin, WrapAsync(messageController.inbox));
router.get("/messages/:conversationId", isLoggedin, WrapAsync(messageController.show));
router.post("/messages/:conversationId/reply", isLoggedin, inquiryLimiter, verifyToken, WrapAsync(messageController.reply));

router.get("/listings/:id/contact", isLoggedin, (req, res) => {
  res.redirect(`/listings/${encodeURIComponent(req.params.id)}#meetYourHost`);
});
router.post("/listings/:id/contact", isLoggedin, inquiryLimiter, verifyToken, WrapAsync(messageController.start));

module.exports = router;
