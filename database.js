/**
 * database.js
 * Browser-local IndexedDB storage layer + lightweight localStorage UI preferences.
 * Note: IndexedDB records are stored locally in the current browser only and are
 * not synchronized across devices.
 */

(function (global) {
  "use strict";

  const DB_NAME = "LostFoundDetectiveDB";
  const DB_VERSION = 1;
  const PREFS_KEY = "lfd_ui_preferences_v1";

  const STORES = {
    LOST: "lostReports",
    FOUND: "foundReports",
    CLAIMS: "claims",
    NOTIFICATIONS: "notifications",
    AGENT_LOGS: "agentLogs",
  };

  let dbPromise = null;

  function openDatabase() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
      if (!global.indexedDB) {
        reject(new Error("IndexedDB is not supported in this browser."));
        return;
      }

      const request = global.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        Object.values(STORES).forEach((storeName) => {
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName, { keyPath: "id" });
          }
        });
      };

      request.onsuccess = (event) => resolve(event.target.result);
      request.onerror = (event) => reject(event.target.error || new Error("Failed to open IndexedDB."));
    });

    return dbPromise;
  }

  async function withStore(storeName, mode, callback) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const request = callback(store);

      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed."));
    });
  }

  async function getAll(storeName) {
    return withStore(storeName, "readonly", (store) => store.getAll());
  }

  async function getById(storeName, id) {
    return withStore(storeName, "readonly", (store) => store.get(id));
  }

  async function putRecord(storeName, record) {
    return withStore(storeName, "readwrite", (store) => store.put(record));
  }

  async function deleteRecord(storeName, id) {
    return withStore(storeName, "readwrite", (store) => store.delete(id));
  }

  async function clearStore(storeName) {
    return withStore(storeName, "readwrite", (store) => store.clear());
  }

  async function clearAllData() {
    for (const storeName of Object.values(STORES)) {
      await clearStore(storeName);
    }
  }

  function generateId(prefix) {
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    const stamp = Date.now().toString().slice(-4);
    return `${prefix}-${stamp}${rand}`;
  }

  /* ---------- localStorage Preferences (never stores images or reports) ---------- */
  function getPreferences() {
    try {
      const raw = global.localStorage.getItem(PREFS_KEY);
      if (!raw) {
        return { activeSection: "home", demoAdminAuthorized: false, sampleLoaded: false };
      }
      return JSON.parse(raw);
    } catch (_err) {
      return { activeSection: "home", demoAdminAuthorized: false, sampleLoaded: false };
    }
  }

  function savePreferences(partial) {
    try {
      const current = getPreferences();
      const next = Object.assign({}, current, partial);
      global.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    } catch (_err) {
      return partial;
    }
  }

  /* ---------- Canvas Sample Illustration Generator ---------- */
  function buildSampleItemImage(kind, primaryHex, accentHex, label) {
    if (typeof document === "undefined") return "";
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 160;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";

    // Subtle studio backdrop
    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(0, 0, 160, 160);

    // Draw simple recognizable silhouette with true dominant colour pixels
    ctx.fillStyle = primaryHex;
    if (kind === "phone") {
      ctx.fillRect(46, 20, 68, 120);
      ctx.fillStyle = accentHex;
      ctx.fillRect(52, 30, 56, 94);
      ctx.fillStyle = primaryHex;
      ctx.fillRect(72, 24, 16, 3);
    } else if (kind === "bottle") {
      ctx.fillRect(66, 18, 28, 16);
      ctx.fillStyle = primaryHex;
      ctx.fillRect(54, 34, 52, 108);
      ctx.fillStyle = accentHex;
      ctx.fillRect(54, 68, 52, 26);
    } else {
      // ID card
      ctx.fillStyle = primaryHex;
      ctx.fillRect(20, 42, 120, 76);
      ctx.fillStyle = accentHex;
      ctx.fillRect(28, 54, 28, 36);
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(64, 58, 62, 8);
      ctx.fillRect(64, 74, 48, 7);
    }

    ctx.fillStyle = "#334155";
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(label, 80, 152);

    return canvas.toDataURL("image/png");
  }

  function createSampleDataset() {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const yesterdayDate = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);

    const phoneImgLost = buildSampleItemImage("phone", "#111827", "#1f2937", "SAMPLE PHONE");
    const phoneImgFound = buildSampleItemImage("phone", "#0f172a", "#334155", "SAMPLE PHONE");
    const bottleImgLost = buildSampleItemImage("bottle", "#2563eb", "#93c5fd", "SAMPLE BOTTLE");
    const bottleImgFound = buildSampleItemImage("bottle", "#1d4ed8", "#bfdbfe", "SAMPLE BOTTLE");
    const idImgLost = buildSampleItemImage("id", "#ffffff", "#2563eb", "SAMPLE ID CARD");
    const idImgFound = buildSampleItemImage("id", "#f8fafc", "#1e40af", "SAMPLE ID CARD");

    const lostSamples = [
      {
        id: "LOST-DEMO-001",
        type: "lost",
        isSample: true,
        name: "Black Smartphone",
        category: "Electronics",
        colour: "Black",
        description: "Matte black Android smartphone in a slim dark protective case.",
        distinctive: "Small scratch near bottom USB-C port and astronomy sticker inside case.",
        location: "College Library",
        lat: 12.9716,
        lng: 77.5946,
        date: yesterdayDate,
        time: "14:30",
        contact: "demo-owner-1@example.edu (Sample)",
        imageDataUrl: phoneImgLost,
        status: "Open",
        createdAt: new Date(now.getTime() - 72000000).toISOString(),
      },
      {
        id: "LOST-DEMO-002",
        type: "lost",
        isSample: true,
        name: "Blue Water Bottle",
        category: "Drinkware",
        colour: "Blue",
        description: "Insulated cobalt blue stainless steel water bottle, 750ml, black screw cap.",
        distinctive: "Small dent on the base and white mountain decal.",
        location: "Classroom B-204",
        lat: null,
        lng: null,
        date: yesterdayDate,
        time: "11:15",
        contact: "demo-owner-2@example.edu (Sample)",
        imageDataUrl: bottleImgLost,
        status: "Open",
        createdAt: new Date(now.getTime() - 68000000).toISOString(),
      },
      {
        id: "LOST-DEMO-003",
        type: "lost",
        isSample: true,
        name: "Student ID Card",
        category: "ID & Cards",
        colour: "White",
        description: "University student ID card inside a clear plastic lanyard sleeve.",
        distinctive: "Blue woven lanyard with a brass key ring attached.",
        location: "Campus Cafeteria",
        lat: 12.9722,
        lng: 77.5955,
        date: today,
        time: "09:10",
        contact: "demo-owner-3@example.edu (Sample)",
        imageDataUrl: idImgLost,
        status: "Open",
        createdAt: new Date(now.getTime() - 18000000).toISOString(),
      },
    ];

    const foundSamples = [
      {
        id: "FOUND-DEMO-001",
        type: "found",
        isSample: true,
        name: "Black Smartphone",
        category: "Electronics",
        colour: "Black",
        description: "Found a black smartphone with a dark silicone case on a study bench.",
        distinctive: "Astronomy sticker tucked inside the back case and minor scratch near charging port.",
        location: "Near College Library",
        lat: 12.9718,
        lng: 77.5948,
        date: yesterdayDate,
        time: "16:00",
        contact: "Library Help Desk (Sample)",
        imageDataUrl: phoneImgFound,
        status: "Open",
        createdAt: new Date(now.getTime() - 60000000).toISOString(),
      },
      {
        id: "FOUND-DEMO-002",
        type: "found",
        isSample: true,
        name: "Blue Water Bottle",
        category: "Drinkware",
        colour: "Blue",
        description: "Stainless steel blue water bottle left under a desk in the classroom.",
        distinctive: "White mountain sticker on the side and small bottom dent.",
        location: "Classroom B-204",
        lat: null,
        lng: null,
        date: yesterdayDate,
        time: "12:05",
        contact: "Academic Block Desk (Sample)",
        imageDataUrl: bottleImgFound,
        status: "Open",
        createdAt: new Date(now.getTime() - 55000000).toISOString(),
      },
      {
        id: "FOUND-DEMO-003",
        type: "found",
        isSample: true,
        name: "Student ID Card",
        category: "ID & Cards",
        colour: "White",
        description: "College student ID card in a transparent holder found beside dining counter.",
        distinctive: "Attached to a blue woven lanyard with small brass ring.",
        location: "Near Campus Cafeteria",
        lat: 12.9724,
        lng: 77.5957,
        date: today,
        time: "09:45",
        contact: "Student Affairs Office (Sample)",
        imageDataUrl: idImgFound,
        status: "Open",
        createdAt: new Date(now.getTime() - 14000000).toISOString(),
      },
    ];

    return { lostSamples, foundSamples };
  }

  async function loadSampleData({ resetExisting = false } = {}) {
    if (resetExisting) {
      await clearAllData();
    }

    const { lostSamples, foundSamples } = createSampleDataset();

    // Extract Canvas colour profiles if MatchingEngine is loaded
    for (const item of lostSamples) {
      if (global.MatchingEngine && item.imageDataUrl) {
        item.colorProfile = await global.MatchingEngine.extractImageColorProfile(item.imageDataUrl);
      }
      await putRecord(STORES.LOST, item);
    }

    for (const item of foundSamples) {
      if (global.MatchingEngine && item.imageDataUrl) {
        item.colorProfile = await global.MatchingEngine.extractImageColorProfile(item.imageDataUrl);
      }
      await putRecord(STORES.FOUND, item);
    }

    savePreferences({ sampleLoaded: true });
    return { lostCount: lostSamples.length, foundCount: foundSamples.length };
  }

  global.DetectiveDB = {
    STORES,
    openDatabase,
    getAll,
    getById,
    putRecord,
    deleteRecord,
    clearStore,
    clearAllData,
    generateId,
    getPreferences,
    savePreferences,
    loadSampleData,
  };
})(window);
