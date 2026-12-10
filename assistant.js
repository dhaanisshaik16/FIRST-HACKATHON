/**
 * assistant.js
 * Built-in rule-based Recovery Assistant (predefined keyword & topic guide).
 * Clearly identified as a deterministic helper, NOT an external generative AI chatbot.
 */

(function (global) {
  "use strict";

  const KNOWLEDGE_BASE = {
    "report-lost": {
      keywords: ["lost", "missing", "report lost", "lose", "submit lost"],
      reply:
        "To report a lost item: open the 'Report Lost' tab, enter the item name, category, colour, public description, location, date/time, and private distinctive characteristics. Uploading a clear photo lets Canvas extract its colour distribution. Your contact info and secret marks stay private.",
      navTarget: "report-lost",
      navLabel: "Go to Report Lost",
    },
    "report-found": {
      keywords: ["found", "report found", "picked up", "someone dropped"],
      reply:
        "To report a found item: open 'Report Found', describe general visible details, and enter a private clue (such as a lockscreen detail or hidden sticker) in the Private Verification Clue field. Submitting automatically runs the Matching Agent to check for lost reports.",
      navTarget: "report-found",
      navLabel: "Go to Report Found",
    },
    "check-matches": {
      keywords: ["match", "score", "similarity", "canvas", "colour", "color", "points", "how it works"],
      reply:
        "Open the 'Matches' tab to inspect pairs scored out of 100 points: Category (20), Description Keywords (25), Canvas Image Colour (20), Location (20), and Date/Time (15). Scores 80-100 are Strong potential matches and 60-79 are Possible matches—never proof of ownership on their own.",
      navTarget: "matches",
      navLabel: "Open Matches",
    },
    "claim-item": {
      keywords: ["claim", "mine", "belongs to me", "initiate"],
      reply:
        "To claim a matching item: click 'Initiate Ownership Claim' on any match card in the Matches tab. You will be asked to provide your contact details and private answers describing unique marks and exact loss context.",
      navTarget: "matches",
      navLabel: "Find Match to Claim",
    },
    "verification": {
      keywords: ["verify", "verification", "pending", "rejected", "private", "approve"],
      reply:
        "Verification protects owners and finders: your private answers are hidden from public view and compared by an authorised reviewer (via the Admin Dashboard) against the private finder clue. Items are never released automatically by score alone.",
      navTarget: "claims",
      navLabel: "View Claims Tracker",
    },
    "recovery": {
      keywords: ["recover", "recovery", "handoff", "pickup", "collect", "complete"],
      reply:
        "Once a claim is Verified, the Recovery Coordinator updates it to 'Ready for Handoff'. Coordinate safe pickup at a staffed desk or public campus office with ID, then ask the reviewer to mark 'Recovered' after physical confirmation.",
      navTarget: "claims",
      navLabel: "Track Recovery",
    },
    "privacy-storage": {
      keywords: ["privacy", "storage", "indexeddb", "sync", "device", "cloud", "data"],
      reply:
        "All reports and uploaded images are stored locally inside your browser's IndexedDB. They do not automatically sync across different devices or browsers. You can load or reset the 6 demonstration items anytime from Matches or Admin.",
      navTarget: "home",
      navLabel: "Back to Home",
    },
  };

  function resolveTopic(inputText, explicitTopic) {
    if (explicitTopic && KNOWLEDGE_BASE[explicitTopic]) {
      return KNOWLEDGE_BASE[explicitTopic];
    }

    const q = (inputText || "").toLowerCase().trim();
    if (!q) return null;

    let bestMatch = null;
    let bestHits = 0;

    for (const entry of Object.values(KNOWLEDGE_BASE)) {
      let hits = 0;
      for (const kw of entry.keywords) {
        if (q.includes(kw)) hits += kw.split(" ").length;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestMatch = entry;
      }
    }

    return bestMatch;
  }

  function initAssistant(onNavigate) {
    const toggleBtn = document.getElementById("assistant-toggle-btn");
    const closeBtn = document.getElementById("assistant-close-btn");
    const drawer = document.getElementById("assistant-drawer");
    const messagesEl = document.getElementById("assistant-messages");
    const chipsEl = document.getElementById("assistant-chips");
    const formEl = document.getElementById("assistant-form");
    const inputEl = document.getElementById("assistant-input");

    if (!toggleBtn || !drawer || !messagesEl) return;

    function appendMessage(text, sender, actionTarget, actionLabel) {
      const div = document.createElement("div");
      div.className = `chat-msg ${sender === "user" ? "chat-user" : "chat-bot"}`;
      div.textContent = text;

      if (sender === "bot" && actionTarget && typeof onNavigate === "function") {
        const wrap = document.createElement("div");
        wrap.style.marginTop = "0.45rem";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "link-btn";
        btn.textContent = `${actionLabel || "Open section"} →`;
        btn.addEventListener("click", () => onNavigate(actionTarget));
        wrap.appendChild(btn);
        div.appendChild(wrap);
      }

      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    // Welcome greeting
    appendMessage(
      "Hello! I am the built-in rule-based Recovery Assistant (not an external AI). Pick a topic below or ask how to report, match, verify, or recover an item.",
      "bot"
    );

    function setOpen(isOpen) {
      drawer.classList.toggle("hidden", !isOpen);
      toggleBtn.setAttribute("aria-expanded", String(isOpen));
      if (isOpen && inputEl) {
        inputEl.focus();
      }
    }

    toggleBtn.addEventListener("click", () => {
      const isHidden = drawer.classList.contains("hidden");
      setOpen(isHidden);
    });

    if (closeBtn) {
      closeBtn.addEventListener("click", () => setOpen(false));
    }

    if (chipsEl) {
      chipsEl.addEventListener("click", (e) => {
        const chip = e.target.closest(".chip-btn");
        if (!chip) return;
        const topic = chip.dataset.topic;
        const entry = resolveTopic("", topic);
        appendMessage(chip.textContent, "user");
        if (entry) {
          appendMessage(entry.reply, "bot", entry.navTarget, entry.navLabel);
        }
      });
    }

    if (formEl && inputEl) {
      formEl.addEventListener("submit", (e) => {
        e.preventDefault();
        const text = inputEl.value.trim();
        if (!text) return;

        appendMessage(text, "user");
        inputEl.value = "";

        const match = resolveTopic(text);
        if (match) {
          appendMessage(match.reply, "bot", match.navTarget, match.navLabel);
        } else {
          appendMessage(
            "I answer predefined questions on: reporting lost items, reporting found items, checking match scores, initiating claims, ownership verification, recovery handoff, and browser-local storage. Try clicking one of the topic chips below!",
            "bot"
          );
        }
      });
    }
  }

  global.RecoveryAssistant = { initAssistant };
})(window);
