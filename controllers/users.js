// controllers/users.js

const crypto = require("node:crypto");
const User = require("../models/user.js");
const Listing = require("../models/listing.js");
const Review = require("../models/review.js");
const Booking = require("../models/booking.js");
const { getPhotos, destroyPhotos } = require("../utils/listingPhotos.js");
const { isMailConfigured, sendPasswordResetEmail } = require("../utils/mailer.js");
const {
  signupSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  updateEmailSchema,
  changePasswordSchema,
  deleteAccountSchema,
} = require("../schema.js");
const { sanitizeRedirectUrl, getAuthContextMessage } = require("../middleware.js");

const REMEMBER_ME_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour
const TOKEN_HEX_PATTERN = /^[a-f0-9]{64}$/;

function hashResetToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function getBaseUrl(req) {
  const configured = process.env.APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return `${req.protocol}://${req.get("host")}`;
}

const usersController = {
  // Render signup form
  renderSignup: (req, res) => {
    const signupDraft = req.session.signupDraft || { username: "", email: "" };
    delete req.session.signupDraft;
    const authContext = getAuthContextMessage(req.session.redirectUrl);
    res.render("users/signup.ejs", { signupDraft, authContext });
  },

  // Handle user signup
  signup: async (req, res, next) => {
    const rawUsername = typeof req.body?.username === "string" ? req.body.username : "";
    const rawEmail = typeof req.body?.email === "string" ? req.body.email : "";
    const redirectUrl = sanitizeRedirectUrl(req.session.redirectUrl);

    const { error, value } = signupSchema.validate(
      {
        username: rawUsername,
        email: rawEmail,
        password: typeof req.body?.password === "string" ? req.body.password : "",
      },
      { abortEarly: true }
    );

    if (error) {
      req.session.signupDraft = { username: rawUsername.trim(), email: rawEmail.trim() };
      req.flash("error", error.details[0].message);
      return res.redirect("/signup");
    }

    const { username, email, password } = value;

    try {
      const existingEmail = await User.exists({ email });
      if (existingEmail) {
        req.session.signupDraft = { username, email };
        req.flash("error", "An account with this email address already exists.");
        return res.redirect("/signup");
      }

      const newUser = new User({ email, username });
      const regUser = await User.register(newUser, password);
      delete req.session.redirectUrl;

      req.login(regUser, (err) => {
        if (err) return next(err);
        req.flash("success", `Welcome to Wanderlust, ${regUser.username}!`);
        return req.session.save(() => res.redirect(redirectUrl));
      });
    } catch (err) {
      req.session.signupDraft = { username, email };
      const message =
        err.code === 11000
          ? "An account with that username or email already exists."
          : err.message;
      req.flash("error", message);
      return res.redirect("/signup");
    }
  },

  // Render login form
  renderLogin: (req, res) => {
    const rememberedUsername = req.session.lastLoginIdentifier || "";
    delete req.session.lastLoginIdentifier;
    const authContext = getAuthContextMessage(req.session.redirectUrl);
    res.render("users/login.ejs", { rememberedUsername, authContext });
  },

  // Handle user login
  login: (req, res) => {
    const rememberMe = Boolean(req.body?.rememberMe);
    if (rememberMe) {
      req.session.cookie.maxAge = REMEMBER_ME_MAX_AGE;
    } else {
      req.session.cookie.expires = false;
      req.session.cookie.maxAge = null;
    }
    delete req.session.lastLoginIdentifier;
    delete req.session.redirectUrl;
    req.flash("success", `Welcome back, ${req.user.username}!`);
    const redirectUrl = sanitizeRedirectUrl(res.locals.redirectUrl);
    return req.session.save(() => res.redirect(redirectUrl));
  },

  // Handle user logout
  logout: (req, res, next) => {
    req.logout((err) => {
      if (err) return next(err);
      req.flash("success", "You have been logged out.");
      return req.session.save(() => res.redirect("/listings"));
    });
  },

  // Render forgot password form
  renderForgotPassword: (req, res) => {
    res.render("users/forgot-password.ejs", {
      mailConfigured: isMailConfigured(),
    });
  },

  // Handle forgot password request (always returns neutral response to prevent email enumeration)
  requestPasswordReset: async (req, res) => {
    const { error, value } = forgotPasswordSchema.validate(
      { email: typeof req.body?.email === "string" ? req.body.email : "" },
      { abortEarly: true }
    );

    if (error) {
      req.flash("error", error.details[0].message);
      return res.redirect("/forgot-password");
    }

    if (!isMailConfigured()) {
      req.flash(
        "error",
        "Password reset email is not configured on this server yet. Please contact the administrator."
      );
      return res.redirect("/forgot-password");
    }

    const neutralSuccess =
      "If an account matches that email, we’ve sent a password reset link. Please check your inbox and spam folder.";

    const user = await User.findOne({ email: value.email });
    if (!user) {
      req.flash("success", neutralSuccess);
      return res.redirect("/forgot-password");
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashResetToken(rawToken);
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

    user.resetPasswordToken = tokenHash;
    user.resetPasswordExpires = expiresAt;
    await user.save();

    const resetUrl = `${getBaseUrl(req)}/reset-password/${rawToken}`;

    try {
      await sendPasswordResetEmail({
        to: user.email,
        username: user.username,
        resetUrl,
        expiresMinutes: Math.round(RESET_TOKEN_TTL_MS / 60000),
      });
    } catch (err) {
      console.error("Failed to send password reset email:", err.message);
      await User.updateOne(
        { _id: user._id, resetPasswordToken: tokenHash },
        { $unset: { resetPasswordToken: 1, resetPasswordExpires: 1 } }
      );
      req.flash("error", "We couldn’t send the reset email right now. Please try again later.");
      return res.redirect("/forgot-password");
    }

    req.flash("success", neutralSuccess);
    return res.redirect("/forgot-password");
  },

  // Render reset password form
  renderResetPassword: async (req, res) => {
    const rawToken = String(req.params.token || "").trim();
    if (!TOKEN_HEX_PATTERN.test(rawToken)) {
      req.flash("error", "This password reset link is invalid or has expired. Please request a new one.");
      return res.redirect("/forgot-password");
    }

    const tokenHash = hashResetToken(rawToken);
    const user = await User.findOne({
      resetPasswordToken: tokenHash,
      resetPasswordExpires: { $gt: new Date() },
    })
      .select("username")
      .lean();

    if (!user) {
      req.flash("error", "This password reset link is invalid or has expired. Please request a new one.");
      return res.redirect("/forgot-password");
    }

    return res.render("users/reset-password.ejs", {
      token: rawToken,
      username: user.username,
    });
  },

  // Handle password reset submission (single-use atomic consumption)
  resetPassword: async (req, res) => {
    const rawToken = String(req.params.token || "").trim();
    if (!TOKEN_HEX_PATTERN.test(rawToken)) {
      req.flash("error", "This password reset link is invalid or has expired. Please request a new one.");
      return res.redirect("/forgot-password");
    }

    const { error, value } = resetPasswordSchema.validate(
      {
        password: typeof req.body?.password === "string" ? req.body.password : "",
        confirmPassword: typeof req.body?.confirmPassword === "string" ? req.body.confirmPassword : "",
      },
      { abortEarly: true }
    );

    if (error) {
      req.flash("error", error.details[0].message);
      return res.redirect(`/reset-password/${rawToken}`);
    }

    const tokenHash = hashResetToken(rawToken);
    const user = await User.findOne({
      resetPasswordToken: tokenHash,
      resetPasswordExpires: { $gt: new Date() },
    }).select("+resetPasswordToken +resetPasswordExpires");

    if (!user) {
      req.flash("error", "This password reset link is invalid or has expired. Please request a new one.");
      return res.redirect("/forgot-password");
    }

    await user.setPassword(value.password);

    const updated = await User.findOneAndUpdate(
      {
        _id: user._id,
        resetPasswordToken: tokenHash,
        resetPasswordExpires: { $gt: new Date() },
      },
      {
        $set: { salt: user.salt, hash: user.hash },
        $unset: { resetPasswordToken: 1, resetPasswordExpires: 1 },
      },
      { new: true }
    );

    if (!updated) {
      req.flash("error", "This password reset link has already been used or expired.");
      return res.redirect("/forgot-password");
    }

    req.flash("success", "Your password has been reset. You can now sign in with your new password.");
    return res.redirect("/login");
  },

  // Render account settings page
  renderAccountSettings: async (req, res) => {
    const userId = req.user._id;
    const [listingCount, tripCount, hostBookingCount, reviewCount] = await Promise.all([
      Listing.countDocuments({ owner: userId }),
      Booking.countDocuments({ guest: userId, kind: "stay" }),
      Booking.countDocuments({ host: userId, kind: "stay" }),
      Review.countDocuments({ author: userId }),
    ]);

    res.render("users/account.ejs", {
      user: req.user,
      stats: { listingCount, tripCount, hostBookingCount, reviewCount },
      accountToken: req.session.bookingToken,
    });
  },

  // Update account email (requires current password)
  updateEmail: async (req, res) => {
    const { error, value } = updateEmailSchema.validate(
      {
        email: typeof req.body?.email === "string" ? req.body.email : "",
        currentPassword: typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "",
      },
      { abortEarly: true }
    );

    if (error) {
      req.flash("error", error.details[0].message);
      return res.redirect("/account");
    }

    const user = await User.findById(req.user._id);
    if (!user) {
      req.flash("error", "Account not found.");
      return res.redirect("/login");
    }

    const authResult = await user.authenticate(value.currentPassword);
    if (!authResult.user) {
      req.flash("error", "Your current password is incorrect.");
      return res.redirect("/account");
    }

    if (user.email === value.email) {
      req.flash("success", "That is already your current email address.");
      return res.redirect("/account");
    }

    const duplicate = await User.exists({ email: value.email, _id: { $ne: user._id } });
    if (duplicate) {
      req.flash("error", "That email address is already linked to another account.");
      return res.redirect("/account");
    }

    try {
      user.email = value.email;
      await user.save();
    } catch (err) {
      req.flash(
        "error",
        err.code === 11000
          ? "That email address is already linked to another account."
          : err.message
      );
      return res.redirect("/account");
    }

    req.flash("success", "Your email address has been updated.");
    return res.redirect("/account");
  },

  // Change password (requires current password)
  changePassword: async (req, res) => {
    const { error, value } = changePasswordSchema.validate(
      {
        currentPassword: typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "",
        newPassword: typeof req.body?.newPassword === "string" ? req.body.newPassword : "",
        confirmPassword: typeof req.body?.confirmPassword === "string" ? req.body.confirmPassword : "",
      },
      { abortEarly: true }
    );

    if (error) {
      req.flash("error", error.details[0].message);
      return res.redirect("/account");
    }

    const user = await User.findById(req.user._id).select("+resetPasswordToken +resetPasswordExpires");
    if (!user) {
      req.flash("error", "Account not found.");
      return res.redirect("/login");
    }

    try {
      await user.changePassword(value.currentPassword, value.newPassword);
      user.resetPasswordToken = undefined;
      user.resetPasswordExpires = undefined;
      await user.save();
    } catch (err) {
      req.flash("error", err.name === "IncorrectPasswordError" ? "Your current password is incorrect." : err.message);
      return res.redirect("/account");
    }

    req.flash("success", "Your password has been updated successfully.");
    return res.redirect("/account");
  },

  // Permanently delete account (requires current password and typing DELETE)
  deleteAccount: async (req, res, next) => {
    const { error, value } = deleteAccountSchema.validate(
      {
        currentPassword: typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "",
        confirmation: typeof req.body?.confirmation === "string" ? req.body.confirmation.trim() : "",
      },
      { abortEarly: true }
    );

    if (error) {
      req.flash("error", error.details[0].message);
      return res.redirect("/account");
    }

    const user = await User.findById(req.user._id);
    if (!user) {
      req.flash("error", "Account not found.");
      return res.redirect("/login");
    }

    const authResult = await user.authenticate(value.currentPassword);
    if (!authResult.user) {
      req.flash("error", "Your current password is incorrect.");
      return res.redirect("/account");
    }

    const userId = user._id;
    const ownedListings = await Listing.find({ owner: userId });
    const ownedListingIds = ownedListings.map((l) => l._id);

    // 1. Clean up Cloudinary photos for owned listings
    const allPhotos = ownedListings.flatMap((listing) => getPhotos(listing));
    if (allPhotos.length) {
      await destroyPhotos(allPhotos);
    }

    // 2. Remove reviews attached to owned listings or authored by this user
    const listingReviewIds = ownedListings.flatMap((listing) => listing.reviews || []);
    const authoredReviews = await Review.find({ author: userId }).select("_id").lean();
    const reviewIdsToDelete = [
      ...new Set([
        ...listingReviewIds.map((id) => id.toString()),
        ...authoredReviews.map((r) => r._id.toString()),
      ]),
    ];

    if (reviewIdsToDelete.length) {
      await Review.deleteMany({ _id: { $in: reviewIdsToDelete } });
      await Listing.updateMany(
        { reviews: { $in: reviewIdsToDelete } },
        { $pull: { reviews: { $in: reviewIdsToDelete } } }
      );
    }

    // 3. Remove bookings/blocks tied to deleted listings and cancel active guest trips on other hosts' listings
    if (ownedListingIds.length) {
      await Booking.deleteMany({ listing: { $in: ownedListingIds } });
    }
    const today = new Date().toISOString().slice(0, 10);
    await Booking.updateMany(
      { guest: userId, status: { $in: ["pending", "confirmed"] }, checkIn: { $gte: today } },
      {
        $set: { status: "cancelled" },
        $push: {
          notifications: {
            audience: "host",
            message: "The guest deleted their account, so this stay was cancelled.",
            at: new Date(),
          },
        },
      }
    );

    // 4. Delete owned listings and the user account
    if (ownedListingIds.length) {
      await Listing.deleteMany({ _id: { $in: ownedListingIds } });
    }
    await User.deleteOne({ _id: userId });

    req.logout((err) => {
      if (err) return next(err);
      req.flash("success", "Your account has been permanently deleted.");
      return req.session.save(() => res.redirect("/listings"));
    });
  },
};

module.exports = usersController;
