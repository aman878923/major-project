const joi = require("joi");
const amenityOptions = require("./utils/amenities");
//validation schema for listings

module.exports.listingSchema = joi.object({
  title: joi.string().required(),
  description: joi.string().required(),
  location: joi.string().required(),
  country: joi.string().required(),
  price: joi.number().required().min(0),
  // The form sends an empty value even when every checkbox is unchecked.
  amenities: joi.array()
    .items(joi.string().valid("", ...amenityOptions.map(({ id }) => id)))
    .single()
    .unique()
    .custom((values) => values.filter(Boolean)),
  category: joi.alternatives().try(joi.string(), joi.array().items(joi.string())).allow("", null),
  image: {
    url: joi.string().allow("", null),
    filename: joi.string().allow("", null),
  },
});

//validation schema for review
module.exports.reviewSchema = joi
  .object({
    rating: joi.number().required().min(1).max(5),
    comment: joi.string().required(),
  })
  .required();
