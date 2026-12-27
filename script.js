const DEFAULT_ADMIN_PASSWORD = "sekoni12345678";
const LANGUAGE_TEXT = {
  en: {
    home: "Home",
    about: "About",
    videos: "Videos",
    events: "Events",
    live: "Live program",
    contact: "Get in touch",
    languageTitle: "Choose your language",
    languageText: "Select the language you want to use on this website.",
    english: "English",
    arabic: "Arabic",
    signIn: "Admin password",
    continue: "Continue to studio",
    wrongPassword: "Wrong password. Please try again.",
  },
  ar: {
    home: "الرئيسية",
    about: "من نحن",
    videos: "الفيديوهات",
    events: "الفعاليات",
    live: "البث المباشر",
    contact: "تواصل معنا",
    languageTitle: "اختر لغتك",
    languageText: "اختر اللغة التي تريد استخدامها على الموقع.",
    english: "الإنجليزية",
    arabic: "العربية",
    signIn: "كلمة المرور",
    continue: "متابعة إلى الاستوديو",
    wrongPassword: "كلمة المرور غير صحيحة. حاول مرة أخرى.",
  },
};

function getStoredLanguage() {
  return localStorage.getItem("dr-language") || "en";
}

function setLanguage(language) {
  const selected = LANGUAGE_TEXT[language] || LANGUAGE_TEXT.en;
  localStorage.setItem("dr-language", language);
  document.documentElement.lang = language;
  document.body.dataset.lang = language;

  const navLabels = {
    home: selected.home,
    about: selected.about,
    videos: selected.videos,
    events: selected.events,
    live: selected.live,
    contact: selected.contact,
  };

  document.querySelectorAll(".site-nav a").forEach((link) => {
    const href = link.getAttribute("href") || "";
    if (href === "index.html") link.innerHTML = navLabels.home;
    if (href === "about.html") link.innerHTML = navLabels.about;
    if (href === "videos.html") link.innerHTML = navLabels.videos;
    if (href === "events.html") link.innerHTML = navLabels.events;
    if (href === "live.html") link.innerHTML = navLabels.live;
    if (href === "contact.html") {
      link.innerHTML = `${navLabels.contact} <span aria-hidden="true">↗</span>`;
    }
  });

  document.querySelectorAll("[data-i18n]").forEach((element) => {
    const key = element.dataset.i18n;
    if (selected[key]) {
      element.textContent = selected[key];
    }
  });

  const gateLabel = document.querySelector("#gate-password-label");
  if (gateLabel) gateLabel.textContent = selected.signIn;

  const gateButton = document.querySelector("[data-admin-gate] button[type='submit']");
  if (gateButton) gateButton.innerHTML = `${selected.continue} <span aria-hidden="true">→</span>`;

  const languageOverlay = document.getElementById("language-selection");
  if (languageOverlay) {
    const cardTitle = languageOverlay.querySelector("h2");
    const cardText = languageOverlay.querySelector("p");
    const englishButton = languageOverlay.querySelector("[data-lang-select='en']");
    const arabicButton = languageOverlay.querySelector("[data-lang-select='ar']");
    if (cardTitle) cardTitle.textContent = selected.languageTitle;
    if (cardText) cardText.textContent = selected.languageText;
    if (englishButton) englishButton.textContent = selected.english;
    if (arabicButton) arabicButton.textContent = selected.arabic;
  }
}

function showLanguageSelector() {
  const overlay = document.getElementById("language-selection");
  if (overlay) return;

  const wrapper = document.createElement("div");
  wrapper.id = "language-selection";
  wrapper.className = "language-overlay";
  wrapper.innerHTML = `
    <div class="language-card">
      <p class="language-tag">Language</p>
      <h2>Choose your language</h2>
      <p>Select the language you want to use on this website.</p>
      <div class="language-buttons">
        <button type="button" class="button button-gold language-button" data-lang-select="en">English</button>
        <button type="button" class="button button-outline language-button" data-lang-select="ar">Arabic</button>
      </div>
    </div>
  `;

  wrapper.querySelectorAll("[data-lang-select]").forEach((button) => {
    button.addEventListener("click", () => {
      const language = button.dataset.langSelect || "en";
      setLanguage(language);
      wrapper.remove();
    });
  });

  document.body.prepend(wrapper);
}

const menuToggle = document.querySelector(".menu-toggle");
const primaryNav = document.querySelector("#primary-nav");

if (menuToggle && primaryNav) {
  menuToggle.addEventListener("click", () => {
    const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!isOpen));
    primaryNav.classList.toggle("is-open", !isOpen);
  });
}

const currentPage = window.location.pathname.split("/").pop() || "index.html";
document.querySelectorAll(".site-nav a").forEach((link) => {
  if (link.getAttribute("href") === currentPage) {
    link.setAttribute("aria-current", "page");
  }
});

document.querySelectorAll("[data-year]").forEach((element) => {
  element.textContent = String(new Date().getFullYear());
});

const emailAddress = "mutalibabdurrahman4@gmail.com";
document.querySelectorAll("[data-email-form]").forEach((form) => {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const status = form.querySelector("[data-form-status]");
    const isVideoForm = form.dataset.emailForm === "video";
    const subject = isVideoForm
      ? `Video suggestion: ${formData.get("videoTitle")}`
      : `${formData.get("topic")} — ${formData.get("name")}`;
    const message = isVideoForm
      ? [
          `From: ${formData.get("name")} (${formData.get("email")})`,
          `Video title: ${formData.get("videoTitle")}`,
          `Video link: ${formData.get("videoUrl")}`,
          "",
          formData.get("message") || "",
        ].join("\n")
      : `From: ${formData.get("name")} (${formData.get("email")})\n\n${formData.get("message")}`;
    const mailto = `mailto:${emailAddress}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
    status.textContent = "Opening your email app. Review the message and press Send to deliver it.";
    window.location.href = mailto;
  });
});

const adminGate = document.querySelector("[data-admin-gate]");
if (adminGate) {
  const passwordInput = document.querySelector("#gate-password");
  const gateStatus = document.querySelector("[data-gate-status]");
  adminGate.addEventListener("submit", (event) => {
    event.preventDefault();
    const password = String(passwordInput?.value || "").trim();
    if (password !== DEFAULT_ADMIN_PASSWORD) {
      if (gateStatus) gateStatus.textContent = LANGUAGE_TEXT[getStoredLanguage()]?.wrongPassword || "Wrong password. Please try again.";
      if (passwordInput) passwordInput.focus();
      return;
    }
    localStorage.setItem("dr-admin-auth", "true");
    const next = new URLSearchParams(window.location.search).get("next");
    if (next === "events.html") sessionStorage.setItem("dr-events-access", "true");
    window.location.href = ["add-video.html", "events.html"].includes(next) ? next : "add-video.html";
  });
}

if (!localStorage.getItem("dr-language")) {
  showLanguageSelector();
} else {
  setLanguage(getStoredLanguage());
}


