(() => {
const API_ENDPOINT = "api/index.php";
let adminCsrfToken = "";
const VIDEO_CATEGORIES = ["Quran", "Hadith", "Islamic Lectures", "Reflections", "Community Events", "Other"];

function openVideoDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("dr-video-library", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("files", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open video storage."));
  });
}

async function storeLocalVideoFile(id, file) {
  const database = await openVideoDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction("files", "readwrite");
    transaction.objectStore("files").put({ id, file });
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Could not save the video file."));
    transaction.onabort = () => reject(transaction.error || new Error("Video storage was interrupted."));
  }).finally(() => database.close());
}

async function getLocalVideoFile(id) {
  const database = await openVideoDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("files", "readonly");
    const request = transaction.objectStore("files").get(id);
    request.onsuccess = () => resolve(request.result?.file || null);
    request.onerror = () => reject(request.error || new Error("Could not read the saved video file."));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => database.close();
  });
}

async function deleteLocalVideoFile(id) {
  const database = await openVideoDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction("files", "readwrite");
    transaction.objectStore("files").delete(id);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Could not delete the video file."));
    transaction.onabort = () => reject(transaction.error || new Error("Video deletion was interrupted."));
  }).finally(() => database.close());
}

async function prepareVideoForPlayback(video) {
  if (!video.localStored) {
    return video.url?.startsWith("blob:")
      ? { ...video, url: "", storageMissing: true }
      : video;
  }
  const file = await getLocalVideoFile(video.id);
  return file
    ? { ...video, url: URL.createObjectURL(file) }
    : { ...video, url: "", storageMissing: true };
}

function getStoredItems(key, fallback = []) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function saveStoredItems(key, items) {
  localStorage.setItem(key, JSON.stringify(items));
}

