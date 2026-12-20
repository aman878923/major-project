(() => {
  const rate = document.getElementById("price");
  const cleaningFee = document.getElementById("cleaningFee");
  const nights = document.getElementById("sampleNights");
  const status = document.getElementById("samplePriceStatus");
  const amounts = document.getElementById("samplePriceAmounts");
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
  let request;
  let timer;

  const update = () => {
    clearTimeout(timer);
    request?.abort();
    amounts.hidden = true;
    if (!rate.value || !rate.checkValidity() || !cleaningFee.checkValidity() || !nights.value || !nights.checkValidity()) {
      status.textContent = "Enter a valid nightly rate, cleaning fee, and stay length.";
      return;
    }

    status.textContent = "Updating guest price…";
    timer = setTimeout(async () => {
      const current = new AbortController();
      request = current;
      try {
        const params = new URLSearchParams({ rate: rate.value, nights: nights.value, cleaningFee: cleaningFee.value || "0" });
        const response = await fetch(`/listings/price-estimate?${params}`, { signal: current.signal });
        if (!response.ok) throw new Error("Price estimate unavailable");
        const quote = await response.json();
        if (current.signal.aborted) return;
        for (const amount of amounts.querySelectorAll("[data-price]")) {
          amount.textContent = money.format(quote[amount.dataset.price]);
        }
        status.textContent = "";
        amounts.hidden = false;
      } catch {
        if (!current.signal.aborted) status.textContent = "The estimate is unavailable. Change the rate or try again.";
      }
    }, 250);
  };

  rate.addEventListener("input", update);
  cleaningFee.addEventListener("input", update);
  nights.addEventListener("input", update);
  update();
})();
