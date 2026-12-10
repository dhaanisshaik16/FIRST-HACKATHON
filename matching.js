/**
 * matching.js
 * Transparent, explainable 100-point similarity matching engine.
 * Works in browser (with Canvas API colour extraction) and Node.js (for unit tests).
 */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MatchingEngine = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STOP_WORDS = new Set([
    "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of",
    "with", "near", "by", "from", "is", "was", "are", "were", "it", "its",
    "this", "that", "found", "lost", "item", "my", "has", "have", "had",
    "inside", "outside", "beside", "around", "about"
  ]);

  const RELATED_CATEGORIES = {
    "Electronics": ["Bags & Accessories"],
    "Bags & Accessories": ["Electronics", "ID & Cards", "Keys", "Clothing"],
    "ID & Cards": ["Bags & Accessories"],
    "Keys": ["Bags & Accessories"],
    "Clothing": ["Bags & Accessories"],
  };

  const COLOUR_SYNONYMS = {
    "navy": ["blue", "black"],
    "blue": ["navy"],
    "gray": ["silver", "white", "black"],
    "silver": ["gray", "white"],
    "black": ["navy", "gray"],
    "yellow": ["gold", "orange"],
    "gold": ["yellow"],
  };

  function tokenize(text) {
    if (!text || typeof text !== "string") return [];
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  }

  function rgbToHex(r, g, b) {
    const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  function classifyRgbColour(r, g, b) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const diff = max - min;

    if (max < 55) return "Black";
    if (min > 205 && diff < 25) return "White";
    if (diff < 24) return "Gray";

    if (b >= r && b >= g) {
      return max < 130 ? "Navy" : "Blue";
    }
    if (r >= g && r >= b) {
      if (g > 150 && b < 90) return "Yellow";
      if (g > 95 && b < 70) return "Orange";
      if (r < 145 && g < 95 && b < 70) return "Brown";
      return "Red";
    }
    if (g >= r && g >= b) {
      return "Green";
    }
    return "Multi";
  }

  /**
   * Extract basic colour features from an image Data URL via Browser Canvas API.
   * Returns avgRgb, hex, dominantLabel, and a 12-bin normalized colour distribution.
   */
  function extractImageColorProfile(dataUrl) {
    return new Promise((resolve) => {
      if (!dataUrl || typeof document === "undefined" || typeof Image === "undefined") {
        resolve(null);
        return;
      }

      const img = new Image();
      img.onload = () => {
        try {
          const size = 64;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(null);
            return;
          }

          ctx.drawImage(img, 0, 0, size, size);
          const { data } = ctx.getImageData(0, 0, size, size);

          // 8 RGB octant bins + 4 brightness bins = 12 bins
          const hist = new Array(12).fill(0);
          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let count = 0;

          for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3];
            if (a < 32) continue; // ignore transparent pixels

            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];

            // Ignore near-pure studio white background border pixels if mostly light
            sumR += r;
            sumG += g;
            sumB += b;
            count += 1;

            const octant = (r >= 128 ? 4 : 0) + (g >= 128 ? 2 : 0) + (b >= 128 ? 1 : 0);
            hist[octant] += 1;

            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const lumBin = Math.min(3, Math.floor(lum / 64));
            hist[8 + lumBin] += 1;
          }

          if (count === 0) {
            resolve(null);
            return;
          }

          const avgR = Math.round(sumR / count);
          const avgG = Math.round(sumG / count);
          const avgB = Math.round(sumB / count);
          const totalWeight = hist.reduce((acc, v) => acc + v, 0) || 1;
          const normalizedHist = hist.map((v) => Number((v / totalWeight).toFixed(4)));

          resolve({
            avgRgb: [avgR, avgG, avgB],
            hex: rgbToHex(avgR, avgG, avgB),
            dominantLabel: classifyRgbColour(avgR, avgG, avgB),
            histogram: normalizedHist,
            pixelCount: count,
          });
        } catch (_err) {
          resolve(null);
        }
      };

      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  /* ---------- Individual Scoring Components (Total = 100) ---------- */

  // 1. Category Similarity (Max 20)
  function scoreCategory(lost, found) {
    const c1 = (lost.category || "").trim();
    const c2 = (found.category || "").trim();
    if (!c1 || !c2) {
      return { score: 0, reason: null, warning: "Category missing on one of the reports." };
    }
    if (c1.toLowerCase() === c2.toLowerCase()) {
      return { score: 20, reason: `Exact category match (${c1}).`, warning: null };
    }
    const related = RELATED_CATEGORIES[c1] || [];
    if (related.includes(c2)) {
      return {
        score: 10,
        reason: `Related categories (${c1} vs ${c2}).`,
        warning: `Categories differ slightly (${c1} vs ${c2}).`,
      };
    }
    return {
      score: 0,
      reason: null,
      warning: `Category mismatch: lost "${c1}" vs found "${c2}".`,
    };
  }

  // 2. Description Keyword Similarity (Max 25)
  function scoreDescription(lost, found) {
    const lostTokens = new Set(tokenize(`${lost.name || ""} ${lost.description || ""}`));
    const foundTokens = new Set(tokenize(`${found.name || ""} ${found.description || ""}`));

    if (lostTokens.size === 0 || foundTokens.size === 0) {
      return { score: 0, matchedKeywords: [], reason: null, warning: "Insufficient public keywords to compare." };
    }

    const intersection = [];
    for (const token of lostTokens) {
      if (foundTokens.has(token)) {
        intersection.push(token);
      }
    }

    const unionSize = new Set([...lostTokens, ...foundTokens]).size;
    const jaccard = intersection.length / unionSize;
    const coverage = intersection.length / Math.min(lostTokens.size, foundTokens.size);

    // Weighted blend of Jaccard and smaller-set keyword coverage
    const raw = (0.45 * jaccard + 0.55 * coverage) * 25;
    const score = Math.min(25, Math.round(raw));

    if (intersection.length === 0) {
      return {
        score: 0,
        matchedKeywords: [],
        reason: null,
        warning: "No overlapping keywords in item names or public descriptions.",
      };
    }

    return {
      score,
      matchedKeywords: intersection,
      reason: `Shared keywords: ${intersection.slice(0, 6).join(", ")}.`,
      warning: score < 10 ? "Limited keyword overlap in public descriptions." : null,
    };
  }

  // 3. Image Colour Similarity (Max 20)
  function scoreColour(lost, found) {
    const p1 = lost.colorProfile;
    const p2 = found.colorProfile;
    const label1 = (lost.colour || "").trim().toLowerCase();
    const label2 = (found.colour || "").trim().toLowerCase();

    if (p1 && p2 && Array.isArray(p1.histogram) && Array.isArray(p2.histogram)) {
      // Histogram intersection (0..1)
      let overlap = 0;
      for (let i = 0; i < Math.min(p1.histogram.length, p2.histogram.length); i++) {
        overlap += Math.min(p1.histogram[i], p2.histogram[i]);
      }

      // Euclidean closeness of average RGB (0..1)
      const dr = p1.avgRgb[0] - p2.avgRgb[0];
      const dg = p1.avgRgb[1] - p2.avgRgb[1];
      const db = p1.avgRgb[2] - p2.avgRgb[2];
      const rgbDist = Math.sqrt(dr * dr + dg * dg + db * db); // max ~441.67
      const rgbCloseness = Math.max(0, 1 - rgbDist / 441.67);

      const labelBoost = label1 && label2 && label1 === label2 ? 1 : (COLOUR_SYNONYMS[label1]?.includes(label2) ? 0.6 : 0);
      const combined = 0.55 * overlap + 0.25 * rgbCloseness + 0.20 * labelBoost;
      const score = Math.min(20, Math.round(combined * 20));

      return {
        score,
        method: "canvas-histogram",
        reason: `Canvas colour distribution similarity ${Math.round(overlap * 100)}% (${p1.dominantLabel} vs ${p2.dominantLabel}).`,
        warning: score < 8 ? `Visual colour distribution differs (${p1.dominantLabel} vs ${p2.dominantLabel}).` : null,
      };
    }

    // Fallback: declared colour labels only (never claim Canvas image comparison if images missing)
    if (!label1 || !label2) {
      return {
        score: 0,
        method: "unavailable",
        reason: null,
        warning: "Images and colour labels unavailable for comparison.",
      };
    }

    if (label1 === label2) {
      return {
        score: 14,
        method: "declared-label-only",
        reason: `Declared colour labels match (${lost.colour}); image Canvas comparison skipped because at least one photo is missing.`,
        warning: "At least one report lacks an image; scored using declared colour label only (max 14/20).",
      };
    }

    if (COLOUR_SYNONYMS[label1]?.includes(label2)) {
      return {
        score: 9,
        method: "declared-label-only",
        reason: `Similar declared colours (${lost.colour} vs ${found.colour}); at least one photo is missing.`,
        warning: "Scored via declared colour labels only due to missing photo.",
      };
    }

    return {
      score: 0,
      method: "declared-label-only",
      reason: null,
      warning: `Declared colour mismatch (${lost.colour} vs ${found.colour}).`,
    };
  }

  // 4. Location Similarity (Max 20)
  function isValidCoordinate(lat, lng) {
    return (
      typeof lat === "number" &&
      typeof lng === "number" &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    );
  }

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function scoreLocation(lost, found) {
    const hasGps =
      isValidCoordinate(lost.lat, lost.lng) && isValidCoordinate(found.lat, found.lng);

    const loc1Tokens = new Set(tokenize(lost.location || ""));
    const loc2Tokens = new Set(tokenize(found.location || ""));
    const sharedLocTokens = [...loc1Tokens].filter((t) => loc2Tokens.has(t));
    const unionLocSize = new Set([...loc1Tokens, ...loc2Tokens]).size;
    const nameOverlap = unionLocSize > 0 ? sharedLocTokens.length / unionLocSize : 0;

    if (hasGps) {
      const meters = Math.round(haversineMeters(lost.lat, lost.lng, found.lat, found.lng));
      let gpsScore = 0;
      if (meters <= 150) gpsScore = 20;
      else if (meters <= 500) gpsScore = 17;
      else if (meters <= 1500) gpsScore = 13;
      else if (meters <= 5000) gpsScore = 8;
      else if (meters <= 15000) gpsScore = 3;

      const distanceLabel = meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${meters} m`;
      return {
        score: gpsScore,
        mode: "gps-and-name",
        distanceMeters: meters,
        distanceLabel,
        sharedTokens: sharedLocTokens,
        reason: `GPS proximity: ${distanceLabel} apart (${lost.location} vs ${found.location}).`,
        warning: meters > 5000 ? `Reported GPS locations are ${distanceLabel} apart.` : null,
      };
    }

    if (!lost.location && !found.location) {
      return {
        score: 0,
        mode: "unavailable",
        distanceMeters: null,
        distanceLabel: "Unavailable",
        sharedTokens: [],
        reason: null,
        warning: "Location similarity unavailable (no location names or coordinates).",
      };
    }

    const nameScore = Math.min(20, Math.round(nameOverlap * 20));
    return {
      score: nameScore,
      mode: "name-only",
      distanceMeters: null,
      distanceLabel: "GPS not provided",
      sharedTokens: sharedLocTokens,
      reason:
        sharedLocTokens.length > 0
          ? `Matching location name tokens (${sharedLocTokens.join(", ")}); GPS coordinates not provided.`
          : null,
      warning:
        sharedLocTokens.length === 0
          ? `Location names differ ("${lost.location}" vs "${found.location}"); GPS coordinates unavailable.`
          : "Compared by location name only (GPS coordinates not provided).",
    };
  }

  // 5. Date & Time Similarity (Max 15)
  function parseReportTimestamp(dateStr, timeStr) {
    if (!dateStr) return null;
    const safeTime = timeStr && /^\d{2}:\d{2}/.test(timeStr) ? timeStr : "12:00";
    const dt = new Date(`${dateStr}T${safeTime}:00`);
    return Number.isNaN(dt.getTime()) ? null : dt.getTime();
  }

  function scoreDateTime(lost, found) {
    const tLost = parseReportTimestamp(lost.date, lost.time);
    const tFound = parseReportTimestamp(found.date, found.time);

    if (tLost === null || tFound === null) {
      return {
        score: 0,
        hoursDiff: null,
        reason: null,
        warning: "Date/time unavailable on one or both reports.",
      };
    }

    const diffHours = (tFound - tLost) / 3600000;

    // Found significantly BEFORE lost is chronologically suspicious
    if (diffHours < -6) {
      return {
        score: 2,
        hoursDiff: Number(diffHours.toFixed(1)),
        reason: null,
        warning: `Timeline anomaly: item reported found ${Math.abs(Math.round(diffHours))}h before reported lost time.`,
      };
    }

    const absHours = Math.abs(diffHours);
    let score = 0;
    if (absHours <= 4) score = 15;
    else if (absHours <= 24) score = 13;
    else if (absHours <= 72) score = 10;
    else if (absHours <= 168) score = 6;
    else if (absHours <= 720) score = 3;

    return {
      score,
      hoursDiff: Number(diffHours.toFixed(1)),
      reason:
        score >= 10
          ? `Timeline aligns closely (${Math.round(absHours)} hour(s) between lost and found reports).`
          : null,
      warning: score < 6 ? `Large time gap (${Math.round(absHours / 24)} days) between reports.` : null,
    };
  }

  function classifyScore(totalScore) {
    if (totalScore >= 80) {
      return {
        band: "STRONG",
        label: "Strong potential match",
        cssClass: "score-strong",
        nextAction: "Initiate an ownership claim and complete private verification questions.",
      };
    }
    if (totalScore >= 60) {
      return {
        band: "POSSIBLE",
        label: "Possible match",
        cssClass: "score-possible",
        nextAction: "Review mismatched details carefully; submit a claim only if distinctive features match.",
      };
    }
    return {
      band: "LOW",
      label: "Low similarity",
      cssClass: "score-low",
      nextAction: "Unlikely match. Continue monitoring new reports.",
    };
  }

  /**
   * Compare a single lost report and found report.
   */
  function compareReports(lostReport, foundReport) {
    const cat = scoreCategory(lostReport, foundReport);
    const desc = scoreDescription(lostReport, foundReport);
    const col = scoreColour(lostReport, foundReport);
    const loc = scoreLocation(lostReport, foundReport);
    const dt = scoreDateTime(lostReport, foundReport);

    const totalScore = Math.max(
      0,
      Math.min(100, cat.score + desc.score + col.score + loc.score + dt.score)
    );

    const classification = classifyScore(totalScore);
    const reasons = [cat.reason, desc.reason, col.reason, loc.reason, dt.reason].filter(Boolean);
    const warnings = [cat.warning, desc.warning, col.warning, loc.warning, dt.warning].filter(Boolean);

    return {
      pairId: `${lostReport.id}__${foundReport.id}`,
      lostReport,
      foundReport,
      totalScore,
      classification,
      breakdown: {
        category: { score: cat.score, max: 20 },
        description: { score: desc.score, max: 25, matchedKeywords: desc.matchedKeywords },
        colour: { score: col.score, max: 20, method: col.method },
        location: {
          score: loc.score,
          max: 20,
          mode: loc.mode,
          distanceMeters: loc.distanceMeters,
          distanceLabel: loc.distanceLabel,
        },
        dateTime: { score: dt.score, max: 15, hoursDiff: dt.hoursDiff },
      },
      reasons,
      warnings,
      suggestedAction: classification.nextAction,
    };
  }

  /**
   * Generate all pairwise comparisons sorted by descending score.
   */
  function findAllMatches(lostReports, foundReports) {
    const results = [];
    for (const lost of lostReports) {
      for (const found of foundReports) {
        results.push(compareReports(lost, found));
      }
    }
    results.sort((a, b) => b.totalScore - a.totalScore);
    return results;
  }

  return {
    extractImageColorProfile,
    compareReports,
    findAllMatches,
    classifyScore,
    haversineMeters,
    isValidCoordinate,
  };
});