function createLocalVideoRecord(file, title, category) {
  const fileName = file && typeof file.name === "string" ? file.name : "video";
  const recordId = `local-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  return {
    id: recordId,
    title: title || fileName.replace(/\.[^.]+$/, "") || "Untitled video",
    fileName,
    category: VIDEO_CATEGORIES.includes(category) ? category : "Other",
    savedAt: Date.now(),
    source: "upload",
    localStored: true,
  };
}

async function siteApi(action, options = {}) {
  const localAuth = localStorage.getItem("dr-admin-auth") === "true";
  const isLocalMode = location.protocol === "file:" || !window.fetch;

  if (isLocalMode) {
    if (action === "login") {
      const password = options.body && typeof options.body === "object" ? String(options.body.password || "") : "";
      if (password !== "sekoni12345678") {
        throw new Error("Wrong password. Please try again.");
      }
      localStorage.setItem("dr-admin-auth", "true");
      return { authenticated: true, csrfToken: "local" };
    }

    if (action === "session") {
      return { authenticated: localAuth, csrfToken: "local" };
    }

    if (action === "logout") {
      localStorage.removeItem("dr-admin-auth");
      return {};
    }

    if (action === "videos") {
      if (options.method === "DELETE" && options.id) {
        const videos = getStoredItems("dr-videos", []);
        const nextVideos = videos.filter((video) => video.id !== options.id);
        await deleteLocalVideoFile(options.id);
        saveStoredItems("dr-videos", nextVideos);
        return { videos: nextVideos };
      }
      if (options.method === "POST" && options.body instanceof FormData) {
        const file = options.body.get("video");
        const title = String(options.body.get("title") || "").trim();
        const category = String(options.body.get("category") || "Other");
        if (!file) throw new Error("No video file was supplied.");
        const videos = getStoredItems("dr-videos", []);
        const record = createLocalVideoRecord(file, title, category);
        await storeLocalVideoFile(record.id, file);
        const nextVideos = [record, ...videos];
        saveStoredItems("dr-videos", nextVideos);
        return { videos: nextVideos };
      }
      return { videos: getStoredItems("dr-videos", []) };
    }

    if (action === "events") {
      if (options.method === "DELETE" && options.id) {
        const events = getStoredItems("dr-events", []);
        const nextEvents = events.filter((event) => event.id !== options.id);
        saveStoredItems("dr-events", nextEvents);
        return { events: nextEvents };
      }
      if (options.method === "POST" && options.body && typeof options.body === "object") {
        const payload = options.body;
        const eventRecord = {
          id: `local-event-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
          title: String(payload.title || "Untitled event").trim(),
          date: payload.date || new Date().toISOString(),
          event_date: payload.date || new Date().toISOString(),
          location: String(payload.location || "").trim(),
          description: String(payload.description || "").trim(),
        };
        const events = getStoredItems("dr-events", []);
        const nextEvents = [eventRecord, ...events];
        saveStoredItems("dr-events", nextEvents);
        return { events: nextEvents };
      }
      return { events: getStoredItems("dr-events", []) };
    }

    if (action === "upload") {
      if (options.method === "POST" && options.body instanceof FormData) {
        const file = options.body.get("video");
        const title = String(options.body.get("title") || "").trim();
        const category = String(options.body.get("category") || "Other");
        if (!file) throw new Error("No video file was supplied.");
        const videos = getStoredItems("dr-videos", []);
        const record = createLocalVideoRecord(file, title, category);
        await storeLocalVideoFile(record.id, file);
        const nextVideos = [record, ...videos];
        saveStoredItems("dr-videos", nextVideos);
        return { ok: true, videos: nextVideos };
      }
    }

    return {};
  }

  const url = `${API_ENDPOINT}?action=${encodeURIComponent(action)}${options.id ? `&id=${encodeURIComponent(options.id)}` : ""}`;
  const request = {
    method: options.method || "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: {},
  };
  if (options.csrf) request.headers["X-CSRF-Token"] = adminCsrfToken;
  if (options.body instanceof FormData) {
    request.body = options.body;
  } else if (options.body !== undefined) {
    request.headers["Content-Type"] = "application/json";
    request.body = JSON.stringify(options.body);
  }

  try {
    const response = await fetch(url, request);
    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error("The site service returned an invalid response. Check that the PHP API files are installed on the hosted site.");
    }
    if (!response.ok) throw new Error(data.error || `The site service returned error ${response.status}.`);
    return data;
  } catch (error) {
    if (action === "login") {
      throw error;
    }
    if (action === "session") {
      return { authenticated: localAuth, csrfToken: "local" };
    }
    if (action === "logout") {
      localStorage.removeItem("dr-admin-auth");
      return {};
    }
    if (action === "videos") {
      return { videos: getStoredItems("dr-videos", []) };
    }
    if (action === "events") {
      return { events: getStoredItems("dr-events", []) };
    }
    throw error;
  }
}

function showStatus(element, message, isError = false) {
  if (!element) return;
  element.textContent = message;
  element.classList.toggle("status-error", isError);
}

function mediaUrl(video) {
  if (video.localStored || video.storageMissing) return video.url || "";
  return video.url || `api/video.php?id=${encodeURIComponent(video.id)}`;
}

function makeVideoCard(video, allowDelete = false, onDelete = null) {
  const card = document.createElement("article");
  card.className = "video-card";
  card.dataset.videoId = video.id || "";

  const player = document.createElement("video");
  player.className = "local-video";
  player.controls = true;
  player.preload = "metadata";
  player.playsInline = true;
  const source = mediaUrl(video);
  if (source) player.src = source;
  player.setAttribute("aria-label", `Play ${video.title}`);

  const info = document.createElement("div");
  info.className = "video-info";
  const category = document.createElement("span");
  category.className = "video-category";
  category.textContent = video.category || "Uncategorized";
  card.dataset.category = category.textContent.toLocaleLowerCase();
  const title = document.createElement("h3");
  title.textContent = video.title;
  const fileName = document.createElement("p");
  fileName.textContent = video.storageMissing
    ? "This upload used a temporary link. Upload the video again to make it playable."
    : video.fileName || "";
  info.append(category, title, fileName);

  if (allowDelete && onDelete) {
    const deleteButton = document.createElement("button");
    deleteButton.className = "studio-text-button";
    deleteButton.type = "button";
    deleteButton.textContent = "Delete saved video";
    deleteButton.addEventListener("click", async () => {
      deleteButton.disabled = true;
      try {
        await onDelete(video.id, card);
      } catch (error) {
        deleteButton.disabled = false;
        showStatus(document.querySelector("[data-managed-video-status]"), `Could not delete video: ${error.message}`, true);
      }
    });
    info.append(deleteButton);
  }

  card.append(player, info);
  return card;
}

