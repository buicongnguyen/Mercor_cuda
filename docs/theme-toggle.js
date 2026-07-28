(() => {
  const KEY = "site-color-theme";
  const THEMES = ["system", "light", "dark"];
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: dark)");

  function readTheme() {
    try {
      const saved = localStorage.getItem(KEY);
      return THEMES.includes(saved) ? saved : "system";
    } catch {
      return "system";
    }
  }

  function effectiveTheme(theme) {
    return theme === "system" ? (media.matches ? "dark" : "light") : theme;
  }

  function updateButton(theme) {
    const button = document.querySelector(".site-theme-toggle");
    if (!button) return;

    const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    const effective = effectiveTheme(theme);
    const icons = { system: "◐", light: "☀", dark: "☾" };
    const names = { system: "System", light: "Light", dark: "Dark" };

    button.innerHTML =
      `<span aria-hidden="true">${icons[theme]}</span>` +
      `<span class="site-theme-toggle-label">Theme: ${names[theme]}</span>`;
    button.dataset.theme = theme;
    button.setAttribute(
      "aria-label",
      `Color theme is ${theme}${theme === "system" ? ` (${effective})` : ""}. Activate to use ${next} theme.`
    );
  }

  function apply(theme, persist = false) {
    const selected = THEMES.includes(theme) ? theme : "system";
    root.dataset.siteTheme = selected;

    if (persist) {
      try {
        if (selected === "system") localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, selected);
      } catch {
        // Storage can be unavailable; the current page still changes theme.
      }
    }

    updateButton(selected);
  }

  function bindButton(button) {
    if (button.dataset.themeBound === "true") return;
    button.dataset.themeBound = "true";
    button.type = "button";
    button.addEventListener("click", () => {
      const current = button.dataset.theme || "system";
      const next = THEMES[(THEMES.indexOf(current) + 1) % THEMES.length];
      apply(next, true);
    });
  }

  function initialize() {
    let button = document.querySelector(".site-theme-toggle");
    if (!button) {
      button = document.createElement("button");
      button.className = "site-theme-toggle";
      const header = document.querySelector(".topbar");
      const siteNav = header?.querySelector(".site-nav, nav[aria-label='Site navigation']");
      if (siteNav) siteNav.insertAdjacentElement("afterend", button);
      else if (header) header.appendChild(button);
      else document.body.prepend(button);
    }

    bindButton(button);
    updateButton(root.dataset.siteTheme || readTheme());
  }

  apply(readTheme());
  media.addEventListener?.("change", () => {
    if ((root.dataset.siteTheme || "system") === "system") updateButton("system");
  });
  window.addEventListener("storage", (event) => {
    if (event.storageArea === localStorage && (event.key === KEY || event.key === null)) {
      apply(readTheme());
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();
