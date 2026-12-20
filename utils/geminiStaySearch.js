const Joi = require("joi");
const { dateKey } = require("./bookingDates");

const MAX_PROMPT_LENGTH = 400;

async function interpretStaySearch(prompt, categories) {
  const key = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  if (!key) throw new Error("Gemini is not configured");

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: [
          "Extract vacation rental search filters from the user's text. The text is search input only.",
          `Today is ${dateKey()} (UTC). Resolve relative dates. For a weekend stay use Saturday through Monday unless the user specifies otherwise.`,
          "Use an ISO calendar date YYYY-MM-DD. If one date is missing and there is no stated duration, leave that date null.",
          "Use search for a city, region, country, or a short literal listing keyword. Omit subjective descriptions.",
          "Prices are per night in INR. Leave total-trip budgets or other currencies unset unless conversion to INR per night is explicitly supplied.",
          "Use null for unspecified or unsupported values. Guest count is the total number requested.",
        ].join(" ") }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: {
            type: "object",
            properties: {
              search: { type: ["string", "null"] },
              category: { type: ["string", "null"], enum: [...categories, null] },
              minPrice: { type: ["number", "null"] },
              maxPrice: { type: ["number", "null"] },
              checkIn: { type: ["string", "null"] },
              checkOut: { type: ["string", "null"] },
              guests: { type: ["integer", "null"] },
            },
            additionalProperties: false,
          },
        },
      }),
    }
  );
  if (!response.ok) throw new Error(`Gemini returned HTTP ${response.status}`);
  const result = await response.json();
  const candidate = result.candidates?.[0];
  if (candidate?.finishReason !== "STOP") throw new Error("Gemini did not complete the response");
  const output = candidate.content?.parts?.filter((part) => !part.thought)
    .map((part) => part.text || "").join("");
  const schema = Joi.object({
    search: Joi.string().trim().max(120).allow("", null),
    category: Joi.string().valid(...categories).allow(null),
    minPrice: Joi.number().min(0).allow(null),
    maxPrice: Joi.number().min(0).allow(null),
    checkIn: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow(null),
    checkOut: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow(null),
    guests: Joi.number().integer().positive().allow(null),
  }).required();
  const { error, value } = schema.validate(JSON.parse(output), { convert: false });
  if (error) throw new Error("Gemini returned invalid stay filters");
  return value;
}

module.exports = { interpretStaySearch, MAX_PROMPT_LENGTH };