function filterVideoCards() {
  const search = document.querySelector("[data-video-search]");
  const status = document.querySelector("[data-video-search-status]");
  const categoryFilter = document.querySelector("[data-video-category-filter]");
  if (!search || !status) return;

  const query = search.value.trim().toLocaleLowerCase();
  const selectedCategory = (categoryFilter?.value || "").toLocaleLowerCase();
  const cards = Array.from(document.querySelectorAll("[data-video-gallery] .video-card, [data-persistent-video-gallery] .video-card"));
  let visibleCount = 0;
  cards.forEach((card) => {
    const category = (card.dataset.category || "uncategorized").toLocaleLowerCase();
    const matches = card.textContent.toLocaleLowerCase().includes(query)
      && (!selectedCategory || category === selectedCategory);
    card.hidden = !matches;
    if (matches) visibleCount += 1;
  });
  status.textContent = (query || selectedCategory) && !visibleCount
    ? "No videos match your filters."
    : query || selectedCategory
      ? `${visibleCount} video${visibleCount === 1 ? "" : "s"} found.`
      : "";
}

function eventDateValue(eventRecord) {
  const value = eventRecord.event_date || eventRecord.date || "";
  return new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
}

function makeEventCard(eventRecord, onDelete) {
  const card = document.createElement("article");
  card.className = "event-card";

  const date = eventDateValue(eventRecord);
  const isPast = !Number.isNaN(date.getTime()) && date < new Date();
  const badge = document.createElement("span");
  badge.className = `event-card-badge${isPast ? " event-card-badge-past" : ""}`;
  badge.textContent = isPast ? "Past event" : "Upcoming";
  const dateLabel = document.createElement("span");
  dateLabel.className = "event-card-date";
  dateLabel.textContent = Number.isNaN(date.getTime())
    ? eventRecord.event_date || eventRecord.date
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
  const title = document.createElement("h3");
  title.textContent = eventRecord.title;
  const location = document.createElement("p");
  location.className = "event-card-location";
  location.textContent = eventRecord.location || "Location to be announced";
  const description = document.createElement("p");
  description.className = "event-card-description";
  description.textContent = eventRecord.description;
  card.append(badge, dateLabel, title, location, description);

  if (onDelete) {
    const deleteButton = document.createElement("button");
    deleteButton.className = "studio-text-button";
    deleteButton.type = "button";
    deleteButton.textContent = "Delete event";
    deleteButton.addEventListener("click", async () => {
      deleteButton.disabled = true;
      try {
        await onDelete(eventRecord.id, card);
      } catch (error) {
        deleteButton.disabled = false;
        showStatus(document.querySelector("[data-managed-events-status]"), `Could not delete event: ${error.message}`, true);
      }
    });
    card.append(deleteButton);
  }
  return card;
}

