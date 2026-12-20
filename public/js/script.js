// Form validation, navbar scroll elevation, and gentle flash auto-dismiss
(() => {
  "use strict";

  const forms = document.querySelectorAll(".needs-validation");
  Array.from(forms).forEach((form) => {
    form.addEventListener(
      "submit",
      (event) => {
        if (event.submitter?.formNoValidate) return;
        if (!form.checkValidity()) {
          event.preventDefault();
          event.stopPropagation();
          form.querySelector("input:invalid, select:invalid, textarea:invalid")?.focus();
        }
        form.classList.add("was-validated");
      },
      false
    );
  });

  // Subtle navbar shadow when scrolled
  const navbar = document.getElementById("mainNavbar");
  if (navbar) {
    const syncScrollState = () => {
      navbar.classList.toggle("scrolled", window.scrollY > 12);
    };
    syncScrollState();
    window.addEventListener("scroll", syncScrollState, { passive: true });
  }
})();
