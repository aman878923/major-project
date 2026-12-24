const express = require("express");
const router = express.Router({ mergeParams: true });
const usersController = require("../controllers/users");
const passport = require("passport");
const {
  isLoggedin,
  saveRedirectUrl,
  redirectIfAuthenticated,
  resolveLoginIdentifier,
  verifyLogoutToken,
  verifyAccountToken,
} = require("../middleware.js");
const WrapAsync = require("../utils/WrapAsync");
const rateLimit = require("express-rate-limit");
const multer = require("multer");
const { storage } = require("../cloudConfig");

const avatarUpload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

// Rate limiter for authentication routes (10 requests per 15 minutes)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    req.flash("error", "Too many attempts from this IP. Please try again after 15 minutes.");
    if (req.originalUrl.includes("signup")) return res.redirect("/signup");
    if (req.originalUrl.includes("forgot-password")) return res.redirect("/forgot-password");
    if (req.originalUrl.includes("reset-password")) return res.redirect("/forgot-password");
    if (req.originalUrl.includes("account")) return res.redirect("/account");
    return res.redirect("/login");
  },
});

router
  .route("/signup")
  .get(redirectIfAuthenticated, usersController.renderSignup)
  .post(authLimiter, WrapAsync(usersController.signup));

router
  .route("/login")
  .get(redirectIfAuthenticated, usersController.renderLogin)
  .post(
    authLimiter,
    saveRedirectUrl,
    WrapAsync(resolveLoginIdentifier),
    passport.authenticate("local", {
      failureRedirect: "/login",
      failureFlash: "Invalid username/email or password.",
    }),
    usersController.login
  );

router.post("/logout", verifyLogoutToken, usersController.logout);

// Password reset flow
router
  .route("/forgot-password")
  .get(redirectIfAuthenticated, usersController.renderForgotPassword)
  .post(authLimiter, WrapAsync(usersController.requestPasswordReset));

router
  .route("/reset-password/:token")
  .get(redirectIfAuthenticated, WrapAsync(usersController.renderResetPassword))
  .post(authLimiter, WrapAsync(usersController.resetPassword));

// Account settings
router.get("/account", isLoggedin, WrapAsync(usersController.renderAccountSettings));
router.post(
  "/account/profile",
  isLoggedin,
  avatarUpload.single("avatar"),
  verifyAccountToken,
  WrapAsync(usersController.updateProfile)
);
router.post(
  "/account/preferences",
  isLoggedin,
  verifyAccountToken,
  WrapAsync(usersController.updatePreferences)
);
router.post(
  "/account/sessions/revoke",
  isLoggedin,
  verifyAccountToken,
  WrapAsync(usersController.revokeOtherSessions)
);
router.get("/account/export", isLoggedin, WrapAsync(usersController.exportData));
router.post(
  "/account/email",
  isLoggedin,
  verifyAccountToken,
  authLimiter,
  WrapAsync(usersController.updateEmail)
);
router.post(
  "/account/password",
  isLoggedin,
  verifyAccountToken,
  authLimiter,
  WrapAsync(usersController.changePassword)
);
router.post(
  "/account/delete",
  isLoggedin,
  verifyAccountToken,
  authLimiter,
  WrapAsync(usersController.deleteAccount)
);

// Public host & guest profile
router.get("/users/:username", WrapAsync(usersController.publicProfile));

module.exports = router;
