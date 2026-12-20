const copyTools = document.getElementById("listingCopyTools");
const copyForm = copyTools.closest("form");
const generateCopy = document.getElementById("generateListingCopy");
const copyStatus = document.getElementById("listingCopyStatus");
const copyResult = document.getElementById("listingCopyResult");
const draftTitle = document.getElementById("listingCopyTitle");
const draftDescription = document.getElementById("listingCopyDescription");

generateCopy.addEventListener("click", async () => {
  const fields = new FormData(copyForm);
  const details = ["title", "description", "location", "country", "maxGuests", "bedrooms", "beds", "bathrooms"]
    .map((field) => [field, String(fields.get(field) || "").trim()])
    .filter(([, value]) => value);
  const amenities = fields.getAll("amenities").filter(Boolean);
  if (amenities.length) details.push(["amenities", amenities.join(", ")]);
  const extra = document.getElementById("listingCopyNotes").value.trim();
  if (extra) details.push(["host notes", extra]);
  if (!details.some(([field]) => field !== "maxGuests")) {
    copyStatus.textContent = "Add some property details first.";
    return;
  }

  generateCopy.disabled = true;
  copyResult.hidden = true;
  copyStatus.textContent = "Generating a draft…";
  try {
    const response = await fetch("/listings/draft-copy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: copyTools.dataset.token,
        notes: details.map(([field, value]) => `${field}: ${value}`).join("\n").slice(0, 4000),
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not generate a draft.");
    draftTitle.textContent = result.title;
    draftDescription.textContent = result.description;
    copyStatus.textContent = "Draft ready to review.";
    copyResult.hidden = false;
  } catch (error) {
    copyStatus.textContent = error instanceof SyntaxError ? "Could not generate a draft. Try again in a minute." : error.message;
  } finally {
    generateCopy.disabled = false;
  }
});

document.getElementById("useListingCopy").addEventListener("click", () => {
  copyForm.elements.title.value = draftTitle.textContent;
  copyForm.elements.description.value = draftDescription.textContent;
  copyForm.elements.title.focus();
  copyStatus.textContent = "Draft applied. You can edit it before saving.";
});
