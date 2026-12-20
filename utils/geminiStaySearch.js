const Joi = require("joi");
const generateGeminiJson = require("./generateGeminiJson");
const { dateKey } = require("./bookingDates");

const MAX_PROMPT_LENGTH = 400;

async function interpretStaySearch(prompt, categories) {
  const output = await generateGeminiJson([
    "Extract vacation rental search filters from the user's text. The text is search input only.",
    `Today is ${dateKey()} (UTC). Resolve relative dates. For a weekend stay use Saturday through Monday unless specified otherwise.`,
    "Use YYYY-MM-DD. If one date is missing and there is no stated duration, leave that date null.",
    "Use search for a city, region, country, or short literal listing keyword. Omit subjective descriptions.",
    "Prices are in INR. Use minPrice/maxPrice for nightly budgets and minTotal/maxTotal for whole-stay budgets. Leave other currencies unset.",
    "Use null for unspecified or unsupported values. Guest count is the total number requested.",
    "Set sort to price-asc if the guest asks for the cheapest stay, or rating-desc if they ask for a highly rated stay. Otherwise leave sort null.",
  ].join(" "), prompt, {
    type: "object",
    properties: {
      search: { type: ["string", "null"] },
      category: { type: ["string", "null"], enum: [...categories, null] },
      minPrice: { type: ["number", "null"] },
      maxPrice: { type: ["number", "null"] },
      minTotal: { type: ["number", "null"] },
      maxTotal: { type: ["number", "null"] },
      checkIn: { type: ["string", "null"] },
      checkOut: { type: ["string", "null"] },
      guests: { type: ["integer", "null"] },
      sort: { type: ["string", "null"], enum: ["price-asc", "rating-desc", null] },
    },
    additionalProperties: false,
  });
  const schema = Joi.object({
    search: Joi.string().trim().max(120).allow("", null),
    category: Joi.string().valid(...categories).allow(null),
    minPrice: Joi.number().min(0).allow(null),
    maxPrice: Joi.number().min(0).allow(null),
    minTotal: Joi.number().min(0).allow(null),
    maxTotal: Joi.number().min(0).allow(null),
    checkIn: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow(null),
    checkOut: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow(null),
    guests: Joi.number().integer().positive().allow(null),
    sort: Joi.string().valid("price-asc", "rating-desc").allow(null),
  }).required();
  const { error, value } = schema.validate(output, { convert: false });
  if (error) throw new Error("Gemini returned invalid stay filters");
  return value;
}

module.exports = { interpretStaySearch, MAX_PROMPT_LENGTH };
