const joi = require("joi");
const amenityOptions = require("./utils/amenities");
//validation schema for listings

const listingText = (max) => joi.string().trim().max(max).when("intent", {
  is: "draft", then: joi.allow(""), otherwise: joi.required(),
});
const roomCount = (max) => joi.number().integer().min(0).max(max).empty("");
module.exports.listingSchema = joi.object({
  intent: joi.string().valid("draft", "publish").default("publish"),
  title: listingText(120),
  description: listingText(5000),
  location: listingText(120),
  country: listingText(120),
  latitude: joi.number().min(-85).max(85).empty(""),
  longitude: joi.number().min(-180).max(180).empty(""),
  privateAddress: joi.string().trim().max(350).allow(""),
  price: joi.number().min(0).empty("").when("intent", { is: "draft", otherwise: joi.required() }),
  cleaningFee: joi.number().min(0).precision(2).empty(""),
  maxGuests: joi.number().integer().min(1).max(30).empty(""),
  bedrooms: roomCount(50),
  beds: roomCount(100),
  bathrooms: joi.number().min(0).max(50).multiple(0.5).empty(""),
  bookingMode: joi.string().valid("request", "instant").default("request"),
  cancellationPolicy: joi.string().valid("flexible", "moderate", "strict").default("flexible"),
  minNights: joi.number().integer().min(1).max(90).empty("").default(1),
  maxNights: joi.number().integer().min(1).max(90).empty("").default(90),
  checkInTime: joi.string().trim().max(20).allow("", null),
  checkOutTime: joi.string().trim().max(20).allow("", null),
  houseRules: joi.string().trim().max(1000).allow("", null),
  bookingToken: joi.string().allow("", null),
  photoOrder: joi.array().items(joi.number().integer().min(1).max(8)).single().max(8),
  removePhoto: joi.array().items(joi.number().integer().min(0).max(7)).single().max(8),
  coverPhoto: joi.number().integer().min(0).max(7),
  revision: joi.number().integer().min(0),
  // The form sends an empty value even when every checkbox is unchecked.
  amenities: joi.array()
    .items(joi.string().valid("", ...amenityOptions.map(({ id }) => id)))
    .single()
    .unique()
    .custom((values) => values.filter(Boolean)),
  category: joi.alternatives().try(joi.string(), joi.array().items(joi.string())).allow("", null),
  image: {
    url: joi.string().uri({ scheme: ["https", "http"] }).allow("", null),
    filename: joi.string().allow("", null),
  },
}).and("latitude", "longitude");

//validation schema for review
module.exports.reviewSchema = joi
  .object({
    rating: joi.number().required().min(1).max(5),
    comment: joi.string().required(),
  })
  .required();

//validation schema for user signup
module.exports.signupSchema = joi.object({
  username: joi
    .string()
    .trim()
    .min(3)
    .max(30)
    .pattern(/^[a-zA-Z0-9._-]+$/)
    .required()
    .messages({
      "string.min": "Username must be at least 3 characters long.",
      "string.max": "Username must be at most 30 characters long.",
      "string.pattern.base": "Username can only contain letters, numbers, dots, underscores, and hyphens.",
      "any.required": "Username is required.",
    }),
  email: joi.string().trim().lowercase().email().max(254).required().messages({
    "string.email": "Please enter a valid email address.",
    "any.required": "Email address is required.",
  }),
  password: joi.string().min(8).max(128).required().messages({
    "string.min": "Password must be at least 8 characters long.",
    "string.max": "Password must be at most 128 characters long.",
    "any.required": "Password is required.",
  }),
});

const emailField = joi.string().trim().lowercase().email().max(254).required().messages({
  "string.email": "Please enter a valid email address.",
  "any.required": "Email address is required.",
});

const passwordField = joi.string().min(8).max(128).required().messages({
  "string.min": "Password must be at least 8 characters long.",
  "string.max": "Password must be at most 128 characters long.",
  "any.required": "Password is required.",
});

module.exports.forgotPasswordSchema = joi.object({
  email: emailField,
});

module.exports.resetPasswordSchema = joi.object({
  password: passwordField,
  confirmPassword: joi.any().valid(joi.ref("password")).required().messages({
    "any.only": "Passwords do not match.",
    "any.required": "Please confirm your new password.",
  }),
});

module.exports.updateEmailSchema = joi.object({
  email: emailField,
  currentPassword: joi.string().required().messages({
    "any.required": "Please enter your current password.",
    "string.empty": "Please enter your current password.",
  }),
});

module.exports.changePasswordSchema = joi.object({
  currentPassword: joi.string().required().messages({
    "any.required": "Please enter your current password.",
    "string.empty": "Please enter your current password.",
  }),
  newPassword: passwordField.disallow(joi.ref("currentPassword")).messages({
    "any.invalid": "New password must be different from your current password.",
  }),
  confirmPassword: joi.any().valid(joi.ref("newPassword")).required().messages({
    "any.only": "New passwords do not match.",
    "any.required": "Please confirm your new password.",
  }),
});

module.exports.deleteAccountSchema = joi.object({
  currentPassword: joi.string().required().messages({
    "any.required": "Please enter your current password.",
    "string.empty": "Please enter your current password.",
  }),
  confirmation: joi.string().valid("DELETE").required().messages({
    "any.only": 'Type DELETE in capital letters to confirm account deletion.',
    "any.required": 'Type DELETE in capital letters to confirm account deletion.',
  }),
});

module.exports.updateProfileSchema = joi.object({
  fullName: joi.string().trim().max(80).allow("", null).messages({
    "string.max": "Full name must be at most 80 characters.",
  }),
  bio: joi.string().trim().max(500).allow("", null).messages({
    "string.max": "Bio must be at most 500 characters.",
  }),
  phone: joi
    .string()
    .trim()
    .max(24)
    .pattern(/^[+0-9()\s-]*$/)
    .allow("", null)
    .messages({
      "string.max": "Phone number must be at most 24 characters.",
      "string.pattern.base": "Phone number can only contain digits, spaces, +, -, and parentheses.",
    }),
  removeAvatar: joi.string().valid("0", "1").default("0"),
});

module.exports.notificationPrefsSchema = joi.object({
  bookingUpdates: joi.boolean().default(false),
  marketingTips: joi.boolean().default(false),
});