async function refreshPublicEvents() {
  const publicGallery = document.querySelector("[data-public-events]");
  const publicStatus = document.querySelector("[data-public-events-status]");
  const homeGallery = document.querySelector("[data-home-next-event]");
  if (!publicGallery && !homeGallery) return;

  const protectedSchedule = document.querySelector("[data-private-event-content]");
  const eventAccessGranted = !protectedSchedule || sessionStorage.getItem("dr-events-access") === "true";
  if (!eventAccessGranted || localStorage.getItem("dr-admin-auth") !== "true") {
    if (publicGallery) {
      publicGallery.replaceChildren();
      showStatus(publicStatus, "Sign in to view the event schedule.");
    }
    if (homeGallery) {
      const signInLink = document.createElement("a");
      signInLink.className = "text-link";
      signInLink.href = "events.html";
      signInLink.textContent = "Sign in to view upcoming events";
      homeGallery.replaceChildren(signInLink);
    }
    return;
  }

  try {
    const { events } = await siteApi("events");
    const orderedEvents = events.sort((first, second) => eventDateValue(first) - eventDateValue(second));
    if (publicGallery) {
      publicGallery.replaceChildren(...orderedEvents.map((event) => makeEventCard(event)));
      showStatus(publicStatus, orderedEvents.length
        ? `${orderedEvents.length} event${orderedEvents.length === 1 ? "" : "s"} listed.`
        : "There are no upcoming events right now.");
    }
    if (homeGallery) {
      homeGallery.replaceChildren();
      const nextEvent = orderedEvents.find((event) => eventDateValue(event) >= new Date());
      if (nextEvent) {
        homeGallery.append(makeEventCard(nextEvent));
      } else {
        const empty = document.createElement("p");
        empty.className = "home-feed-empty";
        empty.textContent = "There are no upcoming events right now.";
        homeGallery.append(empty);
      }
    }
    return orderedEvents;
  } catch (error) {
    showStatus(publicStatus, `Could not load events from the website: ${error.message}`, true);
    if (homeGallery) {
      const message = document.createElement("p");
      message.className = "home-feed-empty";
      message.textContent = `Could not load events from the website: ${error.message}`;
      homeGallery.replaceChildren(message);
    }
  }
}

async function refreshPublicVideos() {
  const videoGallery = document.querySelector("[data-persistent-video-gallery]");
  const videoStatus = document.querySelector("[data-saved-video-status]");
  const homeVideo = document.querySelector("[data-home-latest-video]");
  if (!videoGallery && !homeVideo) return;

  try {
    const { videos: records } = await siteApi("videos");
    const videos = await Promise.all(records
      .sort((first, second) => Number(second.savedAt) - Number(first.savedAt))
      .map(prepareVideoForPlayback));
    if (videoGallery) {
      videoGallery.replaceChildren(...videos.map((video) => makeVideoCard(video)));
      showStatus(videoStatus, videos.length
        ? `${videos.length} video${videos.length === 1 ? "" : "s"} in the shared website library.`
        : "No videos have been added to the shared library yet.");
      filterVideoCards();
    }
    if (homeVideo) {
      homeVideo.replaceChildren();
      if (videos[0]) {
        homeVideo.append(makeVideoCard(videos[0]));
      } else {
        const empty = document.createElement("p");
        empty.className = "home-feed-empty";
        empty.textContent = "The latest uploaded video will appear here.";
        homeVideo.append(empty);
      }
    }
  } catch (error) {
    showStatus(videoStatus, `Could not load videos from the website: ${error.message}`, true);
    if (homeVideo) {
      const message = document.createElement("p");
      message.className = "home-feed-empty";
      message.textContent = `Could not load the shared video library: ${error.message}`;
      homeVideo.replaceChildren(message);
    }
  }
}

async function loadManagedVideos(gallery, status) {
  try {
    const { videos: records } = await siteApi("videos");
    const videos = await Promise.all(records.map(prepareVideoForPlayback));
    gallery.replaceChildren(...videos.map((video) => makeVideoCard(video, true, async (id, card) => {
      await siteApi("videos", { method: "DELETE", id, csrf: true });
      card.remove();
      showStatus(status, gallery.children.length
        ? "Video deleted from the website."
        : "No videos in the shared library yet.");
      await refreshPublicVideos();
    })));
    showStatus(status, videos.length
      ? `${videos.length} video${videos.length === 1 ? "" : "s"} stored on the website.`
      : "No videos in the shared library yet.");
  } catch (error) {
    showStatus(status, `Could not load videos: ${error.message}`, true);
  }
}

