/**
 * script.js
 * Main UI controller for Lost & Found Detective.
 * Handles navigation, validation, image upload & Canvas preview,
 * match rendering, ownership verification, notifications, and admin controls.
 */

(function () {
  "use strict";

  const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
  const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

  const state = {
    activeSection: "home",
    lostReports: [],
    foundReports: [],
    matches: [],
    claims: [],
    notifications: [],
    agentLogs: [],
    adminAuthorized: false,
    serverAdminMode: { passcodeRequired: false, mode: "demo-reviewer" },
    pendingImages: {
      lost: { dataUrl: "", colorProfile: null },
      found: { dataUrl: "", colorProfile: null },
    },
  };

  /* ---------- Utilities & XSS Escaping ---------- */
  function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return escapeHtml(isoStr);
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function showToast(message, variant = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const toast = document.createElement("div");
    toast.className = `toast toast-${variant}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 4200);
  }

  function placeholderThumbSvg(label) {
    const safe = escapeHtml(label || "No Photo").slice(0, 12);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="82" height="82" viewBox="0 0 82 82"><rect width="82" height="82" rx="8" fill="#e2e8f0"/><text x="41" y="45" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#475569">${safe}</text></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  /* ---------- Navigation ---------- */
  function navigateTo(sectionName) {
    const targetSection = document.getElementById(`section-${sectionName}`);
    if (!targetSection) return;

    state.activeSection = sectionName;
    window.DetectiveDB.savePreferences({ activeSection: sectionName });

    document.querySelectorAll(".app-section").forEach((el) => el.classList.remove("active"));
    targetSection.classList.add("active");

    document.querySelectorAll(".nav-link").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.nav === sectionName);
    });

    // Close mobile nav if open
    const nav = document.getElementById("primary-nav");
    const toggle = document.getElementById("nav-toggle");
    if (nav && toggle) {
      nav.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function bindNavigation() {
    document.body.addEventListener("click", (e) => {
      const navTrigger = e.target.closest("[data-nav]");
      if (!navTrigger) return;
      e.preventDefault();
      navigateTo(navTrigger.dataset.nav);
    });

    const toggle = document.getElementById("nav-toggle");
    const nav = document.getElementById("primary-nav");
    if (toggle && nav) {
      toggle.addEventListener("click", () => {
        const open = nav.classList.toggle("open");
        toggle.setAttribute("aria-expanded", String(open));
      });
    }
  }

  /* ---------- Data Refresh & Rendering Pipeline ---------- */
  async function refreshAllState() {
    const [lostReports, foundReports, claims, notifications, agentLogs] = await Promise.all([
      window.DetectiveDB.getAll(window.DetectiveDB.STORES.LOST),
      window.DetectiveDB.getAll(window.DetectiveDB.STORES.FOUND),
      window.DetectiveDB.getAll(window.DetectiveDB.STORES.CLAIMS),
      window.DetectiveDB.getAll(window.DetectiveDB.STORES.NOTIFICATIONS),
      window.DetectiveDB.getAll(window.DetectiveDB.STORES.AGENT_LOGS),
    ]);

    state.lostReports = lostReports.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    state.foundReports = foundReports.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    state.claims = claims.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    state.notifications = notifications.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    state.agentLogs = agentLogs.sort((a, b) => (b.timestamp || "").localeCompare(a.timestamp || ""));
    state.matches = window.MatchingEngine.findAllMatches(state.lostReports, state.foundReports);

    renderAllViews();
  }

  function renderAllViews() {
    renderHomeStats();
    renderMatches();
    renderLocationIntelligence();
    renderClaims();
    renderAgentsAndNotifications();
    renderAdminDashboard();
  }

  function renderHomeStats() {
    const potentialCount = state.matches.filter((m) => m.totalScore >= 60).length;
    const recoveredCount = state.claims.filter((c) => c.recoveryStatus === "Recovered").length;

    const setEl = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };

    setEl("home-stat-lost", state.lostReports.length);
    setEl("home-stat-found", state.foundReports.length);
    setEl("home-stat-matches", potentialCount);
    setEl("home-stat-recovered", recoveredCount);

    const unreadCount = state.notifications.filter((n) => !n.read).length;
    const badge = document.getElementById("nav-notif-badge");
    if (badge) {
      badge.textContent = String(unreadCount);
      badge.classList.toggle("hidden", unreadCount === 0);
    }
  }

  /* ---------- Image Upload Validation & Canvas Preview ---------- */
  function bindImageUpload(kind, inputId, wrapId, imgId, chipId) {
    const input = document.getElementById(inputId);
    const wrap = document.getElementById(wrapId);
    const img = document.getElementById(imgId);
    const chip = document.getElementById(chipId);
    if (!input || !wrap || !img || !chip) return;

    input.addEventListener("change", () => {
      const file = input.files && input.files[0];
      if (!file) {
        state.pendingImages[kind] = { dataUrl: "", colorProfile: null };
        wrap.classList.add("hidden");
        return;
      }

      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        showToast("Unsupported file type. Please upload JPG, PNG, or WebP.", "error");
        input.value = "";
        wrap.classList.add("hidden");
        return;
      }

      if (file.size > MAX_IMAGE_BYTES) {
        showToast("Image exceeds 2 MB limit. Please choose a smaller photo.", "error");
        input.value = "";
        wrap.classList.add("hidden");
        return;
      }

      const reader = new FileReader();
      reader.onload = async (ev) => {
        const dataUrl = ev.target.result;
        img.src = dataUrl;
        wrap.classList.remove("hidden");
        chip.textContent = "Analyzing Canvas colour distribution...";

        const profile = await window.MatchingEngine.extractImageColorProfile(dataUrl);
        state.pendingImages[kind] = { dataUrl, colorProfile: profile };

        if (profile) {
          chip.innerHTML = `<span class="colour-swatch" style="background:${escapeHtml(profile.hex)}"></span>
            <span>Canvas Dominant Tone: <strong>${escapeHtml(profile.dominantLabel)}</strong> (${escapeHtml(profile.hex)})</span>`;
        } else {
          chip.textContent = "Preview ready (colour distribution unavailable).";
        }
      };
      reader.readAsDataURL(file);
    });
  }

  /* ---------- Forms: Module B (Lost) & Module C (Found) ---------- */
  function parseOptionalCoord(rawVal, min, max, label) {
    const trimmed = String(rawVal || "").trim();
    if (!trimmed) return { valid: true, value: null };
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < min || num > max) {
      return { valid: false, error: `${label} must be between ${min} and ${max}.` };
    }
    return { valid: true, value: num };
  }

  function bindReportForms() {
    const today = new Date().toISOString().slice(0, 10);
    const lostDate = document.getElementById("lost-date");
    const foundDate = document.getElementById("found-date");
    if (lostDate && !lostDate.value) lostDate.value = today;
    if (foundDate && !foundDate.value) foundDate.value = today;

    bindImageUpload("lost", "lost-image", "lost-image-preview-wrap", "lost-image-preview", "lost-colour-chip");
    bindImageUpload("found", "found-image", "found-image-preview-wrap", "found-image-preview", "found-colour-chip");

    const lostForm = document.getElementById("lost-form");
    const foundForm = document.getElementById("found-form");

    if (lostForm) {
      lostForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        await handleReportSubmit("lost", lostForm);
      });
      document.getElementById("lost-reset-btn")?.addEventListener("click", () => {
        state.pendingImages.lost = { dataUrl: "", colorProfile: null };
        document.getElementById("lost-image-preview-wrap")?.classList.add("hidden");
        document.getElementById("lost-form-error")?.classList.add("hidden");
      });
    }

    if (foundForm) {
      foundForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        await handleReportSubmit("found", foundForm);
      });
      document.getElementById("found-reset-btn")?.addEventListener("click", () => {
        state.pendingImages.found = { dataUrl: "", colorProfile: null };
        document.getElementById("found-image-preview-wrap")?.classList.add("hidden");
        document.getElementById("found-form-error")?.classList.add("hidden");
      });
    }
  }

  async function handleReportSubmit(type, form) {
    const prefix = type;
    const errorBox = document.getElementById(`${prefix}-form-error`);
    const resultBox = document.getElementById(`${prefix}-submit-result`);
    if (errorBox) errorBox.classList.add("hidden");

    const name = document.getElementById(`${prefix}-name`).value.trim();
    const category = document.getElementById(`${prefix}-category`).value.trim();
    const colour = document.getElementById(`${prefix}-colour`).value.trim();
    const location = document.getElementById(`${prefix}-location`).value.trim();
    const date = document.getElementById(`${prefix}-date`).value.trim();
    const time = document.getElementById(`${prefix}-time`).value.trim();
    const description = document.getElementById(`${prefix}-description`).value.trim();
    const distinctive = document.getElementById(`${prefix}-distinctive`).value.trim();
    const contact = document.getElementById(`${prefix}-contact`).value.trim();
    const latRaw = document.getElementById(`${prefix}-lat`).value;
    const lngRaw = document.getElementById(`${prefix}-lng`).value;

    const errors = [];
    if (name.length < 2) errors.push("Please enter an item name (at least 2 characters).");
    if (!category) errors.push("Please select a category.");
    if (!colour) errors.push("Please select a primary colour.");
    if (location.length < 2) errors.push("Please enter the location.");
    if (!date) errors.push("Please select the date.");
    if (!time) errors.push("Please enter the approximate time.");
    if (description.length < 8) errors.push("Please provide a public description (at least 8 characters).");
    if (distinctive.length < 5) errors.push("Please enter private distinctive characteristics for ownership verification.");
    if (contact.length < 4) errors.push("Please provide private contact information.");

    const latCheck = parseOptionalCoord(latRaw, -90, 90, "Latitude");
    const lngCheck = parseOptionalCoord(lngRaw, -180, 180, "Longitude");
    if (!latCheck.valid) errors.push(latCheck.error);
    if (!lngCheck.valid) errors.push(lngCheck.error);
    if ((latCheck.value === null) !== (lngCheck.value === null)) {
      errors.push("Provide both Latitude and Longitude together, or leave both blank.");
    }

    if (errors.length > 0) {
      if (errorBox) {
        errorBox.textContent = errors.join(" ");
        errorBox.classList.remove("hidden");
      }
      return;
    }

    const imgState = state.pendingImages[type];
    const report = {
      id: window.DetectiveDB.generateId(type === "lost" ? "LOST" : "FOUND"),
      type,
      isSample: false,
      name,
      category,
      colour,
      description,
      distinctive,
      location,
      lat: latCheck.value,
      lng: lngCheck.value,
      date,
      time,
      contact,
      imageDataUrl: imgState.dataUrl || "",
      colorProfile: imgState.colorProfile || null,
      status: "Open",
      createdAt: new Date().toISOString(),
    };

    const store = type === "lost" ? window.DetectiveDB.STORES.LOST : window.DetectiveDB.STORES.FOUND;
    await window.DetectiveDB.putRecord(store, report);

    // Run central Agent Orchestrator
    const { strongOrPossible } = await window.AgentOrchestrator.handleNewReport(report);

    form.reset();
    const today = new Date().toISOString().slice(0, 10);
    document.getElementById(`${prefix}-date`).value = today;
    state.pendingImages[type] = { dataUrl: "", colorProfile: null };
    document.getElementById(`${prefix}-image-preview-wrap`)?.classList.add("hidden");

    if (resultBox) {
      resultBox.classList.remove("hidden");
      resultBox.innerHTML = `
        <strong>Report Saved!</strong><br />
        Report ID: <code>${escapeHtml(report.id)}</code><br />
        Matching Agent checked existing records and found <strong>${strongOrPossible.length}</strong> potential match(es) (&ge;60 pts).<br />
        <button type="button" class="link-btn" data-nav="matches" style="margin-top:0.4rem;">View Matching Results &rarr;</button>
      `;
    }

    showToast(`${type === "lost" ? "Lost" : "Found"} report ${report.id} saved & matched.`, "success");
    await refreshAllState();
  }

  /* ---------- Module D: Render Matches ---------- */
  function renderMatches() {
    const container = document.getElementById("matches-list");
    if (!container) return;

    const query = (document.getElementById("match-search")?.value || "").trim().toLowerCase();
    const catFilter = document.getElementById("match-category-filter")?.value || "ALL";
    const bandFilter = document.getElementById("match-band-filter")?.value || "POTENTIAL";

    const filtered = state.matches.filter((m) => {
      if (bandFilter === "POTENTIAL" && m.totalScore < 60) return false;
      if (bandFilter === "STRONG" && m.totalScore < 80) return false;
      if (bandFilter === "POSSIBLE" && (m.totalScore < 60 || m.totalScore >= 80)) return false;
      if (bandFilter === "LOW" && m.totalScore >= 60) return false;

      if (catFilter !== "ALL") {
        if (m.lostReport.category !== catFilter && m.foundReport.category !== catFilter) return false;
      }

      if (query) {
        const hay = `${m.lostReport.name} ${m.lostReport.description} ${m.lostReport.location} ${m.foundReport.name} ${m.foundReport.description} ${m.foundReport.location}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    if (state.lostReports.length === 0 || state.foundReports.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No Lost &amp; Found Pairs Yet</h3>
          <p>Submit at least one Lost report and one Found report, or click <strong>Load / Reset Sample Data</strong> above to test matching immediately.</p>
        </div>`;
      return;
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No Matches Under Current Filters</h3>
          <p>Try switching the Score Band filter to <strong>All Pairs (0–100)</strong> to inspect non-matching comparisons as well.</p>
        </div>`;
      return;
    }

    container.innerHTML = filtered
      .map((m) => {
        const { lostReport: lost, foundReport: found, breakdown: b } = m;
        const lostThumb = lost.imageDataUrl || placeholderThumbSvg(lost.category);
        const foundThumb = found.imageDataUrl || placeholderThumbSvg(found.category);
        const existingClaim = state.claims.find(
          (c) => c.lostId === lost.id && c.foundId === found.id
        );

        const pct = (val, max) => `${Math.round((val / max) * 100)}%`;

        const reasonsHtml = m.reasons.length
          ? m.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join("")
          : "<li>No major positive signals detected.</li>";

        const warningsHtml = m.warnings.length
          ? m.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join("")
          : "<li>No major mismatches flagged.</li>";

        return `
          <article class="match-card">
            <div class="match-card-top">
              <div>
                <span class="score-pill ${escapeHtml(m.classification.cssClass)}">
                  ${m.totalScore}/100 &middot; ${escapeHtml(m.classification.label)}
                </span>
              </div>
              <div class="muted-text">
                Pair: <code>${escapeHtml(lost.id)}</code> &harr; <code>${escapeHtml(found.id)}</code>
              </div>
            </div>

            <div class="match-pair-grid">
              <div class="report-mini-card">
                <img class="report-thumb" src="${lostThumb}" alt="${escapeHtml(lost.name)}" />
                <div class="report-mini-meta">
                  <span class="badge badge-lost">LOST</span>
                  ${lost.isSample ? '<span class="badge badge-sample">Sample Demo</span>' : ""}
                  <h4>${escapeHtml(lost.name)}</h4>
                  <p><strong>Category:</strong> ${escapeHtml(lost.category)} &middot; <strong>Colour:</strong> ${escapeHtml(lost.colour)}</p>
                  <p><strong>Location:</strong> ${escapeHtml(lost.location)}</p>
                  <p><strong>Reported:</strong> ${escapeHtml(lost.date)} at ${escapeHtml(lost.time)}</p>
                  <p>${escapeHtml(lost.description)}</p>
                </div>
              </div>

              <div class="report-mini-card">
                <img class="report-thumb" src="${foundThumb}" alt="${escapeHtml(found.name)}" />
                <div class="report-mini-meta">
                  <span class="badge badge-found">FOUND</span>
                  ${found.isSample ? '<span class="badge badge-sample">Sample Demo</span>' : ""}
                  <h4>${escapeHtml(found.name)}</h4>
                  <p><strong>Category:</strong> ${escapeHtml(found.category)} &middot; <strong>Colour:</strong> ${escapeHtml(found.colour)}</p>
                  <p><strong>Location:</strong> ${escapeHtml(found.location)}</p>
                  <p><strong>Reported:</strong> ${escapeHtml(found.date)} at ${escapeHtml(found.time)}</p>
                  <p>${escapeHtml(found.description)}</p>
                </div>
              </div>
            </div>

            <div class="breakdown-grid">
              <div class="breakdown-item">
                <div class="breakdown-head"><span>Category</span><span>${b.category.score}/${b.category.max}</span></div>
                <div class="mini-bar"><div style="width:${pct(b.category.score, b.category.max)}"></div></div>
              </div>
              <div class="breakdown-item">
                <div class="breakdown-head"><span>Keywords</span><span>${b.description.score}/${b.description.max}</span></div>
                <div class="mini-bar"><div style="width:${pct(b.description.score, b.description.max)}"></div></div>
              </div>
              <div class="breakdown-item">
                <div class="breakdown-head"><span>Canvas Colour</span><span>${b.colour.score}/${b.colour.max}</span></div>
                <div class="mini-bar"><div style="width:${pct(b.colour.score, b.colour.max)}"></div></div>
              </div>
              <div class="breakdown-item">
                <div class="breakdown-head"><span>Location</span><span>${b.location.score}/${b.location.max}</span></div>
                <div class="mini-bar"><div style="width:${pct(b.location.score, b.location.max)}"></div></div>
              </div>
              <div class="breakdown-item">
                <div class="breakdown-head"><span>Date &amp; Time</span><span>${b.dateTime.score}/${b.dateTime.max}</span></div>
                <div class="mini-bar"><div style="width:${pct(b.dateTime.score, b.dateTime.max)}"></div></div>
              </div>
            </div>

            <div class="match-explanations">
              <div class="explain-box explain-reasons">
                <h5>Matching Reasons</h5>
                <ul>${reasonsHtml}</ul>
              </div>
              <div class="explain-box explain-warnings">
                <h5>Potential Mismatch Warnings</h5>
                <ul>${warningsHtml}</ul>
              </div>
            </div>

            <div class="match-footer">
              <div>
                <strong>Suggested Action:</strong> ${escapeHtml(m.suggestedAction)}
                <div class="disclaimer-note">Similarity score only — never proof of ownership. Private contact &amp; clues remain hidden.</div>
              </div>
              <div>
                ${
                  existingClaim
                    ? `<span class="badge badge-${escapeHtml(existingClaim.status.toLowerCase())}">Claim ${escapeHtml(existingClaim.id)}: ${escapeHtml(existingClaim.status)}</span>`
                    : `<button type="button" class="btn btn-primary btn-sm initiate-claim-btn" data-lost-id="${escapeHtml(lost.id)}" data-found-id="${escapeHtml(found.id)}" data-score="${m.totalScore}">Initiate Ownership Claim</button>`
                }
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  /* ---------- Module G: Location Intelligence ---------- */
  function renderLocationIntelligence() {
    const container = document.getElementById("location-intel-list");
    if (!container) return;

    const topPairs = state.matches.slice(0, 6);
    if (topPairs.length === 0) {
      container.innerHTML = `<p class="muted-text">No pairs to compare yet.</p>`;
      return;
    }

    container.innerHTML = topPairs
      .map((m) => {
        const locInfo = m.breakdown.location;
        const isGps = locInfo.mode === "gps-and-name";
        return `
          <div class="loc-card">
            <div class="loc-row">
              <strong>${escapeHtml(m.lostReport.name)}</strong>
              <span class="${isGps ? "loc-badge-gps" : "loc-badge-name"}">
                ${isGps ? `GPS: ${escapeHtml(locInfo.distanceLabel)}` : "Name Comparison Only"}
              </span>
            </div>
            <div class="loc-row"><span>Lost at:</span><span>${escapeHtml(m.lostReport.location)}</span></div>
            <div class="loc-row"><span>Found at:</span><span>${escapeHtml(m.foundReport.location)}</span></div>
            <div class="loc-row"><span>Location Score:</span><strong>${locInfo.score}/${locInfo.max} pts</strong></div>
            <div class="muted-text" style="font-size:0.78rem; margin-top:0.35rem;">
              ${
                isGps
                  ? `Coordinates: (${m.lostReport.lat}, ${m.lostReport.lng}) vs (${m.foundReport.lat}, ${m.foundReport.lng})`
                  : "Coordinates not provided on one or both reports — GPS not invented."
              }
            </div>
          </div>
        `;
      })
      .join("");
  }

  /* ---------- Module F: Ownership Claim Modal & Tracker ---------- */
  function bindClaimModal() {
    const modal = document.getElementById("claim-modal");
    const closeBtn = document.getElementById("claim-modal-close");
    const cancelBtn = document.getElementById("claim-modal-cancel");
    const form = document.getElementById("claim-form");

    document.body.addEventListener("click", (e) => {
      const btn = e.target.closest(".initiate-claim-btn");
      if (!btn) return;

      const lostId = btn.dataset.lostId;
      const foundId = btn.dataset.foundId;
      const score = Number(btn.dataset.score || 0);
      const lost = state.lostReports.find((r) => r.id === lostId);
      const found = state.foundReports.find((r) => r.id === foundId);
      if (!lost || !found || !modal) return;

      document.getElementById("claim-lost-id").value = lostId;
      document.getElementById("claim-found-id").value = foundId;
      document.getElementById("claim-score").value = String(score);
      document.getElementById("claim-form-error").classList.add("hidden");
      document.getElementById("claim-modal-summary").innerHTML = `
        <strong>Match Pair:</strong> ${escapeHtml(lost.name)} (${escapeHtml(lost.id)}) &harr; ${escapeHtml(found.name)} (${escapeHtml(found.id)})<br />
        <strong>Similarity Score:</strong> ${score}/100 &middot; <em>Human verification required before release.</em>
      `;
      modal.classList.remove("hidden");
    });

    const closeModal = () => modal?.classList.add("hidden");
    closeBtn?.addEventListener("click", closeModal);
    cancelBtn?.addEventListener("click", closeModal);

    form?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("claim-form-error");
      errEl.classList.add("hidden");

      const lostId = document.getElementById("claim-lost-id").value;
      const foundId = document.getElementById("claim-found-id").value;
      const similarityScore = Number(document.getElementById("claim-score").value || 0);
      const claimantName = document.getElementById("claim-name").value.trim();
      const claimantContact = document.getElementById("claim-contact").value.trim();
      const answerMarks = document.getElementById("claim-answer-marks").value.trim();
      const answerContext = document.getElementById("claim-answer-context").value.trim();

      if (claimantName.length < 2 || claimantContact.length < 4 || answerMarks.length < 5 || answerContext.length < 5) {
        errEl.textContent = "Please complete all verification fields with meaningful details.";
        errEl.classList.remove("hidden");
        return;
      }

      const lostReport = state.lostReports.find((r) => r.id === lostId);
      const foundReport = state.foundReports.find((r) => r.id === foundId);
      if (!lostReport || !foundReport) return;

      const claim = await window.AgentOrchestrator.handleClaimSubmission({
        lostReport,
        foundReport,
        similarityScore,
        claimantName,
        claimantContact,
        answerMarks,
        answerContext,
      });

      form.reset();
      closeModal();
      showToast(`Claim ${claim.id} submitted for human verification.`, "success");
      await refreshAllState();
      navigateTo("claims");
    });
  }

  function renderClaims() {
    const container = document.getElementById("claims-list");
    if (!container) return;

    if (state.claims.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No Ownership Claims Submitted Yet</h3>
          <p>Review potential matches in the Matches tab and click <strong>Initiate Ownership Claim</strong> to start verification.</p>
        </div>`;
      return;
    }

    container.innerHTML = state.claims
      .map((c) => {
        const badgeCls =
          c.recoveryStatus === "Recovered"
            ? "badge-recovered"
            : `badge-${c.status.toLowerCase()}`;
        const guidance = window.RecoveryCoordinator.getNextStepGuidance(c);

        return `
          <article class="claim-card">
            <div class="card-header-row">
              <div>
                <strong>${escapeHtml(c.itemName)}</strong>
                <span class="muted-text"> &middot; Claim <code>${escapeHtml(c.id)}</code></span>
              </div>
              <span class="badge ${badgeCls}">${escapeHtml(c.status)} &middot; ${escapeHtml(c.recoveryStatus)}</span>
            </div>
            <p class="muted-text" style="margin:0.3rem 0;">
              Linked Reports: <code>${escapeHtml(c.lostId)}</code> &harr; <code>${escapeHtml(c.foundId)}</code> &middot; Similarity: <strong>${c.similarityScore}/100</strong>
            </p>
            <p class="muted-text" style="margin:0.3rem 0;">
              <strong>Verification Answers:</strong> <em>[Kept Private — visible only to authorized reviewers]</em>
            </p>
            <p style="margin:0.5rem 0 0;">
              <strong>Recovery Coordinator Guidance:</strong> ${escapeHtml(guidance)}
            </p>
            ${c.reviewerNote ? `<p class="muted-text" style="margin:0.35rem 0 0;"><strong>Reviewer Note:</strong> ${escapeHtml(c.reviewerNote)}</p>` : ""}
          </article>
        `;
      })
      .join("");
  }

  /* ---------- Module E: Agents & Notifications ---------- */
  function renderAgentsAndNotifications() {
    const overview = document.getElementById("agents-overview-grid");
    if (overview) {
      const agents = window.AgentOrchestrator.getAgentStates();
      overview.innerHTML = agents
        .map(
          (ag) => `
          <article class="agent-card">
            <span class="badge badge-info">${escapeHtml(ag.status)}</span>
            <h3>${escapeHtml(ag.name)}</h3>
            <p style="margin-bottom:0.45rem;">${escapeHtml(ag.role)}</p>
            <p><strong>Task:</strong> ${escapeHtml(ag.currentTask)}</p>
            <p class="muted-text" style="font-size:0.78rem; margin-top:0.35rem;">Updated: ${formatDateTime(ag.timestamp)}</p>
          </article>
        `
        )
        .join("");
    }

    const logFeed = document.getElementById("agent-activity-list");
    if (logFeed) {
      if (state.agentLogs.length === 0) {
        logFeed.innerHTML = `<p class="muted-text">No orchestrator activity yet. Submit a report or load sample data.</p>`;
      } else {
        logFeed.innerHTML = state.agentLogs
          .slice(0, 30)
          .map(
            (log) => `
            <div class="activity-item">
              <div class="activity-meta">
                <strong>${escapeHtml(log.agentName)} &middot; ${escapeHtml(log.status)}</strong>
                <span>${formatDateTime(log.timestamp)}</span>
              </div>
              <div><strong>${escapeHtml(log.currentTask)}:</strong> ${escapeHtml(log.actionPerformed)}</div>
            </div>
          `
          )
          .join("");
      }
    }

    const notifFeed = document.getElementById("notifications-list");
    if (notifFeed) {
      if (state.notifications.length === 0) {
        notifFeed.innerHTML = `<p class="muted-text">No notifications yet.</p>`;
      } else {
        notifFeed.innerHTML = state.notifications
          .map(
            (n) => `
            <div class="notif-item ${n.read ? "" : "unread"}">
              <div class="activity-meta">
                <strong>${escapeHtml(n.title)}</strong>
                <span>${formatDateTime(n.createdAt)}</span>
              </div>
              <div>${escapeHtml(n.message)}</div>
              ${
                n.read
                  ? ""
                  : `<button type="button" class="link-btn mark-notif-read" data-id="${escapeHtml(n.id)}" style="margin-top:0.3rem; font-size:0.78rem;">Mark read</button>`
              }
            </div>
          `
          )
          .join("");
      }
    }
  }

  /* ---------- Module I: Admin Dashboard ---------- */
  async function checkServerAdminMode() {
    try {
      const res = await fetch("/api/admin/status");
      if (res.ok) {
        const data = await res.json();
        state.serverAdminMode = {
          passcodeRequired: Boolean(data.passcode_required),
          mode: data.mode || "demo-reviewer",
        };
      }
    } catch (_err) {
      // Running without Flask API (e.g., static preview) — keep demo-reviewer mode
      state.serverAdminMode = { passcodeRequired: false, mode: "demo-reviewer" };
    }
  }

  function renderAdminDashboard() {
    const gateBanner = document.getElementById("admin-gate-banner");
    const authControls = document.getElementById("admin-auth-controls");
    const content = document.getElementById("admin-dashboard-content");
    if (!gateBanner || !content || !authControls) return;

    if (!state.adminAuthorized) {
      content.classList.add("hidden");
      authControls.innerHTML = "";
      gateBanner.classList.remove("hidden");

      if (state.serverAdminMode.passcodeRequired) {
        gateBanner.innerHTML = `
          <div>
            <strong>Server Administrator Passcode Required</strong>
            <p class="muted-text" style="margin:0.25rem 0 0;">This server is configured with <code>ADMIN_PASSCODE</code>. Enter the passcode to unlock private claim review.</p>
          </div>
          <form id="admin-passcode-form" style="display:flex; gap:0.5rem; align-items:center;">
            <input type="password" id="admin-passcode-input" placeholder="Enter admin passcode" required />
            <button type="submit" class="btn btn-primary btn-sm">Unlock Admin</button>
          </form>
        `;
      } else {
        gateBanner.innerHTML = `
          <div>
            <strong>Administrator Review Access (Demo Reviewer Mode)</strong>
            <p class="muted-text" style="margin:0.25rem 0 0;">
              Private verification answers and report controls are hidden from public users. In production, configure the server <code>ADMIN_PASSCODE</code> environment variable or SSO/IAM; no hardcoded passwords exist in this app.
            </p>
          </div>
          <button type="button" class="btn btn-primary" id="enter-demo-admin-btn">Enter Demo Reviewer Mode</button>
        `;
      }
      return;
    }

    gateBanner.classList.add("hidden");
    content.classList.remove("hidden");
    authControls.innerHTML = `
      <span class="badge badge-verified">${state.serverAdminMode.passcodeRequired ? "Authorized Admin" : "Demo Reviewer Active"}</span>
      <button type="button" class="btn btn-sm btn-outline" id="exit-admin-btn">Lock Admin View</button>
    `;

    // KPI counts
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };
    setVal("adm-lost", state.lostReports.length);
    setVal("adm-found", state.foundReports.length);
    setVal("adm-matches", state.matches.filter((m) => m.totalScore >= 60).length);
    setVal("adm-pending", state.claims.filter((c) => c.status === "Pending").length);
    setVal("adm-verified", state.claims.filter((c) => c.status === "Verified").length);
    setVal("adm-recovered", state.claims.filter((c) => c.recoveryStatus === "Recovered").length);

    // Claims queue with private clues side-by-side
    const queueEl = document.getElementById("admin-claims-queue");
    if (queueEl) {
      if (state.claims.length === 0) {
        queueEl.innerHTML = `<p class="muted-text">No claims in queue.</p>`;
      } else {
        queueEl.innerHTML = state.claims
          .map((c) => {
            const lost = state.lostReports.find((r) => r.id === c.lostId);
            const found = state.foundReports.find((r) => r.id === c.foundId);
            return `
              <div class="admin-claim-box">
                <div class="card-header-row" style="margin-bottom:0.5rem;">
                  <div>
                    <strong>${escapeHtml(c.id)}</strong> &middot; ${escapeHtml(c.itemName)} (Similarity ${c.similarityScore}/100)
                  </div>
                  <span class="badge badge-${escapeHtml(c.status.toLowerCase())}">${escapeHtml(c.status)} &middot; ${escapeHtml(c.recoveryStatus)}</span>
                </div>
                <div class="muted-text" style="font-size:0.84rem;">
                  Claimant: <strong>${escapeHtml(c.claimantName)}</strong> &middot; Contact: <code>${escapeHtml(c.claimantContact)}</code>
                </div>
                <div class="comparison-secrets">
                  <div class="secret-box">
                    <strong>Claimant Private Answers:</strong><br />
                    Marks: ${escapeHtml(c.answerMarks)}<br />
                    Context: ${escapeHtml(c.answerContext)}
                  </div>
                  <div class="secret-box">
                    <strong>Finder Private Clue (${escapeHtml(c.foundId)}):</strong><br />
                    ${escapeHtml(found?.distinctive || "N/A")}<br />
                    <span class="muted-text">Finder contact: ${escapeHtml(found?.contact || "N/A")}</span>
                  </div>
                  <div class="secret-box">
                    <strong>Lost Private Clue (${escapeHtml(c.lostId)}):</strong><br />
                    ${escapeHtml(lost?.distinctive || "N/A")}<br />
                    <span class="muted-text">Owner contact: ${escapeHtml(lost?.contact || "N/A")}</span>
                  </div>
                </div>
                <div class="muted-text" style="font-size:0.82rem; margin-bottom:0.6rem;">${escapeHtml(c.advisoryHint)}</div>
                <div class="header-toolbar">
                  ${
                    c.status === "Pending"
                      ? `<button type="button" class="btn btn-sm btn-success admin-verify-btn" data-id="${escapeHtml(c.id)}">Confirm &amp; Verify Claim</button>
                         <button type="button" class="btn btn-sm btn-danger-outline admin-reject-btn" data-id="${escapeHtml(c.id)}">Reject Claim</button>`
                      : ""
                  }
                  ${
                    c.status === "Verified" && c.recoveryStatus === "Ready for Handoff"
                      ? `<button type="button" class="btn btn-sm btn-primary admin-handoff-btn" data-id="${escapeHtml(c.id)}">Schedule Handoff</button>`
                      : ""
                  }
                  ${
                    c.status === "Verified" && c.recoveryStatus !== "Recovered"
                      ? `<button type="button" class="btn btn-sm btn-success admin-recover-btn" data-id="${escapeHtml(c.id)}">Human Confirm Recovery Completed</button>`
                      : ""
                  }
                </div>
              </div>
            `;
          })
          .join("");
      }
    }

    // Reports table
    const tbody = document.getElementById("admin-reports-tbody");
    if (tbody) {
      const combined = [...state.lostReports, ...state.foundReports].sort((a, b) =>
        (b.createdAt || "").localeCompare(a.createdAt || "")
      );
      if (combined.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="muted-text">No reports stored locally.</td></tr>`;
      } else {
        tbody.innerHTML = combined
          .map(
            (r) => `
            <tr>
              <td><code>${escapeHtml(r.id)}</code></td>
              <td><span class="badge ${r.type === "lost" ? "badge-lost" : "badge-found"}">${escapeHtml(r.type.toUpperCase())}</span></td>
              <td>${escapeHtml(r.name)} ${r.isSample ? '<span class="badge badge-sample">Demo</span>' : ""}</td>
              <td>${escapeHtml(r.category)}</td>
              <td>${escapeHtml(r.location)}</td>
              <td>${escapeHtml(r.date)}</td>
              <td>
                <select class="admin-status-select" data-id="${escapeHtml(r.id)}" data-type="${escapeHtml(r.type)}" aria-label="Status for ${escapeHtml(r.id)}">
                  ${["Open", "Matched", "Claimed", "Recovered", "Closed"]
                    .map((st) => `<option value="${st}" ${r.status === st ? "selected" : ""}>${st}</option>`)
                    .join("")}
                </select>
              </td>
              <td>
                <button type="button" class="btn btn-sm btn-danger-outline admin-delete-report" data-id="${escapeHtml(r.id)}" data-type="${escapeHtml(r.type)}">Delete</button>
              </td>
            </tr>
          `
          )
          .join("");
      }
    }

    // Recent activity in Admin
    const recentEl = document.getElementById("admin-recent-activity");
    if (recentEl) {
      recentEl.innerHTML = state.agentLogs.length
        ? state.agentLogs
            .slice(0, 12)
            .map(
              (l) => `
              <div class="activity-item">
                <div class="activity-meta"><strong>${escapeHtml(l.agentName)}</strong><span>${formatDateTime(l.timestamp)}</span></div>
                <div>${escapeHtml(l.actionPerformed)}</div>
              </div>`
            )
            .join("")
        : `<p class="muted-text">No recent activity logged.</p>`;
    }
  }

  /* ---------- Interactive Event Listeners ---------- */
  function bindInteractiveControls() {
    // Load / Reset Sample Data
    const handleLoadSample = async () => {
      const res = await window.DetectiveDB.loadSampleData({ resetExisting: true });
      await window.AgentOrchestrator.runManualScan();
      await refreshAllState();
      showToast(`Loaded ${res.lostCount} lost & ${res.foundCount} found sample reports.`, "success");
    };

    document.getElementById("hero-load-sample-btn")?.addEventListener("click", async () => {
      await handleLoadSample();
      navigateTo("matches");
    });
    document.getElementById("load-sample-btn")?.addEventListener("click", handleLoadSample);
    document.getElementById("admin-sample-btn")?.addEventListener("click", handleLoadSample);

    document.getElementById("run-matching-btn")?.addEventListener("click", async () => {
      const res = await window.AgentOrchestrator.runManualScan();
      await refreshAllState();
      showToast(`Matching scan complete: ${res.potentialMatches.length} potential match(es) found.`, "info");
    });

    // Match filters
    document.getElementById("match-search")?.addEventListener("input", renderMatches);
    document.getElementById("match-category-filter")?.addEventListener("change", renderMatches);
    document.getElementById("match-band-filter")?.addEventListener("change", renderMatches);

    // Notifications read
    document.getElementById("mark-all-read-btn")?.addEventListener("click", async () => {
      for (const n of state.notifications) {
        if (!n.read) {
          n.read = true;
          await window.DetectiveDB.putRecord(window.DetectiveDB.STORES.NOTIFICATIONS, n);
        }
      }
      await refreshAllState();
      showToast("All notifications marked as read.", "info");
    });

    document.body.addEventListener("click", async (e) => {
      // Single notification read
      const markBtn = e.target.closest(".mark-notif-read");
      if (markBtn) {
        const notif = state.notifications.find((n) => n.id === markBtn.dataset.id);
        if (notif) {
          notif.read = true;
          await window.DetectiveDB.putRecord(window.DetectiveDB.STORES.NOTIFICATIONS, notif);
          await refreshAllState();
        }
        return;
      }

      // Admin Demo Entry / Exit
      if (e.target.id === "enter-demo-admin-btn") {
        state.adminAuthorized = true;
        window.DetectiveDB.savePreferences({ demoAdminAuthorized: true });
        renderAdminDashboard();
        showToast("Demo Reviewer Mode unlocked.", "info");
        return;
      }

      if (e.target.id === "exit-admin-btn") {
        state.adminAuthorized = false;
        window.DetectiveDB.savePreferences({ demoAdminAuthorized: false });
        renderAdminDashboard();
        return;
      }

      // Admin claim workflow buttons
      const verifyBtn = e.target.closest(".admin-verify-btn");
      if (verifyBtn) {
        await window.AgentOrchestrator.handleVerificationDecision(
          verifyBtn.dataset.id,
          "Verified",
          "Private clues confirmed by human reviewer.",
          true
        );
        await refreshAllState();
        showToast("Claim Verified! Recovery Coordinator prepared handoff.", "success");
        return;
      }

      const rejectBtn = e.target.closest(".admin-reject-btn");
      if (rejectBtn) {
        await window.AgentOrchestrator.handleVerificationDecision(
          rejectBtn.dataset.id,
          "Rejected",
          "Private verification answers did not match finder clues.",
          false
        );
        await refreshAllState();
        showToast("Claim rejected.", "warning");
        return;
      }

      const handoffBtn = e.target.closest(".admin-handoff-btn");
      if (handoffBtn) {
        await window.AgentOrchestrator.handleRecoveryStep(
          handoffBtn.dataset.id,
          "Handoff Scheduled",
          true
        );
        await refreshAllState();
        showToast("Handoff scheduled.", "info");
        return;
      }

      const recoverBtn = e.target.closest(".admin-recover-btn");
      if (recoverBtn) {
        await window.AgentOrchestrator.handleRecoveryStep(
          recoverBtn.dataset.id,
          "Recovered",
          true
        );
        await refreshAllState();
        showToast("Item marked Recovered after human confirmation!", "success");
        return;
      }

      // Delete report
      const delBtn = e.target.closest(".admin-delete-report");
      if (delBtn) {
        const store =
          delBtn.dataset.type === "lost"
            ? window.DetectiveDB.STORES.LOST
            : window.DetectiveDB.STORES.FOUND;
        await window.DetectiveDB.deleteRecord(store, delBtn.dataset.id);
        await refreshAllState();
        showToast(`Deleted report ${delBtn.dataset.id}.`, "warning");
        return;
      }
    });

    // Admin passcode form
    document.body.addEventListener("submit", async (e) => {
      if (e.target.id !== "admin-passcode-form") return;
      e.preventDefault();
      const input = document.getElementById("admin-passcode-input");
      const passcode = input ? input.value : "";
      try {
        const res = await fetch("/api/admin/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ passcode }),
        });
        if (res.ok) {
          state.adminAuthorized = true;
          renderAdminDashboard();
          showToast("Administrator authenticated.", "success");
        } else {
          showToast("Invalid administrator passcode.", "error");
        }
      } catch (_err) {
        showToast("Unable to verify passcode against server.", "error");
      }
    });

    // Report status change
    document.body.addEventListener("change", async (e) => {
      const sel = e.target.closest(".admin-status-select");
      if (!sel) return;
      const store =
        sel.dataset.type === "lost"
          ? window.DetectiveDB.STORES.LOST
          : window.DetectiveDB.STORES.FOUND;
      const rec = await window.DetectiveDB.getById(store, sel.dataset.id);
      if (rec) {
        rec.status = sel.value;
        await window.DetectiveDB.putRecord(store, rec);
        await refreshAllState();
        showToast(`Updated ${rec.id} status to ${rec.status}.`, "info");
      }
    });

    // Clear all local data
    document.getElementById("admin-clear-btn")?.addEventListener("click", async () => {
      await window.DetectiveDB.clearAllData();
      window.DetectiveDB.savePreferences({ sampleLoaded: false });
      await refreshAllState();
      showToast("All browser-local IndexedDB records cleared.", "warning");
    });
  }

  /* ---------- Bootstrap ---------- */
  async function init() {
    bindNavigation();
    bindReportForms();
    bindClaimModal();
    bindInteractiveControls();
    window.RecoveryAssistant.initAssistant(navigateTo);

    await checkServerAdminMode();
    await window.DetectiveDB.openDatabase();

    // Preload sample data once on first visit so beginners can test immediately
    const prefs = window.DetectiveDB.getPreferences();
    if (!prefs.sampleLoaded) {
      const existingLost = await window.DetectiveDB.getAll(window.DetectiveDB.STORES.LOST);
      const existingFound = await window.DetectiveDB.getAll(window.DetectiveDB.STORES.FOUND);
      if (existingLost.length === 0 && existingFound.length === 0) {
        await window.DetectiveDB.loadSampleData({ resetExisting: false });
        await window.AgentOrchestrator.runManualScan();
      }
    }

    if (prefs.demoAdminAuthorized && !state.serverAdminMode.passcodeRequired) {
      state.adminAuthorized = true;
    }

    await refreshAllState();

    if (prefs.activeSection && document.getElementById(`section-${prefs.activeSection}`)) {
      navigateTo(prefs.activeSection);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
