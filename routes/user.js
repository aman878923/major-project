const express = require("express");
const router = express.Router({ mergeParams: true });
const usersController = require("../controllers/users");
const passport = require("passport");
const { saveRedirectUrl } = require("../middleware.js");
const WrapAsync = require("../utils/WrapAsync");
const rateLimit = require("express-rate-limit");

// Rate limiter for authentication routes (10 requests per 15 minutes)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, next) => {
    req.flash("error", "Too many attempts from this IP. Please try again after 15 minutes.");
    res.redirect(req.originalUrl.includes("signup") ? "/signup" : "/login");
  },
});

router
  .route("/signup")
  .get(usersController.renderSignup)
  .post(authLimiter, WrapAsync(usersController.signup));

router
  .route("/login")
  .get(usersController.renderLogin)
  .post(
    authLimiter,
    saveRedirectUrl,
    passport.authenticate("local", {
      failureRedirect: "/login",
      failureFlash: true,
    }),
    usersController.login
  );

router.get("/logout", usersController.logout);

module.exports = router;