async function loadManagedEvents(gallery, status) {
  try {
    const { events } = await siteApi("events");
    gallery.replaceChildren(...events.map((event) => makeEventCard(event, async (id, card) => {
      await siteApi("events", { method: "DELETE", id, csrf: true });
      card.remove();
      showStatus(status, gallery.children.length
        ? "Event deleted."
        : "No events have been added yet.");
      await refreshPublicEvents();
    })));
    showStatus(status, events.length
      ? `${events.length} event${events.length === 1 ? "" : "s"} saved.`
      : "No events have been added yet.");
  } catch (error) {
    showStatus(status, `Could not load events: ${error.message}`, true);
  }
}

async function signOut() {
  await siteApi("logout", { method: "POST", csrf: true });
  sessionStorage.removeItem("dr-events-access");
  window.location.href = "admin-login.html";
}

const searchInput = document.querySelector("[data-video-search]");
if (searchInput) searchInput.addEventListener("input", filterVideoCards);
const categoryFilter = document.querySelector("[data-video-category-filter]");
if (categoryFilter) categoryFilter.addEventListener("change", filterVideoCards);
const eventsPasswordForm = document.querySelector("[data-events-password-form]");
if (eventsPasswordForm) {
  const eventsPasswordGate = document.querySelector("[data-events-password-gate]");
  const protectedSchedule = document.querySelector("[data-private-event-content]");
  const eventsPasswordInput = document.querySelector("#events-password");
  const eventsPasswordStatus = document.querySelector("[data-events-password-status]");
  const hasEventAccess = sessionStorage.getItem("dr-events-access") === "true"
    && localStorage.getItem("dr-admin-auth") === "true";
  eventsPasswordGate.hidden = hasEventAccess;
  protectedSchedule.hidden = !hasEventAccess;

  eventsPasswordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = eventsPasswordForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      await siteApi("login", { method: "POST", body: { password: eventsPasswordInput.value } });
      localStorage.setItem("dr-admin-auth", "true");
      sessionStorage.setItem("dr-events-access", "true");
      eventsPasswordInput.value = "";
      eventsPasswordGate.hidden = true;
      protectedSchedule.hidden = false;
      await refreshPublicEvents();
    } catch (error) {
      showStatus(eventsPasswordStatus, error.message, true);
      eventsPasswordInput.focus();
    } finally {
      submitButton.disabled = false;
    }
  });
}
refreshPublicVideos();
refreshPublicEvents();

const adminGate = document.querySelector("[data-admin-gate]");
if (adminGate) {
  const passwordInput = document.querySelector("#gate-password");
  const gateStatus = document.querySelector("[data-gate-status]");
  adminGate.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = adminGate.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      await siteApi("login", { method: "POST", body: { password: passwordInput.value } });
      const next = new URLSearchParams(window.location.search).get("next");
      window.location.href = ["add-video.html", "events.html"].includes(next) ? next : "add-video.html";
    } catch (error) {
      showStatus(gateStatus, error.message, true);
      passwordInput.focus();
    } finally {
      submitButton.disabled = false;
    }
  });
}

