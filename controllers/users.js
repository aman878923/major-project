// controllers/users.js

const User = require("../models/user.js");
const { signupSchema } = require("../schema.js");
const { sanitizeRedirectUrl, getAuthContextMessage } = require("../middleware.js");

const REMEMBER_ME_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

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
};

module.exports = usersController;
