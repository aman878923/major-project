const copyTools = document.getElementById("listingCopyTools");
if (copyTools) {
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
}

// Client-side photo upload validation (count <= 8, size <= 8 MB each)
const imageInput = document.getElementById("image");
const photoUploadStatus = document.getElementById("photoUploadStatus");
if (imageInput && photoUploadStatus) {
  imageInput.addEventListener("change", () => {
    const files = Array.from(imageInput.files || []);
    const existingCount = document.querySelectorAll("[data-photo-item]").length;
    const removedCount = document.querySelectorAll('input[name="removePhoto"]:checked').length;
    const maxBytes = 8 * 1024 * 1024;
    let error = "";

    if (existingCount - removedCount + files.length > 8) {
      error = "You can have at most 8 photos total on a listing.";
    } else {
      const oversize = files.find((f) => f.size > maxBytes);
      if (oversize) {
        error = `"${oversize.name}" exceeds the 8 MB limit.`;
      }
    }

    if (error) {
      photoUploadStatus.textContent = error;
      photoUploadStatus.hidden = false;
      imageInput.value = "";
    } else {
      photoUploadStatus.textContent = "";
      photoUploadStatus.hidden = true;
    }
  });
}

// Drag-and-drop photo reordering
const photoGrid = document.getElementById("photoOrderGrid");
if (photoGrid) {
  let draggedItem = null;
  const syncPhotoOrder = () => {
    photoGrid.querySelectorAll("[data-photo-item]").forEach((item, idx) => {
      const orderInput = item.querySelector('input[name="photoOrder"]');
      if (orderInput) orderInput.value = String(idx + 1);
    });
  };
  photoGrid.addEventListener("dragstart", (e) => {
    draggedItem = e.target.closest("[data-photo-item]");
    if (draggedItem) draggedItem.style.opacity = "0.5";
  });
  photoGrid.addEventListener("dragend", () => {
    if (draggedItem) draggedItem.style.opacity = "";
    draggedItem = null;
  });
  photoGrid.addEventListener("dragover", (e) => {
    e.preventDefault();
    const target = e.target.closest("[data-photo-item]");
    if (!draggedItem || !target || target === draggedItem) return;
    const rect = target.getBoundingClientRect();
    const after = e.clientX - rect.left > rect.width / 2;
    photoGrid.insertBefore(draggedItem, after ? target.nextSibling : target);
    syncPhotoOrder();
  });
}