const studio = document.querySelector("[data-video-admin]");
if (studio) {
  const studioError = document.querySelector("[data-studio-error]");
  const videoGallery = document.querySelector("[data-managed-video-gallery]");
  const videoStatus = document.querySelector("[data-managed-video-status]");
  const lockButton = document.querySelector("[data-lock-studio]");
  const uploadInput = document.querySelector("#studio-video-files");
  const uploadCategory = document.querySelector("#studio-video-category");
  const uploadButton = document.querySelector("[data-save-files]");

  if (location.protocol === "file:") {
    const isLoggedIn = localStorage.getItem("dr-admin-auth") === "true";
    studio.hidden = !isLoggedIn;
    if (!isLoggedIn) {
      window.location.replace("admin-login.html?next=add-video.html");
    } else {
      loadManagedVideos(videoGallery, videoStatus);
    }
  }
  const uploadStatus = document.querySelector("[data-file-status]");
  const cameraButton = document.querySelector("[data-camera-on]");
  const startButton = document.querySelector("[data-record-start]");
  const stopButton = document.querySelector("[data-record-stop]");
  const cameraOffButton = document.querySelector("[data-camera-off]");
  const cameraPreview = document.querySelector("[data-camera-preview]");
  const cameraStatus = document.querySelector("[data-camera-status]");
  const recordingTitle = document.querySelector("#recording-name");
  const recordingCategory = document.querySelector("#recording-category");
  let cameraStream = null;
  let recorder = null;
  let recordingChunks = [];

  const updateStudio = async () => {
    try {
      const session = await siteApi("session");
      if (!session.authenticated) {
        window.location.replace("admin-login.html?next=add-video.html");
        return;
      }
      adminCsrfToken = session.csrfToken;
      studio.hidden = false;
      await loadManagedVideos(videoGallery, videoStatus);
    } catch (error) {
      showStatus(studioError, `The hosted video service is not ready: ${error.message}`, true);
    }
  };
  if (location.protocol !== "file:") {
    updateStudio();
  }

  lockButton.addEventListener("click", async () => {
    lockButton.disabled = true;
    try {
      await signOut();
    } catch (error) {
      showStatus(studioError, `Could not sign out: ${error.message}`, true);
      lockButton.disabled = false;
    }
  });

  async function uploadVideo(file, title = "", category = "Other") {
    const formData = new FormData();
    formData.append("video", file, file.name);
    formData.append("title", title);
    formData.append("category", category);
    await siteApi("upload", { method: "POST", body: formData, csrf: true });
  }

  uploadButton.addEventListener("click", async () => {
    const files = Array.from(uploadInput.files || []);
    if (!files.length) {
      showStatus(uploadStatus, "Choose at least one video file first.");
      return;
    }
    uploadButton.disabled = true;
    let uploaded = 0;
    try {
      for (const file of files) {
        showStatus(uploadStatus, `Uploading ${file.name} (${uploaded + 1} of ${files.length})…`);
        await uploadVideo(file, "", uploadCategory.value);
        uploaded += 1;
      }
      uploadInput.value = "";
      showStatus(uploadStatus, `${uploaded} video${uploaded === 1 ? "" : "s"} uploaded to the website.`);
      await loadManagedVideos(videoGallery, videoStatus);
      await refreshPublicVideos();
    } catch (error) {
      showStatus(uploadStatus, `Upload stopped after ${uploaded} file${uploaded === 1 ? "" : "s"}: ${error.message}`, true);
    } finally {
      uploadButton.disabled = false;
    }
  });

  cameraButton.addEventListener("click", async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      showStatus(cameraStatus, "Camera recording is unavailable here. Use HTTPS or localhost and a recent browser.", true);
      return;
    }
    cameraButton.disabled = true;
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      cameraPreview.srcObject = cameraStream;
      cameraPreview.hidden = false;
      startButton.disabled = false;
      cameraOffButton.disabled = false;
      showStatus(cameraStatus, "Camera and microphone are on. Start recording when you’re ready.");
    } catch (error) {
      cameraButton.disabled = false;
      showStatus(cameraStatus, `Could not access camera or microphone: ${error.message}`, true);
    }
  });

  startButton.addEventListener("click", () => {
    if (!cameraStream) {
      showStatus(cameraStatus, "Turn on the camera before starting a recording.", true);
      return;
    }
    try {
      recordingChunks = [];
      recorder = new MediaRecorder(cameraStream);
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size) recordingChunks.push(event.data);
      });
      recorder.addEventListener("error", (event) => {
        showStatus(cameraStatus, `Recording failed: ${event.error?.message || "The browser could not record this video."}`, true);
      });
      recorder.addEventListener("stop", async () => {
        const blob = new Blob(recordingChunks, { type: recorder.mimeType || "video/webm" });
        if (!blob.size) {
          showStatus(cameraStatus, "The recording was empty and could not be uploaded.", true);
          return;
        }
        const extension = recorder.mimeType.includes("mp4") ? "mp4" : "webm";
        const file = new File([blob], `camera-recording-${Date.now()}.${extension}`, { type: blob.type });
        try {
          await uploadVideo(file, recordingTitle.value.trim(), recordingCategory.value);
          showStatus(cameraStatus, "Recording uploaded to the website and is now available to visitors.");
          recordingChunks = [];
          await loadManagedVideos(videoGallery, videoStatus);
          await refreshPublicVideos();
        } catch (error) {
          showStatus(cameraStatus, `Recording finished, but upload failed: ${error.message}`, true);
        } finally {
          startButton.disabled = false;
          stopButton.disabled = true;
        }
      }, { once: true });
      recorder.start();
      startButton.disabled = true;
      stopButton.disabled = false;
      showStatus(cameraStatus, "Recording… select “Stop & save” when you’re done.");
    } catch (error) {
      showStatus(cameraStatus, `Could not start recording: ${error.message}`, true);
    }
  });

  stopButton.addEventListener("click", () => {
    if (recorder?.state === "recording") recorder.stop();
  });

  cameraOffButton.addEventListener("click", () => {
    if (recorder?.state === "recording") {
      showStatus(cameraStatus, "Stop and save the current recording before turning off the camera.", true);
      return;
    }
    cameraStream?.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    cameraPreview.srcObject = null;
    cameraPreview.hidden = true;
    cameraButton.disabled = false;
    startButton.disabled = true;
    cameraOffButton.disabled = true;
    showStatus(cameraStatus, "Camera is off.");
  });

  window.addEventListener("pagehide", () => cameraStream?.getTracks().forEach((track) => track.stop()));
}

