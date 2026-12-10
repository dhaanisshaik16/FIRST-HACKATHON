/**
 * agents.js
 * Central Agent Orchestrator coordinating 4 deterministic rule-based software agents:
 * 1. Matching Agent
 * 2. Verification Agent
 * 3. Notification Agent
 * 4. Recovery Coordinator
 *
 * IMPORTANT: These are rule-based software agents, not LLM-powered AI agents.
 */

(function (global) {
  "use strict";

  const AGENT_DEFS = {
    MATCHING: {
      id: "MATCHING_AGENT",
      name: "Matching Agent",
      role: "Rule-based pairwise feature & Canvas colour comparator",
    },
    VERIFICATION: {
      id: "VERIFICATION_AGENT",
      name: "Verification Agent",
      role: "Private claim workflow & human-review gatekeeper",
    },
    NOTIFICATION: {
      id: "NOTIFICATION_AGENT",
      name: "Notification Agent",
      role: "In-app alert & milestone history manager",
    },
    RECOVERY: {
      id: "RECOVERY_AGENT",
      name: "Recovery Coordinator",
      role: "Post-verification handoff & confirmation coordinator",
    },
  };

  // Live in-memory snapshot of each agent's latest state
  const agentStates = {
    MATCHING_AGENT: {
      name: AGENT_DEFS.MATCHING.name,
      role: AGENT_DEFS.MATCHING.role,
      currentTask: "Standing by for new reports",
      status: "Idle",
      lastAction: "Initialized rule engine",
      timestamp: new Date().toISOString(),
    },
    VERIFICATION_AGENT: {
      name: AGENT_DEFS.VERIFICATION.name,
      role: AGENT_DEFS.VERIFICATION.role,
      currentTask: "Standing by for ownership claims",
      status: "Idle",
      lastAction: "Privacy gate armed (human review required)",
      timestamp: new Date().toISOString(),
    },
    NOTIFICATION_AGENT: {
      name: AGENT_DEFS.NOTIFICATION.name,
      role: AGENT_DEFS.NOTIFICATION.role,
      currentTask: "Monitoring match & claim events",
      status: "Idle",
      lastAction: "Notification queue ready",
      timestamp: new Date().toISOString(),
    },
    RECOVERY_AGENT: {
      name: AGENT_DEFS.RECOVERY.name,
      role: AGENT_DEFS.RECOVERY.role,
      currentTask: "Standing by for verified claims",
      status: "Idle",
      lastAction: "Handoff checklist ready",
      timestamp: new Date().toISOString(),
    },
  };

  async function recordAgentLog(agentKey, currentTask, status, actionPerformed) {
    const def = AGENT_DEFS[agentKey];
    const timestamp = new Date().toISOString();

    agentStates[def.id] = {
      name: def.name,
      role: def.role,
      currentTask,
      status,
      lastAction: actionPerformed,
      timestamp,
    };

    const logEntry = {
      id: global.DetectiveDB.generateId("LOG"),
      agentId: def.id,
      agentName: def.name,
      currentTask,
      status,
      actionPerformed,
      timestamp,
    };

    await global.DetectiveDB.putRecord(global.DetectiveDB.STORES.AGENT_LOGS, logEntry);
    return logEntry;
  }

  /* ---------- AGENT 3: NOTIFICATION AGENT ---------- */
  const NotificationAgent = {
    async createNotification({ title, message, category = "info", relatedId = "" }) {
      await recordAgentLog(
        "NOTIFICATION",
        `Dispatching ${category} alert`,
        "Processing",
        `Generating notification: ${title}`
      );

      const notif = {
        id: global.DetectiveDB.generateId("NTF"),
        title,
        message,
        category,
        relatedId,
        read: false,
        createdAt: new Date().toISOString(),
      };

      await global.DetectiveDB.putRecord(global.DetectiveDB.STORES.NOTIFICATIONS, notif);
      await recordAgentLog(
        "NOTIFICATION",
        "Monitoring match & claim events",
        "Completed",
        `Delivered in-app alert "${title}"`
      );
      return notif;
    },
  };

  /* ---------- AGENT 1: MATCHING AGENT ---------- */
  const MatchingAgent = {
    async runFullScan(triggerLabel = "Manual scan") {
      await recordAgentLog(
        "MATCHING",
        `Scanning reports (${triggerLabel})`,
        "Processing",
        "Loading lost & found records from IndexedDB"
      );

      const lostReports = await global.DetectiveDB.getAll(global.DetectiveDB.STORES.LOST);
      const foundReports = await global.DetectiveDB.getAll(global.DetectiveDB.STORES.FOUND);

      const allPairs = global.MatchingEngine.findAllMatches(lostReports, foundReports);
      const potentialMatches = allPairs.filter((m) => m.totalScore >= 60);

      await recordAgentLog(
        "MATCHING",
        "Scan complete",
        "Completed",
        `Evaluated ${allPairs.length} pair(s); found ${potentialMatches.length} potential match(es) (>=60 pts).`
      );

      return { allPairs, potentialMatches };
    },

    async evaluateReportAgainstOpposite(report) {
      const isLost = report.type === "lost";
      const oppositeStore = isLost
        ? global.DetectiveDB.STORES.FOUND
        : global.DetectiveDB.STORES.LOST;

      await recordAgentLog(
        "MATCHING",
        `Matching ${report.id} (${report.name})`,
        "Processing",
        `Comparing ${report.type} report against existing ${isLost ? "found" : "lost"} records`
      );

      const oppositeReports = await global.DetectiveDB.getAll(oppositeStore);
      const matches = oppositeReports
        .map((other) =>
          isLost
            ? global.MatchingEngine.compareReports(report, other)
            : global.MatchingEngine.compareReports(other, report)
        )
        .sort((a, b) => b.totalScore - a.totalScore);

      const strongOrPossible = matches.filter((m) => m.totalScore >= 60);

      await recordAgentLog(
        "MATCHING",
        "Comparison complete",
        "Completed",
        `${report.id}: ${strongOrPossible.length} potential match(es) identified out of ${matches.length} comparison(s).`
      );

      return { matches, strongOrPossible };
    },
  };

  /* ---------- AGENT 2: VERIFICATION AGENT ---------- */
  const VerificationAgent = {
    computeAdvisoryHint(claimantMarksText, finderDistinctiveText, lostDistinctiveText) {
      const tokenize = (s) =>
        (s || "")
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, " ")
          .split(/\s+/)
          .filter((w) => w.length >= 3);

      const claimantSet = new Set(tokenize(claimantMarksText));
      const targetTokens = new Set([
        ...tokenize(finderDistinctiveText),
        ...tokenize(lostDistinctiveText),
      ]);

      if (claimantSet.size === 0 || targetTokens.size === 0) {
        return { overlapCount: 0, matchedTerms: [], summary: "Manual comparison required." };
      }

      const matchedTerms = [...claimantSet].filter((t) => targetTokens.has(t));
      return {
        overlapCount: matchedTerms.length,
        matchedTerms,
        summary:
          matchedTerms.length >= 2
            ? `Advisory rule hint: ${matchedTerms.length} distinctive term(s) overlap (${matchedTerms.slice(0, 4).join(", ")}). Human confirmation still required.`
            : "Advisory rule hint: Limited exact keyword overlap — human reviewer must inspect wording manually.",
      };
    },

    async submitClaim({ lostReport, foundReport, similarityScore, claimantName, claimantContact, answerMarks, answerContext }) {
      await recordAgentLog(
        "VERIFICATION",
        `Creating claim for ${foundReport.id}`,
        "Processing",
        "Recording private verification answers and locking status to Pending"
      );

      const advisory = this.computeAdvisoryHint(
        answerMarks,
        foundReport.distinctive,
        lostReport.distinctive
      );

      const claim = {
        id: global.DetectiveDB.generateId("CLM"),
        lostId: lostReport.id,
        foundId: foundReport.id,
        itemName: foundReport.name,
        similarityScore,
        claimantName,
        claimantContact,
        answerMarks,
        answerContext,
        advisoryHint: advisory.summary,
        status: "Pending",
        recoveryStatus: "Awaiting Verification",
        humanConfirmed: false,
        reviewerNote: "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await global.DetectiveDB.putRecord(global.DetectiveDB.STORES.CLAIMS, claim);

      await recordAgentLog(
        "VERIFICATION",
        `Claim ${claim.id} awaiting human review`,
        "Completed",
        `Created Pending claim ${claim.id} for ${foundReport.id} (score ${similarityScore}/100; auto-release blocked).`
      );

      return claim;
    },

    async updateVerificationStatus(claimId, newStatus, reviewerNote = "", humanConfirmed = false) {
      if (!["Pending", "Verified", "Rejected"].includes(newStatus)) {
        throw new Error("Invalid verification status.");
      }
      if (newStatus === "Verified" && !humanConfirmed) {
        throw new Error("Human confirmation is mandatory before marking a claim Verified.");
      }

      const claim = await global.DetectiveDB.getById(global.DetectiveDB.STORES.CLAIMS, claimId);
      if (!claim) throw new Error("Claim record not found.");

      await recordAgentLog(
        "VERIFICATION",
        `Reviewing claim ${claimId}`,
        "Processing",
        `Updating verification status to ${newStatus} (humanConfirmed=${humanConfirmed})`
      );

      claim.status = newStatus;
      claim.humanConfirmed = Boolean(humanConfirmed);
      claim.reviewerNote = reviewerNote;
      claim.updatedAt = new Date().toISOString();

      if (newStatus === "Verified") {
        claim.recoveryStatus = "Ready for Handoff";
      } else if (newStatus === "Rejected") {
        claim.recoveryStatus = "Closed (Verification Rejected)";
      }

      await global.DetectiveDB.putRecord(global.DetectiveDB.STORES.CLAIMS, claim);

      await recordAgentLog(
        "VERIFICATION",
        `Claim ${claimId} -> ${newStatus}`,
        "Completed",
        `Human reviewer set ${claimId} to ${newStatus}.`
      );

      return claim;
    },
  };

  /* ---------- AGENT 4: RECOVERY COORDINATOR ---------- */
  const RecoveryCoordinator = {
    getNextStepGuidance(claim) {
      if (claim.status === "Pending") {
        return "Step 1 of 3: Awaiting human review of your private verification answers.";
      }
      if (claim.status === "Rejected") {
        return "Claim rejected: Verification details did not match the private finder clue.";
      }
      if (claim.recoveryStatus === "Ready for Handoff") {
        return "Step 2 of 3: Ownership verified! Coordinate pickup at the campus/organization lost-and-found desk with valid ID.";
      }
      if (claim.recoveryStatus === "Handoff Scheduled") {
        return "Step 2 of 3 (In Progress): Handoff scheduled. Confirm physical receipt in person before closing.";
      }
      if (claim.recoveryStatus === "Recovered") {
        return "Step 3 of 3 Complete: Item recovery confirmed by human reviewer and claimant.";
      }
      return "Follow reviewer instructions to complete recovery.";
    },

    async updateRecoveryStatus(claimId, nextRecoveryStatus, humanConfirmed = false) {
      const allowed = ["Ready for Handoff", "Handoff Scheduled", "Recovered"];
      if (!allowed.includes(nextRecoveryStatus)) {
        throw new Error("Unsupported recovery status.");
      }

      const claim = await global.DetectiveDB.getById(global.DetectiveDB.STORES.CLAIMS, claimId);
      if (!claim) throw new Error("Claim record not found.");

      if (claim.status !== "Verified") {
        throw new Error("Recovery cannot proceed until Verification Agent status is Verified.");
      }
      if (nextRecoveryStatus === "Recovered" && !humanConfirmed) {
        throw new Error("Recovery can only be marked Recovered after explicit human confirmation.");
      }

      await recordAgentLog(
        "RECOVERY",
        `Coordinating ${claimId}`,
        "Processing",
        `Transitioning recovery status to "${nextRecoveryStatus}"`
      );

      claim.recoveryStatus = nextRecoveryStatus;
      claim.updatedAt = new Date().toISOString();
      await global.DetectiveDB.putRecord(global.DetectiveDB.STORES.CLAIMS, claim);

      if (nextRecoveryStatus === "Recovered") {
        const lost = await global.DetectiveDB.getById(global.DetectiveDB.STORES.LOST, claim.lostId);
        const found = await global.DetectiveDB.getById(global.DetectiveDB.STORES.FOUND, claim.foundId);
        if (lost) {
          lost.status = "Recovered";
          await global.DetectiveDB.putRecord(global.DetectiveDB.STORES.LOST, lost);
        }
        if (found) {
          found.status = "Recovered";
          await global.DetectiveDB.putRecord(global.DetectiveDB.STORES.FOUND, found);
        }
      }

      await recordAgentLog(
        "RECOVERY",
        `Claim ${claimId}: ${nextRecoveryStatus}`,
        "Completed",
        `Recovery Coordinator updated ${claimId} to "${nextRecoveryStatus}".`
      );

      return claim;
    },
  };

  /* ---------- CENTRAL AGENT ORCHESTRATOR ---------- */
  const AgentOrchestrator = {
    getAgentStates() {
      return Object.values(agentStates);
    },

    async handleNewReport(report) {
      const { matches, strongOrPossible } = await MatchingAgent.evaluateReportAgainstOpposite(report);

      if (strongOrPossible.length > 0) {
        const top = strongOrPossible[0];
        await NotificationAgent.createNotification({
          title: `Potential Match Found (${top.totalScore}/100)`,
          message: `New ${report.type} report "${report.name}" (${report.id}) scored ${top.totalScore}/100 against "${top.lostReport.id === report.id ? top.foundReport.name : top.lostReport.name}". Review matches and verify ownership.`,
          category: "match",
          relatedId: top.pairId,
        });
      } else {
        await NotificationAgent.createNotification({
          title: `Report Registered (${report.id})`,
          message: `Your ${report.type} report for "${report.name}" is saved locally. No matches >=60 points yet; future reports will be compared automatically.`,
          category: "info",
          relatedId: report.id,
        });
      }

      return { matches, strongOrPossible };
    },

    async handleClaimSubmission(claimInput) {
      const claim = await VerificationAgent.submitClaim(claimInput);

      await NotificationAgent.createNotification({
        title: `Verification Claim Submitted (${claim.id})`,
        message: `Claim for "${claim.itemName}" is Pending human review. Similarity score (${claim.similarityScore}/100) does not grant automatic release.`,
        category: "claim",
        relatedId: claim.id,
      });

      await recordAgentLog(
        "RECOVERY",
        `Queued ${claim.id} for post-verification handoff`,
        "Idle",
        "Waiting for Verification Agent human confirmation before scheduling handoff."
      );

      return claim;
    },

    async handleVerificationDecision(claimId, decision, reviewerNote, humanConfirmed) {
      const claim = await VerificationAgent.updateVerificationStatus(
        claimId,
        decision,
        reviewerNote,
        humanConfirmed
      );

      const guidance = RecoveryCoordinator.getNextStepGuidance(claim);
      await recordAgentLog(
        "RECOVERY",
        `Prepared guidance for ${claim.id}`,
        "Completed",
        guidance
      );

      await NotificationAgent.createNotification({
        title: `Claim ${claim.id} ${decision}`,
        message: `${claim.itemName}: ${guidance}`,
        category: decision === "Verified" ? "success" : "warning",
        relatedId: claim.id,
      });

      return claim;
    },

    async handleRecoveryStep(claimId, nextStatus, humanConfirmed) {
      const claim = await RecoveryCoordinator.updateRecoveryStatus(
        claimId,
        nextStatus,
        humanConfirmed
      );

      await NotificationAgent.createNotification({
        title: `Recovery Update: ${nextStatus}`,
        message: `Claim ${claim.id} (${claim.itemName}) is now "${nextStatus}".`,
        category: nextStatus === "Recovered" ? "success" : "info",
        relatedId: claim.id,
      });

      return claim;
    },

    async runManualScan() {
      const result = await MatchingAgent.runFullScan("User requested scan");
      if (result.potentialMatches.length > 0) {
        await NotificationAgent.createNotification({
          title: `Matching Scan Completed`,
          message: `Found ${result.potentialMatches.length} potential match(es) scoring >=60 points.`,
          category: "match",
          relatedId: result.potentialMatches[0].pairId,
        });
      }
      return result;
    },
  };

  global.AgentOrchestrator = AgentOrchestrator;
  global.RecoveryCoordinator = RecoveryCoordinator;
})(window);
