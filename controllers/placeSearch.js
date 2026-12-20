module.exports = async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (query.length < 2 || query.length > 120) {
    return res.status(400).json({ error: "Enter a city, neighborhood, or postal code." });
  }
  const key = process.env.OPEN_METEO_API_KEY?.trim();
  const url = new URL(key
    ? "https://customer-geocoding-api.open-meteo.com/v1/search"
    : "https://geocoding-api.open-meteo.com/v1/search");
  url.search = new URLSearchParams({ name: query, count: 6, language: "en" });
  if (key) url.searchParams.set("apikey", key);

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Place lookup failed");
    const { results = [] } = await response.json();
    const places = results.filter((result) => result.name && result.country
      && Number.isFinite(result.latitude) && Math.abs(result.latitude) <= 85
      && Number.isFinite(result.longitude) && Math.abs(result.longitude) <= 180)
      .map(({ name, admin1, country, latitude, longitude }) => ({
        name, country, latitude, longitude,
        label: [...new Set([name, admin1, country].filter(Boolean))].join(", "),
      }));
    return res.json({ places });
  } catch {
    return res.status(503).json({ error: "Place search is unavailable. You can still position the pin manually." });
  }
};