const privateEvents = document.querySelector("[data-private-events]");
if (privateEvents) {
  const eventsError = document.querySelector("[data-events-error]");
  const eventForm = document.querySelector("[data-event-form]");
  const eventFormStatus = document.querySelector("[data-event-form-status]");
  const eventsGallery = document.querySelector("[data-managed-events]");
  const eventsStatus = document.querySelector("[data-managed-events-status]");
  const adminLink = document.querySelector("[data-events-admin-link]");

  async function updateEventsPage() {
    try {
      const session = await siteApi("session");
      adminCsrfToken = session.csrfToken || "";
      if (!session.authenticated) {
        if (adminLink) adminLink.hidden = false;
        return;
      }
      privateEvents.hidden = false;
      await loadManagedEvents(eventsGallery, eventsStatus);
    } catch (error) {
      showStatus(eventsError, `The event management service is not ready: ${error.message}`, true);
    }
  }
  if (location.protocol === "file:") {
    const authState = localStorage.getItem("dr-admin-auth") === "true";
    privateEvents.hidden = !authState;
    if (authState) {
      loadManagedEvents(eventsGallery, eventsStatus);
    } else if (adminLink) {
      adminLink.hidden = false;
    }
  } else {
    updateEventsPage();
  }

  eventForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(eventForm);
    const submitButton = eventForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      await siteApi("events", {
        method: "POST",
        csrf: true,
        body: {
          title: String(formData.get("title") || "").trim(),
          date: new Date(String(formData.get("date") || "")).toISOString(),
          location: String(formData.get("location") || "").trim(),
          description: String(formData.get("description") || "").trim(),
        },
      });
      eventForm.reset();
      showStatus(eventFormStatus, "Event published on the website for all visitors.");
      await loadManagedEvents(eventsGallery, eventsStatus);
      await refreshPublicEvents();
    } catch (error) {
      showStatus(eventFormStatus, `Could not save event: ${error.message}`, true);
    } finally {
      submitButton.disabled = false;
    }
  });

}
})();
