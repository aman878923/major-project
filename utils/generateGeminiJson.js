async function generateGeminiJson(instruction, input, responseJsonSchema) {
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
        systemInstruction: { parts: [{ text: instruction }] },
        contents: [{ role: "user", parts: [{ text: input }] }],
        generationConfig: { responseMimeType: "application/json", responseJsonSchema },
      }),
    }
  );
  if (!response.ok) throw new Error(`Gemini returned HTTP ${response.status}`);
  const result = await response.json();
  const candidate = result.candidates?.[0];
  if (candidate?.finishReason !== "STOP") throw new Error("Gemini did not complete the response");
  const output = candidate.content?.parts?.filter((part) => !part.thought)
    .map((part) => part.text || "").join("");
  return JSON.parse(output);
}

module.exports = generateGeminiJson;
