(() => {
  const pages = [
    {
      href: "index.html",
      chapter: "Start here",
      label: "0 · Course map",
      short: "Course hub",
      description: "Plan the path from machine model to timed rehearsal."
    },
    {
      href: "problem-solving-method.html",
      chapter: "Chapter 1",
      label: "1 · How to think",
      short: "Problem-solving method",
      description: "Use a repeatable path from contract and proof to measured change."
    },
    {
      href: "gpu-kernel-skills.html",
      chapter: "Chapter 2",
      label: "2 · Learn and drill",
      short: "Skills & MCQ",
      description: "Build the CUDA machine model and diagnose profiler evidence."
    },
    {
      href: "coding-practice.html",
      chapter: "Chapter 3",
      label: "3 · Write kernels",
      short: "Coding practice",
      description: "Turn contracts and ownership into correct, testable kernels."
    },
    {
      href: "mock-assessment.html",
      chapter: "Chapter 4",
      label: "4 · Rehearse",
      short: "Mock assessment",
      description: "Practice unfamiliar-kernel judgment under realistic constraints."
    }
  ];

  const desktopSidebarKey = "cuda-course-sidebar-collapsed";

  function currentFile() {
    const file = window.location.pathname.split("/").pop();
    return file && file.includes(".") ? file : "index.html";
  }

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function makeLink(href, className, text) {
    const link = makeElement("a", className, text);
    link.href = href;
    return link;
  }

  function initializeBookNavigation() {
    if (document.body.classList.contains("book-ready")) return;

    const header = document.querySelector(".topbar");
    const main = document.querySelector("main#main");
    const footer = document.querySelector("footer");
    const pageNav = main?.querySelector(".page-nav");
    const titleGroup = header?.querySelector(":scope > div");
    const heading = titleGroup?.querySelector("h1");
    const eyebrow = titleGroup?.querySelector(".eyebrow");
    const siteNav = header?.querySelector(".site-nav");
    const themeToggle = header?.querySelector(".site-theme-toggle");
    if (!header || !main || !footer || !pageNav || !heading || !siteNav) return;

    const file = currentFile();
    const pageIndex = Math.max(0, pages.findIndex(page => page.href === file));
    const page = pages[pageIndex];
    const sectionLinks = [...pageNav.querySelectorAll('a[href^="#"]')].map(link => ({
      id: link.getAttribute("href").slice(1),
      label: link.textContent.trim()
    }));

    const hero = makeElement("div", "chapter-hero");
    const heroMeta = makeElement("div", "chapter-hero-meta");
    heroMeta.append(
      makeElement("span", "chapter-number", page.chapter),
      makeElement("span", "chapter-purpose", page.description)
    );
    hero.append(heroMeta);
    if (eyebrow) hero.append(eyebrow);
    hero.append(heading);
    main.insertBefore(hero, main.firstChild);

    const menuButton = makeElement("button", "reader-icon-button menu-button", "☰");
    menuButton.type = "button";
    menuButton.setAttribute("aria-label", "Toggle course chapters");
    menuButton.setAttribute("aria-controls", "course-sidebar");
    menuButton.setAttribute("aria-expanded", "true");

    const brand = makeLink("index.html", "reader-brand", "");
    brand.setAttribute("aria-label", "CUDA Assessment Prep home");
    brand.append(
      makeElement("span", "reader-brand-mark", "C∥"),
      makeElement("strong", "", "CUDA Assessment Prep")
    );

    const location = makeElement("div", "reader-location");
    location.append(
      makeElement("span", "", page.chapter),
      makeElement("strong", "", page.short)
    );

    const progressSummary = makeElement("div", "course-progress-summary");
    progressSummary.setAttribute("aria-label", `Course chapter ${pageIndex + 1} of ${pages.length}`);
    progressSummary.append(
      makeElement("span", "", "COURSE"),
      makeElement("strong", "", `${pageIndex + 1} / ${pages.length} chapters`)
    );

    const actions = makeElement("div", "reader-actions");
    if (themeToggle) actions.append(themeToggle);

    const progressTrack = makeElement("div", "reading-progress-track");
    progressTrack.setAttribute("aria-hidden", "true");
    const progressBar = makeElement("span", "reading-progress-bar");
    progressTrack.append(progressBar);

    header.replaceChildren(menuButton, brand, location, progressSummary, actions, progressTrack);
    header.className = "reader-header topbar";

    const sidebar = makeElement("aside", "book-sidebar");
    sidebar.id = "course-sidebar";
    sidebar.setAttribute("aria-label", "Course chapters");

    const sidebarHead = makeElement("div", "sidebar-head");
    const sidebarTitle = makeElement("div", "");
    sidebarTitle.append(
      makeElement("strong", "", "Course chapters"),
      makeElement("span", "", "Read in order or jump to a topic")
    );
    const closeButton = makeElement("button", "reader-icon-button sidebar-close", "×");
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Close course chapters");
    sidebarHead.append(sidebarTitle, closeButton);

    const chapterNav = makeElement("nav", "book-course-nav");
    chapterNav.setAttribute("aria-label", "CUDA course chapter list");
    pages.forEach((entry, index) => {
      const group = makeElement("div", "book-nav-group");
      const groupLabel = makeElement("p", "book-nav-chapter", entry.chapter);
      const pageLink = makeLink(entry.href, "book-nav-page", entry.label);
      pageLink.append(makeElement("span", "", entry.description));
      if (index === pageIndex) {
        group.classList.add("is-current");
        pageLink.setAttribute("aria-current", "page");
      }
      group.append(groupLabel, pageLink);

      if (index === pageIndex && sectionLinks.length) {
        const sectionList = makeElement("div", "book-section-list");
        sectionList.setAttribute("aria-label", "On this page");
        sectionLinks.forEach(section => {
          const link = makeLink(`#${section.id}`, "book-section-link", section.label);
          link.dataset.sectionId = section.id;
          sectionList.append(link);
        });
        group.append(sectionList);
      }
      chapterNav.append(group);
    });

    const sidebarFoot = makeElement("div", "sidebar-foot");
    sidebarFoot.append(
      makeElement("strong", "", "Assessment thinking loop"),
      makeElement("span", "", "Contract → Correctness → Evidence → Change → Re-test")
    );
    sidebar.append(sidebarHead, chapterNav, sidebarFoot);

    const content = makeElement("div", "book-content");
    const shell = makeElement("div", "book-shell");
    header.insertAdjacentElement("afterend", shell);
    shell.append(sidebar, content);
    content.append(main, footer);

    const previous = pages[pageIndex - 1];
    const next = pages[pageIndex + 1];
    const pagination = makeElement("nav", "lesson-pagination");
    pagination.setAttribute("aria-label", "Previous and next course chapters");
    if (previous) {
      const previousLink = makeLink(previous.href, "lesson-link previous", "");
      previousLink.append(
        makeElement("span", "", "← Previous chapter"),
        makeElement("strong", "", previous.short)
      );
      pagination.append(previousLink);
    } else {
      pagination.append(makeElement("span", "lesson-link lesson-placeholder", "Start of course"));
    }
    if (next) {
      const nextLink = makeLink(next.href, "lesson-link next", "");
      nextLink.append(
        makeElement("span", "", "Next chapter →"),
        makeElement("strong", "", next.short)
      );
      pagination.append(nextLink);
    } else {
      const restartLink = makeLink("index.html", "lesson-link next", "");
      restartLink.append(
        makeElement("span", "", "Review the plan ↻"),
        makeElement("strong", "", "Course hub")
      );
      pagination.append(restartLink);
    }
    main.append(pagination);

    const backdrop = makeElement("button", "sidebar-backdrop");
    backdrop.type = "button";
    backdrop.tabIndex = -1;
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.hidden = true;
    shell.insertAdjacentElement("afterend", backdrop);

    siteNav.hidden = true;
    pageNav.hidden = true;
    document.body.classList.add("book-ready");

    const mobileQuery = window.matchMedia("(max-width: 1020px)");

    function setSidebar(open) {
      if (mobileQuery.matches) {
        document.body.classList.toggle("sidebar-open", open);
        document.body.classList.remove("sidebar-collapsed");
        backdrop.hidden = !open;
      } else {
        document.body.classList.toggle("sidebar-collapsed", !open);
        document.body.classList.remove("sidebar-open");
        backdrop.hidden = true;
        try {
          localStorage.setItem(desktopSidebarKey, open ? "false" : "true");
        } catch {
          // The navigation still works if storage is unavailable.
        }
      }
      menuButton.setAttribute("aria-expanded", String(open));
    }

    function restoreSidebar() {
      if (mobileQuery.matches) {
        setSidebar(false);
        return;
      }
      let collapsed = false;
      try {
        collapsed = localStorage.getItem(desktopSidebarKey) === "true";
      } catch {
        // Use the expanded desktop default.
      }
      setSidebar(!collapsed);
    }

    menuButton.addEventListener("click", () => {
      const open = mobileQuery.matches
        ? !document.body.classList.contains("sidebar-open")
        : document.body.classList.contains("sidebar-collapsed");
      setSidebar(open);
      if (open && mobileQuery.matches) closeButton.focus();
    });
    closeButton.addEventListener("click", () => {
      setSidebar(false);
      menuButton.focus();
    });
    backdrop.addEventListener("click", () => setSidebar(false));
    chapterNav.addEventListener("click", event => {
      if (mobileQuery.matches && event.target.closest("a")) setSidebar(false);
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && document.body.classList.contains("sidebar-open")) {
        setSidebar(false);
        menuButton.focus();
      }
    });
    mobileQuery.addEventListener?.("change", restoreSidebar);
    restoreSidebar();

    const observedSections = sectionLinks
      .map(section => document.getElementById(section.id))
      .filter(Boolean);
    const tocLinks = [...sidebar.querySelectorAll(".book-section-link")];

    function markCurrentSection(id) {
      tocLinks.forEach(link => {
        const current = link.dataset.sectionId === id;
        link.classList.toggle("is-active", current);
        if (current) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    }

    if (observedSections.length && "IntersectionObserver" in window) {
      const sectionObserver = new IntersectionObserver(entries => {
        const visible = entries
          .filter(entry => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top);
        if (visible[0]) markCurrentSection(visible[0].target.id);
      }, { rootMargin: "-18% 0px -68% 0px", threshold: [0, 0.01] });
      observedSections.forEach(section => sectionObserver.observe(section));
    }
    markCurrentSection(window.location.hash.slice(1) || observedSections[0]?.id);
    window.addEventListener("hashchange", () => markCurrentSection(window.location.hash.slice(1)));

    function updateReadingProgress() {
      const start = main.offsetTop;
      const available = Math.max(1, main.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, (window.scrollY - start) / available));
      progressBar.style.transform = `scaleX(${progress})`;
    }
    updateReadingProgress();
    window.addEventListener("scroll", updateReadingProgress, { passive: true });
    window.addEventListener("resize", updateReadingProgress);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeBookNavigation, { once: true });
  } else {
    initializeBookNavigation();
  }
})();
