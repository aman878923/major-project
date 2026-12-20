(() => {
  const search = document.getElementById("placeSearch");
  const find = document.getElementById("findPlace");
  const results = document.getElementById("placeResults");
  const status = document.getElementById("placeStatus");
  const city = document.getElementById("location");
  const country = document.getElementById("country");
  const latitude = document.getElementById("listingLatitude");
  const longitude = document.getElementById("listingLongitude");
  const mapElement = document.getElementById("listingPinMap");
  const map = window.L?.map(mapElement, { scrollWheelZoom: false }).setView([20, 0], 2);
  let marker;

  function setPin(lat, lng, recenter = false) {
    latitude.value = Number(lat.toFixed(6));
    longitude.value = Number(lng.toFixed(6));
    if (!map) return;
    const position = [lat, lng];
    if (marker) marker.setLatLng(position);
    else {
      marker = L.marker(position, { draggable: true, alt: "Exact property pin" }).addTo(map);
      marker.on("dragend", () => {
        const point = marker.getLatLng().wrap();
        setPin(Math.max(-85, Math.min(85, point.lat)), point.lng);
      });
    }
    if (recenter) map.setView(position, 14);
  }

  function clearPin() {
    latitude.value = "";
    longitude.value = "";
    if (marker) marker.remove();
    marker = undefined;
  }

  function syncCoordinates() {
    if (latitude.value && longitude.value && latitude.checkValidity() && longitude.checkValidity()) {
      setPin(Number(latitude.value), Number(longitude.value), true);
    }
  }

  if (map) {
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    map.on("click", ({ latlng }) => {
      const point = latlng.wrap();
      if (Math.abs(point.lat) <= 85) setPin(point.lat, point.lng);
    });
    syncCoordinates();
  } else {
    mapElement.hidden = true;
    status.textContent = "The map could not load. Use place search or enter coordinates manually.";
  }

  latitude.addEventListener("change", syncCoordinates);
  longitude.addEventListener("change", syncCoordinates);
  document.getElementById("clearListingPin").addEventListener("click", clearPin);
  for (const input of [city, country]) {
    input.addEventListener("change", () => {
      if (!latitude.value && !longitude.value) return;
      clearPin();
      status.textContent = "Location changed. Choose a new pin for this location.";
    });
  }

  async function lookup() {
    if (find.disabled) return;
    results.replaceChildren();
    const query = search.value.trim() || [city.value.trim(), country.value.trim()].filter(Boolean).join(", ");
    if (query.length < 2) {
      status.textContent = "Enter a place to search.";
      return;
    }
    find.disabled = true;
    status.textContent = "Looking for matching places…";
    try {
      const response = await fetch("/listings/places?" + new URLSearchParams({ q: query }));
      if (!response.ok) throw new Error("Place search failed");
      const { places } = await response.json();
      status.textContent = places.length ? "Choose a match, then adjust the pin if needed." : "No matches. Try a nearby city or place the pin manually.";
      for (const place of places) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "list-group-item list-group-item-action";
        button.textContent = place.label;
        button.addEventListener("click", () => {
          city.value = place.name;
          country.value = place.country;
          setPin(place.latitude, place.longitude, true);
          status.textContent = "Selected " + place.label + ". Adjust the pin if needed.";
          find.focus();
          results.replaceChildren();
        });
        results.append(button);
      }
    } catch {
      status.textContent = "Place search is unavailable. You can still position the pin manually.";
    } finally {
      find.disabled = false;
    }
  }

  find.addEventListener("click", lookup);
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      lookup();
    }
  });
})();
