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
