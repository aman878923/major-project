document.addEventListener("DOMContentLoaded", () => {
  const themeToggle = document.getElementById("themeToggle");
  const currentTheme = document.documentElement.getAttribute("data-theme") || "light";

  const updateThemeIcon = (theme) => {
    if (!themeToggle) return;
    if (theme === "dark") {
      themeToggle.innerHTML = '<i class="bi bi-sun-fill text-warning"></i>';
      themeToggle.setAttribute("title", "Switch to light mode");
      themeToggle.setAttribute("aria-label", "Switch to light mode");
    } else {
      themeToggle.innerHTML = '<i class="bi bi-moon-stars-fill"></i>';
      themeToggle.setAttribute("title", "Switch to dark mode");
      themeToggle.setAttribute("aria-label", "Switch to dark mode");
    }
  };

  document.documentElement.setAttribute("data-theme", currentTheme);
  document.documentElement.setAttribute("data-bs-theme", currentTheme);
  updateThemeIcon(currentTheme);

  if (themeToggle) {
    themeToggle.addEventListener("click", () => {
      const activeTheme = document.documentElement.getAttribute("data-theme");
      const nextTheme = activeTheme === "light" ? "dark" : "light";

      document.documentElement.setAttribute("data-theme", nextTheme);
      document.documentElement.setAttribute("data-bs-theme", nextTheme);
      try {
        localStorage.setItem("theme", nextTheme);
      } catch {}
      updateThemeIcon(nextTheme);
    });
  }
});
