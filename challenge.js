const challengePlayerName = document.getElementById("challengePlayerName");
const challengePlayerStatus = document.getElementById("challengePlayerStatus");
const challengeAvatar = document.getElementById("challengeAvatar");

const playerPointsEl = document.getElementById("playerPoints");
const playerLevelEl = document.getElementById("playerLevel");
const playerWinsEl = document.getElementById("playerWins");
const playerLossesEl = document.getElementById("playerLosses");
const playerStreakEl = document.getElementById("playerStreak");
const playerBestStreakEl = document.getElementById("playerBestStreak");

const progressPercentEl = document.getElementById("progressPercent");
const progressFillEl = document.getElementById("progressFill");

const leaderboardList = document.getElementById("leaderboardList");
const historyList = document.getElementById("historyList");

const startChallengeBtn = document.getElementById("startChallengeBtn");
const simulateWinBtn = document.getElementById("simulateWinBtn");
const simulateLossBtn = document.getElementById("simulateLossBtn");
const simulateHardWinBtn = document.getElementById("simulateHardWinBtn");
const resetChallengeDataBtn = document.getElementById("resetChallengeDataBtn");
const shareChallengeBtn = document.getElementById("shareChallengeBtn");

const pagePlayerNameInput = document.getElementById("playerName");
const pageAiLevelSelect = document.getElementById("aiLevel");
const pageFirstPlayerSelect = document.getElementById("firstPlayer");
const pageResetButton = document.getElementById("reset");
const pageModeSelect = document.getElementById("mode");

const STORAGE_KEY = "gomokuChallengeData";
const CHALLENGE_RESET_VERSION_KEY = "gomokuChallengeResetVersion";
const CHALLENGE_LAST_SOCKET_RESET_KEY = "gomokuChallengeLastSocketResetAt";

const isStandaloneChallengePage =
  !!document.querySelector(".challenge-page");

const isIntegratedChallenge =
  !!document.getElementById("aiChallengePanel");

const isChallengePage =
  isStandaloneChallengePage || isIntegratedChallenge;

const VALID_LEVELS = ["1", "2", "3", "4", "5"];

/* =========================
   BASIC HELPERS
========================= */

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function normalizeLevel(level) {
  const clean = String(level || "").trim();
  return VALID_LEVELS.includes(clean) ? clean : "1";
}

function createEmptyLevelStats() {
  return {
    "1": { points: 0, wins: 0, losses: 0, streak: 0, bestStreak: 0, revision: 0 },
    "2": { points: 0, wins: 0, losses: 0, streak: 0, bestStreak: 0, revision: 0 },
    "3": { points: 0, wins: 0, losses: 0, streak: 0, bestStreak: 0, revision: 0 },
    "4": { points: 0, wins: 0, losses: 0, streak: 0, bestStreak: 0, revision: 0 },
    "5": { points: 0, wins: 0, losses: 0, streak: 0, bestStreak: 0, revision: 0 }
  };
}

function createEmptyLeaderboards() {
  return {
    "1": [],
    "2": [],
    "3": [],
    "4": [],
    "5": []
  };
}

function getChallengePlayerId() {
  let id = localStorage.getItem("challengePlayerId");

  if (!id) {
    id =
      "challenge_" +
      Date.now() +
      "_" +
      Math.random().toString(36).slice(2, 10);

    localStorage.setItem("challengePlayerId", id);
  }

  return id;
}

function getExistingOnlinePlayerId() {
  return String(
    localStorage.getItem("onlinePlayerId") || ""
  ).trim();
}

function getChallengeSocket() {
  return typeof socket !== "undefined" ? socket : null;
}

async function registerRankedPresence(challengeSocket, payload) {
  if (!window.gomokuGuestId && window.gomokuGuestSessionReady) {
    await window.gomokuGuestSessionReady;
  }
  if (!challengeSocket?.connected || !window.gomokuGuestId || !rankedPresenceVisible()) return;
  challengeSocket.emit("registerChallengePlayer", {
    ...payload, playerId: String(window.gomokuGuestId)
  });
}

// Presence only: never changes scoring or player identity.
function rankedPresenceVisible() {
  return !document.hidden && (isStandaloneChallengePage
    ? isRankedChallengeActive()
    : pageModeSelect?.value === "challenge" &&
      document.getElementById("challengeType")?.value === "ranked");
}
let rankedPresenceSocket = null;
let rankedPresenceSent = false;
function refreshRankedPresence() {
  const connection = getChallengeSocket();
  if (connection !== rankedPresenceSocket) {
    rankedPresenceSocket = connection;
    rankedPresenceSent = false;
  }
  if (!connection?.connected) { rankedPresenceSent = false; return; }
  if (!rankedPresenceVisible() || !window.gomokuGuestId) {
    if (rankedPresenceSent) connection.emit("leaveRankedPresence");
    rankedPresenceSent = false;
    return;
  }
  const name = String(challengeData.playerName || "").trim();
  if (!name || name === "Player" || name === "Guest") return;
  connection.emit("registerChallengePlayer", {
    playerId: String(window.gomokuGuestId), name,
    level: getCurrentChallengeLevel()
  });
  rankedPresenceSent = true;
}
function startRankedPresenceMonitoring() {
  if (window.__rankedPresenceMonitoring) return;
  window.__rankedPresenceMonitoring = true;
  setInterval(refreshRankedPresence, 15000);
  document.addEventListener("visibilitychange", refreshRankedPresence);
  document.addEventListener("change", () => setTimeout(refreshRankedPresence, 0));
  window.addEventListener("pageshow", refreshRankedPresence);
  window.addEventListener("pagehide", () => {
    if (rankedPresenceSent && rankedPresenceSocket?.connected)
      rankedPresenceSocket.emit("leaveRankedPresence");
    rankedPresenceSent = false;
  });
  refreshRankedPresence();
}

/* =========================
   DEFAULT DATA
========================= */

const defaultChallengeData = {
  browserPlayerId: getChallengePlayerId(),

  playerName:
    localStorage.getItem("challengePlayerName") ||
    localStorage.getItem("playerName") ||
    "Player",

  online: false,
  selectedLeaderboardLevel: "1",
  levelStats: createEmptyLevelStats(),
  history: [],
  leaderboards: createEmptyLeaderboards()
};

/* =========================
   DATA NORMALIZATION
========================= */

function ensureLeaderboardsShape(data) {
  const next = { ...data };

  next.leaderboards =
    next.leaderboards && typeof next.leaderboards === "object"
      ? next.leaderboards
      : {};

  VALID_LEVELS.forEach((level) => {
    if (!Array.isArray(next.leaderboards[level])) {
      next.leaderboards[level] = [];
    }
  });

  return next;
}

function ensureLevelStatsShape(data) {
  const next = { ...data };

  next.levelStats =
    next.levelStats && typeof next.levelStats === "object"
      ? next.levelStats
      : {};

  VALID_LEVELS.forEach((level) => {
    const stat = next.levelStats[level] || {};

    next.levelStats[level] = {
      points: Number.isFinite(stat.points) ? stat.points : 0,
      wins: Number.isFinite(stat.wins) ? stat.wins : 0,
      losses: Number.isFinite(stat.losses) ? stat.losses : 0,
      streak: Number.isFinite(stat.streak) ? stat.streak : 0,
      bestStreak: Number.isFinite(stat.bestStreak) ? stat.bestStreak : 0,
      revision:
        Number.isSafeInteger(stat.revision) && stat.revision >= 0
          ? stat.revision
          : 0
    };
  });

  return next;
}

function migrateLegacyData(data) {
  const next = { ...data };

  if (!next.levelStats || typeof next.levelStats !== "object") {
    next.levelStats = createEmptyLevelStats();
  }

  const hasLegacyPoints =
    Number.isFinite(next.points) ||
    Number.isFinite(next.wins) ||
    Number.isFinite(next.losses) ||
    Number.isFinite(next.streak) ||
    Number.isFinite(next.bestStreak);

  const hasAnyLevelData = VALID_LEVELS.some((level) => {
    const stat = next.levelStats[level];

    return (
      stat &&
      (stat.points ||
        stat.wins ||
        stat.losses ||
        stat.streak ||
        stat.bestStreak)
    );
  });

  if (hasLegacyPoints && !hasAnyLevelData) {
    const targetLevel = normalizeLevel(
      localStorage.getItem("challengeLevel") ||
        next.selectedLeaderboardLevel ||
        "1"
    );

    next.levelStats[targetLevel] = {
      points: Number.isFinite(next.points) ? next.points : 0,
      wins: Number.isFinite(next.wins) ? next.wins : 0,
      losses: Number.isFinite(next.losses) ? next.losses : 0,
      streak: Number.isFinite(next.streak) ? next.streak : 0,
      bestStreak: Number.isFinite(next.bestStreak)
        ? next.bestStreak
        : 0,
      revision: 0
    };
  }

  delete next.points;
  delete next.wins;
  delete next.losses;
  delete next.streak;
  delete next.bestStreak;
  delete next.level;

  return next;
}

function normalizeChallengeData(data) {
  let next = {
    ...deepClone(defaultChallengeData),
    ...(data || {})
  };

  next = migrateLegacyData(next);
  next = ensureLeaderboardsShape(next);
  next = ensureLevelStatsShape(next);

  next.playerName =
    typeof next.playerName === "string" && next.playerName.trim()
      ? next.playerName.trim()
      : "Player";

  next.online = !!next.online;
  next.history = Array.isArray(next.history)
    ? next.history
    : [];

  next.selectedLeaderboardLevel = normalizeLevel(
    next.selectedLeaderboardLevel || "1"
  );

  VALID_LEVELS.forEach((level) => {
    next.leaderboards[level] = Array.isArray(
      next.leaderboards[level]
    )
      ? next.leaderboards[level].filter(
          (player) =>
            player &&
            player.name &&
            String(player.name).trim() &&
            player.name !== "Player"
        )
      : [];
  });

  return next;
}

function loadChallengeData() {
  const saved = localStorage.getItem(STORAGE_KEY);

  if (!saved) {
    const freshData = normalizeChallengeData(
      defaultChallengeData
    );

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(freshData)
    );

    return freshData;
  }

  try {
    return normalizeChallengeData(
      JSON.parse(saved)
    );
  } catch (error) {
    console.error(
      "Error parsing challenge data:",
      error
    );

    const freshData = normalizeChallengeData(
      defaultChallengeData
    );

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(freshData)
    );

    return freshData;
  }
}

let challengeData = loadChallengeData();

function saveChallengeData() {
  challengeData = normalizeChallengeData(
    challengeData
  );

  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(challengeData)
  );
}

function getChallengeServerPlayerId() {
  return String(
    window.gomokuGuestId ||
    getChallengePlayerId()
  ).trim();
}

function buildFreshChallengeData() {
  return normalizeChallengeData({
    browserPlayerId: getChallengePlayerId(),
    playerName: "Player",
    online: false,
    selectedLeaderboardLevel: "1",
    levelStats: createEmptyLevelStats(),
    history: [],
    leaderboards: createEmptyLeaderboards()
  });
}

/* =========================
   CURRENT LEVEL / PLAYER
========================= */

function getCurrentChallengeLevel() {
  return normalizeLevel(
    (pageAiLevelSelect && pageAiLevelSelect.value) ||
      localStorage.getItem("challengeLevel") ||
      challengeData.selectedLeaderboardLevel ||
      "1"
  );
}

function getSelectedLeaderboardLevel() {
  return normalizeLevel(
    challengeData.selectedLeaderboardLevel ||
      getCurrentChallengeLevel()
  );
}

function setSelectedLeaderboardLevel(level) {
  challengeData.selectedLeaderboardLevel =
    normalizeLevel(level);

  saveChallengeData();
  renderLeaderboard();
}

function getStoredChallengePlayerName() {
  const name =
    localStorage.getItem("challengePlayerName") ||
    challengeData.playerName;

  return name && name.trim()
    ? name.trim()
    : "Player";
}

function getStoredChallengeAiLevel() {
  return normalizeLevel(
    localStorage.getItem("challengeLevel") || "1"
  );
}

function getStoredChallengeFirstPlayer() {
  const n = Number(localStorage.getItem("gomokuRankedNextGameV1"));
  const number = Number.isSafeInteger(n) && n >= 1 && n < Number.MAX_SAFE_INTEGER ? n : 1;
  return number % 2 === 1 ? "ai" : "human";
}

function getTypedPageName() {
  return pagePlayerNameInput
    ? pagePlayerNameInput.value.trim()
    : "";
}

function getChallengeParamsFromURL() {
  const params = new URLSearchParams(
    window.location.search
  );

  const level = params.get("level");
  const first = params.get("first");
  const challenge = params.get("challenge");

  return {
    level: VALID_LEVELS.includes(level)
      ? level
      : null,

    first: ["human", "ai"].includes(first)
      ? first
      : null,

    challenge:
      challenge === "1" ||
      challenge === "true"
  };
}

function getStatsForLevel(
  level = getCurrentChallengeLevel()
) {
  const cleanLevel = normalizeLevel(level);

  if (!challengeData.levelStats[cleanLevel]) {
    challengeData.levelStats[cleanLevel] = {
      points: 0,
      wins: 0,
      losses: 0,
      streak: 0,
      bestStreak: 0,
      revision: 0
    };
  }

  return challengeData.levelStats[cleanLevel];
}

function getCurrentStats() {
  return getStatsForLevel(
    getCurrentChallengeLevel()
  );
}

/* =========================
   GOMOKU GUEST SESSION
========================= */

async function initializeGomokuGuestSession() {
  try {
    const response = await fetch(
      "/api/guest/session",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        credentials: "same-origin",
        body: JSON.stringify({})
      }
    );

    if (!response.ok) {
      throw new Error(
        `Guest session error: ${response.status}`
      );
    }

    const data = await response.json();

    if (!data.success || !data.guestId) {
      throw new Error(
        "Invalid guest session"
      );
    }

    window.gomokuGuestId = data.guestId;
    const serverName = String(data.playerName || "").trim();
    if (serverName && !["Guest", "Player"].includes(serverName)) {
      challengeData.playerName = serverName;
      localStorage.setItem("challengePlayerName", serverName);
      saveChallengeData();
      if (isStandaloneChallengePage || isRankedChallengeActive()) {
        hydratePlayerNameIntoInput();
      }
    }

    console.log(
      "✅ Gomoku Guest session active"
    );

    return data.guestId;
  } catch (error) {
    console.warn(
      "Guest session unavailable:",
      error.message
    );

    return null;
  }
}

/* =========================
   GLOBAL RESET HELPERS
========================= */

const guestChallengeSavingLevels = new Set();
const guestChallengeSaveAgain = new Set();
const guestChallengeSaveControllers = new Map();

let challengeResetEpoch = 0;
let challengeResetInProgress = false;

function clearChallengeLocalStorageForGlobalReset() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem("challengeLevel");
  localStorage.removeItem("challengeResult");
  localStorage.removeItem("gomokuRankedNextGameV1");
  localStorage.removeItem("challengePlayerId");
  localStorage.removeItem("challengePlayerName");
  localStorage.removeItem("playerName");

  VALID_LEVELS.forEach((level) => {
    localStorage.removeItem(
      `gomokuChallengePending_${level}`
    );

    localStorage.removeItem(
      `gomokuChallengeSynced_${level}`
    );

    localStorage.removeItem(
      `gomokuChallengeConflict_${level}`
    );
  });
}

function abortChallengeSavesForReset() {
  guestChallengeSaveAgain.clear();

  for (const controller of guestChallengeSaveControllers.values()) {
    try {
      controller.abort();
    } catch (_) {
      // Nothing to do.
    }
  }

  guestChallengeSaveControllers.clear();
  guestChallengeSavingLevels.clear();
}

async function applyGlobalChallengeResetInPlace(
  payload = {},
  {
    refreshLeaderboards = true,
    reinitializeGuestSession = false
  } = {}
) {
  if (challengeResetInProgress) {
    return true;
  }

  challengeResetInProgress = true;
  challengeResetEpoch += 1;

  try {
    console.log(
      "♻️ Applying global Challenge reset in place",
      payload
    );

    abortChallengeSavesForReset();
    clearChallengeLocalStorageForGlobalReset();

    const resetVersion = Number(
      payload.version ?? payload.resetVersion
    );

    if (
      Number.isSafeInteger(resetVersion) &&
      resetVersion >= 0
    ) {
      localStorage.setItem(
        CHALLENGE_RESET_VERSION_KEY,
        String(resetVersion)
      );
    }

    const resetAt = Number(
      payload.resetAt
    );

    if (
      Number.isFinite(resetAt) &&
      resetAt > 0
    ) {
      localStorage.setItem(
        CHALLENGE_LAST_SOCKET_RESET_KEY,
        String(resetAt)
      );
    }

    getChallengePlayerId();

    localStorage.setItem(
      "challengeLevel",
      "1"
    );

    challengeData = buildFreshChallengeData();
    challengeData.selectedLeaderboardLevel = "1";
    challengeData.playerName = "Player";
    challengeData.online = false;

    if (pageAiLevelSelect) {
      pageAiLevelSelect.value = "1";
      pageAiLevelSelect.disabled = false;
    }

    if (pagePlayerNameInput) {
      pagePlayerNameInput.value = "";
    }

    resetRoundSyncFlag();
    setRankedChallengeActive(false);

    saveChallengeData();

    renderProfile();
    renderLeaderboard();
    renderHistory();
    ensureLeaderboardTabs();

    if (reinitializeGuestSession) {
      window.gomokuGuestSessionReady =
        initializeGomokuGuestSession();

      await window.gomokuGuestSessionReady;
    }

    if (refreshLeaderboards) {
      await fetchAllLeaderboardsFromServer();
    }

    renderProfile();
    renderLeaderboard();
    renderHistory();

    console.log(
      "✅ Challenge reset applied without page reload"
    );

    return true;
  } catch (error) {
    console.error(
      "❌ Global Challenge reset error:",
      error.message
    );

    return false;
  } finally {
    challengeResetInProgress = false;
  }
}

async function checkGlobalChallengeReset() {
  try {
    const response = await fetch(
      "/api/challenge/reset-version",
      {
        cache: "no-store"
      }
    );

    if (!response.ok) {
      return false;
    }

    const data = await response.json();

    const serverVersion =
      Number(data.version) || 0;

    const localVersion =
      Number(
        localStorage.getItem(
          CHALLENGE_RESET_VERSION_KEY
        )
      ) || 0;

    if (serverVersion <= localVersion) {
      return false;
    }

    await applyGlobalChallengeResetInPlace(
      {
        version: serverVersion
      },
      {
        refreshLeaderboards: false,
        reinitializeGuestSession: false
      }
    );

    console.log(
      "✅ Challenge reset version applied:",
      serverVersion
    );

    return true;
  } catch (error) {
    console.error(
      "❌ Impossible de vérifier le reset Challenge:",
      error.message
    );

    return false;
  }
}

/* =========================
   LOAD GUEST CHALLENGE STATS
========================= */

async function loadGuestChallengeStats() {
  const epochAtStart = challengeResetEpoch;

  try {
    const response = await fetch(
      "/api/guest/challenge-stats",
      {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store"
      }
    );

    if (epochAtStart !== challengeResetEpoch) {
      return null;
    }

    if (!response.ok) {
      console.warn(
        "Guest stats unavailable:",
        response.status
      );

      return null;
    }

    const data = await response.json();

    if (epochAtStart !== challengeResetEpoch) {
      return null;
    }

    if (
      !data.success ||
      !Array.isArray(data.stats)
    ) {
      return null;
    }

    console.log(
      "✅ Guest Challenge stats loaded:",
      data.stats
    );

    for (const row of data.stats) {
      const level = String(row.level);

      if (!VALID_LEVELS.includes(level)) {
        continue;
      }

      const hasPendingSave =
        localStorage.getItem(
          `gomokuChallengePending_${level}`
        ) === "1";

      if (hasPendingSave) {
        console.warn(
          "⏳ Guest Challenge sauvegarde en attente:",
          level
        );

        continue;
      }

      challengeData.levelStats[level] = {
        points: Number(row.points) || 0,
        wins: Number(row.wins) || 0,
        losses: Number(row.losses) || 0,
        streak: Number(row.streak) || 0,
        bestStreak:
          Number(row.best_streak) || 0,
        revision:
          Number(row.revision) || 0
      };

      localStorage.setItem(
        `gomokuChallengeSynced_${level}`,
        JSON.stringify(row)
      );
    }

    // Restore the highest level evidenced by authenticated server stats.
    let restoredLevel = 1;
    for (const row of data.stats) {
      const level = String(row.level);
      if (!VALID_LEVELS.includes(level)) continue;
      restoredLevel = Math.max(restoredLevel, Number(level));
      const required = getWinsNeededForNextLevel(level);
      if (required && Number(row.wins) >= required) {
        restoredLevel = Math.max(restoredLevel, Number(level) + 1);
      }
    }
    if (data.stats.length) {
      const level = String(restoredLevel);
      localStorage.setItem("challengeLevel", level);
      challengeData.selectedLeaderboardLevel = level;
      if (pageAiLevelSelect && (isStandaloneChallengePage || isRankedChallengeActive())) {
        pageAiLevelSelect.value = level;
      }
    }
    saveChallengeData();
    renderProfile();

    return data.stats;
  } catch (error) {
    console.error(
      "Guest Challenge load error:",
      error.message
    );

    return null;
  }
}

/* =========================
   GUEST SAVE HELPERS
========================= */

function getLastSyncedGuestStats(level) {
  const cleanLevel = normalizeLevel(level);

  const raw = localStorage.getItem(
    `gomokuChallengeSynced_${cleanLevel}`
  );

  if (!raw) return null;

  try {
    const saved = JSON.parse(raw);

    if (!saved || typeof saved !== "object") {
      return null;
    }

    const revision = Number(saved.revision);

    if (
      !Number.isSafeInteger(revision) ||
      revision < 0
    ) {
      return null;
    }

    return {
      points: Number(saved.points) || 0,
      wins: Number(saved.wins) || 0,
      losses: Number(saved.losses) || 0,
      streak: Number(saved.streak) || 0,
      bestStreak:
        Number(
          saved.best_streak ??
            saved.bestStreak
        ) || 0,
      revision
    };
  } catch (error) {
    console.warn(
      "Unable to read synced Challenge stats:",
      error.message
    );

    return null;
  }
}

/* =========================
   UNSYNCED / CONFLICT
========================= */

function getGuestChallengeUnsyncedChanges(level) {
  const cleanLevel = normalizeLevel(level);

  const syncedStats =
    getLastSyncedGuestStats(cleanLevel);

  if (!syncedStats) {
    return null;
  }

  const localStats =
    getStatsForLevel(cleanLevel);

  return {
    level: cleanLevel,
    baseRevision: syncedStats.revision,

    pointsDifference:
      localStats.points -
      syncedStats.points,

    winsDifference:
      localStats.wins -
      syncedStats.wins,

    lossesDifference:
      localStats.losses -
      syncedStats.losses,

    localStreak:
      localStats.streak,

    localBestStreak:
      localStats.bestStreak
  };
}

function inspectGuestChallengeConflict(
  level,
  serverStats
) {
  const cleanLevel = normalizeLevel(level);

  const synced =
    getLastSyncedGuestStats(cleanLevel);

  const changes =
    getGuestChallengeUnsyncedChanges(
      cleanLevel
    );

  if (!synced || !changes || !serverStats) {
    return null;
  }

  const serverWinsDifference =
    Number(serverStats.wins) -
    synced.wins;

  const serverLossesDifference =
    Number(serverStats.losses) -
    synced.losses;

  const differences = [
    serverWinsDifference,
    serverLossesDifference,
    changes.winsDifference,
    changes.lossesDifference
  ];

  // wins est désormais un solde de progression, pas un total historique.
  // Un delta négatif est valide; seuls les deltas de défaites sont monotones.
  if (!differences.every(Number.isSafeInteger) ||
      serverLossesDifference < 0 || changes.lossesDifference < 0) {
    return null;
  }

  const serverChanged = serverWinsDifference !== 0 || serverLossesDifference > 0;
  const localChanged = changes.winsDifference !== 0 || changes.lossesDifference > 0;
  return {
    level: cleanLevel,
    serverWinsDifference,
    serverLossesDifference,
    localWinsDifference: changes.winsDifference,
    localLossesDifference: changes.lossesDifference,
    concurrentChanges: serverChanged && localChanged
  };
}

async function saveGuestChallengeStats(level) {
  const cleanLevel = normalizeLevel(level);
  const epochAtStart = challengeResetEpoch;

  localStorage.setItem(
    `gomokuChallengePending_${cleanLevel}`,
    "1"
  );

  if (
    guestChallengeSavingLevels.has(
      cleanLevel
    )
  ) {
    guestChallengeSaveAgain.add(
      cleanLevel
    );

    return;
  }

  guestChallengeSavingLevels.add(
    cleanLevel
  );

  const controller = new AbortController();

  guestChallengeSaveControllers.set(
    cleanLevel,
    controller
  );

  try {
    const guestReady =
      window.gomokuGuestSessionReady;

    if (!guestReady) {
      return;
    }

    const guestId = await guestReady;

    if (
      !guestId ||
      epochAtStart !== challengeResetEpoch
    ) {
      return;
    }

    const stats =
      getStatsForLevel(cleanLevel);

    const response = await fetch(
      "/api/guest/challenge-stats",
      {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json"
        },
        signal: controller.signal,
        body: JSON.stringify({
          name:
            getStoredChallengePlayerName(),

          level:
            Number(cleanLevel),

          revision:
            Number(stats.revision) || 0,

          points:
            stats.points,

          wins:
            stats.wins,

          losses:
            stats.losses,

          streak:
            stats.streak,

          bestStreak:
            stats.bestStreak
        })
      }
    );

    if (epochAtStart !== challengeResetEpoch) {
      return;
    }

    const result = await response.json();

    if (epochAtStart !== challengeResetEpoch) {
      return;
    }

    if (response.status === 409) {
      if (result.serverStats) {
        localStorage.setItem(
          `gomokuChallengeConflict_${cleanLevel}`,
          JSON.stringify(
            result.serverStats
          )
        );
      }

      console.warn(
        "⚠️ Conflit PostgreSQL : statistiques locales conservées.",
        result.serverStats
      );

      const conflictInfo =
        inspectGuestChallengeConflict(
          cleanLevel,
          result.serverStats
        );

      if (
        conflictInfo?.concurrentChanges
      ) {
        console.warn(
          "⚠️ Modifications simultanées détectées.",
          conflictInfo
        );
      }

      if (result.serverStats) {
        const serverRevision = Number(
          result.serverStats.revision
        );

        if (
          Number.isSafeInteger(
            serverRevision
          ) &&
          serverRevision >= 0
        ) {
          const currentStats =
            getStatsForLevel(
              cleanLevel
            );

          currentStats.revision =
            serverRevision;

          saveChallengeData();

          guestChallengeSaveAgain.add(
            cleanLevel
          );

          console.log(
            "🔄 Nouvelle révision PostgreSQL récupérée. Nouvelle tentative:",
            serverRevision
          );
        }
      }

      return;
    }

    if (!response.ok || !result.success) {
      throw new Error(
        result.message ||
          "Unable to save Guest stats"
      );
    }

    if (result.stats) {
      localStorage.setItem(
        `gomokuChallengeSynced_${cleanLevel}`,
        JSON.stringify(result.stats)
      );
    }

    const serverRevision = Number(
      result.stats?.revision
    );

    if (
      Number.isSafeInteger(
        serverRevision
      ) &&
      serverRevision >= 0
    ) {
      const currentStats =
        getStatsForLevel(cleanLevel);

      currentStats.revision = Math.max(
        Number(currentStats.revision) || 0,
        serverRevision
      );

      saveChallengeData();
    }

    if (
      !guestChallengeSaveAgain.has(
        cleanLevel
      )
    ) {
      localStorage.removeItem(
        `gomokuChallengePending_${cleanLevel}`
      );
    }

    console.log(
      "✅ Guest Challenge stats saved:",
      cleanLevel
    );

    await fetchChallengeLeaderboardFromServer(
      cleanLevel
    );
  } catch (error) {
    if (
      error?.name === "AbortError" ||
      epochAtStart !== challengeResetEpoch
    ) {
      localStorage.removeItem(
        `gomokuChallengePending_${cleanLevel}`
      );

      console.log(
        "♻️ Old Challenge save cancelled after reset:",
        cleanLevel
      );

      return;
    }

    localStorage.setItem(
      `gomokuChallengePending_${cleanLevel}`,
      "1"
    );

    console.error(
      "❌ Guest Challenge save error:",
      error.message
    );
  } finally {
    const activeController =
      guestChallengeSaveControllers.get(
        cleanLevel
      );

    if (activeController === controller) {
      guestChallengeSaveControllers.delete(
        cleanLevel
      );
    }

    guestChallengeSavingLevels.delete(
      cleanLevel
    );

    if (
      epochAtStart === challengeResetEpoch &&
      guestChallengeSaveAgain.has(
        cleanLevel
      )
    ) {
      guestChallengeSaveAgain.delete(
        cleanLevel
      );

      saveGuestChallengeStats(
        cleanLevel
      );
    }
  }
}

async function retryPendingGuestChallengeSaves() {
  for (const level of VALID_LEVELS) {
    const pending = localStorage.getItem(
      `gomokuChallengePending_${level}`
    );

    if (pending === "1") {
      console.log(
        "🔄 Retry Guest Challenge save:",
        level
      );

      await saveGuestChallengeStats(
        level
      );
    }
  }
}

window.addEventListener(
  "online",
  async () => {
    console.log(
      "🌐 Internet connection restored"
    );

    await retryPendingGuestChallengeSaves();
    await fetchAllLeaderboardsFromServer();
  }
);

/* =========================
   PROFILE / PROGRESSION
========================= */

function updateAvatar() {
  if (!challengeAvatar) return;

  const firstLetter =
    challengeData.playerName
      ?.trim()
      ?.charAt(0)
      ?.toUpperCase() || "P";

  challengeAvatar.textContent =
    firstLetter;
}

function getLevelFromPoints(points) {
  if (points < 900) return "Beginner";
  if (points < 1100) return "Rookie";
  if (points < 1300) return "Intermediate";
  if (points < 1500) return "Advanced";
  if (points < 1800) return "Expert";
  return "Master 🔥";
}

function getLevelRange(points) {
  if (points < 900) {
    return { min: 0, max: 900 };
  }

  if (points < 1100) {
    return { min: 900, max: 1100 };
  }

  if (points < 1300) {
    return { min: 1100, max: 1300 };
  }

  if (points < 1500) {
    return { min: 1300, max: 1500 };
  }

  if (points < 1800) {
    return { min: 1500, max: 1800 };
  }

  return { min: 1800, max: 2200 };
}

function getProgressPercent(points) {
  const range = getLevelRange(points);
  const current = points - range.min;
  const total = range.max - range.min;

  return total <= 0
    ? 0
    : Math.max(
        0,
        Math.min(
          100,
          Math.round(
            (current / total) * 100
          )
        )
      );
}

function addHistory(
  title,
  details,
  level = getCurrentChallengeLevel()
) {
  challengeData.history.push({
    title,
    details,
    level: normalizeLevel(level),
    date: Date.now()
  });

  if (challengeData.history.length > 20) {
    challengeData.history.shift();
  }
}

function getAiBonus(aiLevel) {
  const levelNum =
    parseInt(aiLevel, 10) || 1;

  if (levelNum === 1) return 0;
  if (levelNum === 2) return 5;
  if (levelNum === 3) return 10;
  if (levelNum === 4) return 15;
  if (levelNum >= 5) return 20;

  return 0;
}

const CHALLENGE_WINS_TO_UNLOCK = {
  "1": 2,
  "2": 3,
  "3": 4,
  "4": 4
};

function getWinsNeededForNextLevel(level) {
  const cleanLevel = normalizeLevel(level);

  if (cleanLevel === "5") {
    return null;
  }

  return (
    CHALLENGE_WINS_TO_UNLOCK[
      cleanLevel
    ] || null
  );
}

// La barre représente le déblocage du prochain niveau IA, pas le rang en points.
function getChallengeUnlockProgress(level, wins) {
  const cleanLevel = normalizeLevel(level);
  if (cleanLevel === "5") return 100;
  const required = getWinsNeededForNextLevel(cleanLevel);
  if (!required) return 0;
  return Math.max(0, Math.min(100,
    Math.round((Number(wins || 0) / required) * 100)
  ));
}

function checkChallengeLevelUp(level) {
  const cleanLevel = normalizeLevel(level);

  if (cleanLevel === "5") {
    return {
      leveledUp: false,
      maxLevel: true,
      level: "5"
    };
  }

  const stats =
    getStatsForLevel(cleanLevel);

  const winsNeeded =
    getWinsNeededForNextLevel(
      cleanLevel
    );

  if (
    !winsNeeded ||
    stats.wins < winsNeeded
  ) {
    return {
      leveledUp: false,
      maxLevel: false,
      level: cleanLevel,
      wins: stats.wins,
      winsNeeded
    };
  }

  const nextLevel = String(
    Number(cleanLevel) + 1
  );

  localStorage.setItem(
    "challengeLevel",
    nextLevel
  );

  challengeData.selectedLeaderboardLevel =
    nextLevel;

  if (pageAiLevelSelect) {
    pageAiLevelSelect.value =
      nextLevel;
  }

  saveChallengeData();

  return {
    leveledUp: true,
    maxLevel: nextLevel === "5",
    previousLevel: cleanLevel,
    level: nextLevel
  };
}

/* =========================
   PLAYER NAME
========================= */

function hydratePlayerNameIntoInput() {
  if (!pagePlayerNameInput) return;

  const storedName =
    getStoredChallengePlayerName();

  pagePlayerNameInput.value =
    storedName !== "Player"
      ? storedName
      : "";
}

function updateLocalLeaderboardName(
  oldName,
  newName
) {
  const oldClean = String(
    oldName || ""
  ).trim();

  const newClean = String(
    newName || ""
  ).trim();

  if (!newClean) return;

  VALID_LEVELS.forEach((level) => {
    const board = Array.isArray(
      challengeData.leaderboards[level]
    )
      ? [...challengeData.leaderboards[level]]
      : [];

    challengeData.leaderboards[level] =
      board.map((player) => {
        if (
          window.gomokuGuestId &&
          player &&
          String(player.playerId || "") === String(window.gomokuGuestId)
        ) {
          return {
            ...player,
            name: newClean
          };
        }

        return player;
      });
  });
}

function updateCurrentPlayerInLocalLeaderboard(
  level = getCurrentChallengeLevel()
) {
  const cleanLevel = normalizeLevel(level);
  const name = String(
    challengeData.playerName || ""
  ).trim();

  if (!name || name === "Player") {
    return;
  }

  const stats =
    getStatsForLevel(cleanLevel);

  const board = Array.isArray(
    challengeData.leaderboards[cleanLevel]
  )
    ? [...challengeData.leaderboards[cleanLevel]]
    : [];

  const playerId =
    getChallengeServerPlayerId();

  if (!window.gomokuGuestId) return;
  const existingIndex = board.findIndex(
    player => player && String(player.playerId || "") === playerId
  );

  const playerData = {
    playerId,
    name,
    points: stats.points || 0,
    online: true,
    level: cleanLevel
  };

  if (existingIndex >= 0) {
    board[existingIndex] = {
      ...board[existingIndex],
      ...playerData
    };
  } else {
    board.push(playerData);
  }

  challengeData.leaderboards[cleanLevel] =
    board;
}

/* =========================
   RENDER
========================= */

function renderProfile() {
  updateAvatar();

  const hasRealPlayer =
    challengeData.playerName &&
    challengeData.playerName.trim() &&
    challengeData.playerName !== "Player";

  const stats = getCurrentStats();

  const displayPoints =
    hasRealPlayer ? stats.points : 0;

  const displayLevel =
    hasRealPlayer
      ? getLevelFromPoints(stats.points)
      : "Beginner";

  const displayWins =
    hasRealPlayer ? stats.wins : 0;

  const displayLosses =
    hasRealPlayer ? stats.losses : 0;

  const displayStreak =
    hasRealPlayer ? stats.streak : 0;

  const displayBestStreak =
    hasRealPlayer
      ? stats.bestStreak
      : 0;

  const displayProgress =
    hasRealPlayer
      ? getChallengeUnlockProgress(getCurrentChallengeLevel(), stats.wins)
      : 0;

  if (challengePlayerName) {
    challengePlayerName.textContent =
      hasRealPlayer
        ? challengeData.playerName
        : "Player";
  }

  if (challengePlayerStatus) {
    challengePlayerStatus.innerHTML =
      hasRealPlayer && challengeData.online
        ? `<span class="dot green"></span> Online`
        : `<span class="dot red"></span> Offline`;
  }

  if (playerPointsEl) {
    playerPointsEl.textContent =
      displayPoints;
  }

  if (playerLevelEl) {
    playerLevelEl.textContent =
      displayLevel;
  }

  if (playerWinsEl) {
    playerWinsEl.textContent =
      displayWins;
  }

  if (playerLossesEl) {
    playerLossesEl.textContent =
      displayLosses;
  }

  if (playerStreakEl) {
    playerStreakEl.textContent =
      displayStreak;
  }

  if (playerBestStreakEl) {
    playerBestStreakEl.textContent =
      displayBestStreak;
  }

  if (progressPercentEl) {
    progressPercentEl.textContent =
      `${displayProgress}%`;
  }

  if (progressFillEl) {
    progressFillEl.style.width =
      `${displayProgress}%`;
  }
}

function ensureLeaderboardTabs() {
  const container =
    document.getElementById(
      "leaderboardLevelTabs"
    );

  if (!container) {
    return;
  }

  container.innerHTML = "";
  container.style.display = "none";
}

function renderLeaderboard() {
  if (!leaderboardList) {
    return;
  }

  leaderboardList.innerHTML = "";

  /*
   * GLOBAL LEADERBOARD
   *   *
   * Un seul joueur par ligne,
   * même s'il possède des statistiques
   * dans plusieurs niveaux.
   */
  const globalPlayers = new Map();

  VALID_LEVELS.forEach((level) => {
    const players = Array.isArray(
      challengeData.leaderboards[level]
    )
      ? challengeData.leaderboards[level]
      : [];

    players.forEach((player) => {
      if (
        !player ||
        !player.name ||
        !String(player.name).trim() ||
        player.name === "Player"
      ) {
        return;
      }

      /*
       * Utiliser playerId en priorité.
       * Si absent, utiliser le nom.
       */
      const key =
        player.playerId
          ? `id:${player.playerId}`
          : `name:${String(player.name)
              .trim()
              .toLowerCase()}`;

      const existing =
        globalPlayers.get(key);

      const playerLevel =
        Number(level) || 1;

      const playerPoints =
        Number(player.points) || 0;

      if (!existing) {
        globalPlayers.set(key, {
          playerId:
            player.playerId || null,

          name:
            player.name,

          /*
           * Les points du classement global
           * sont additionnés entre les niveaux.
           */
          points:
            playerPoints,

          /*
           * Afficher le niveau le plus élevé
           * atteint par le joueur.
           */
          level:
            playerLevel,

          online:
            !!player.online
        });

        return;
      }

      /*
       * Même joueur trouvé dans un autre niveau :
       * ne PAS créer une deuxième ligne.
       */
      existing.points +=
        playerPoints;

      existing.level =
        Math.max(
          Number(existing.level) || 1,
          playerLevel
        );

      /*
       * Si le joueur est connecté dans
       * au moins un niveau, il est Online.
       */
      existing.online =
        existing.online ||
        !!player.online;

      /*
       * Garder le nom le plus récent.
       */
      if (player.name) {
        existing.name =
          player.name;
      }
    });
  });

  const sorted =
    [...globalPlayers.values()]
      .sort((a, b) => {
        if (
          b.points !==
          a.points
        ) {
          return (
            b.points -
            a.points
          );
        }

        /*
         * En cas d'égalité de points,
         * le niveau le plus élevé passe devant.
         */
        return (
          Number(b.level) -
          Number(a.level)
        );
      });

  if (!sorted.length) {
    leaderboardList.innerHTML =
      `<div class="empty-text">
        No players yet in the Global Leaderboard
      </div>`;

    return;
  }

  sorted.forEach(
    (player, index) => {
      const item =
        document.createElement(
          "div"
        );

      item.className =
        "leaderboard-item";

      const podiumIcons = ["👑", "🥈", "🥉"];
      const podiumRank = index + 1;
      if (podiumRank <= 3) {
        item.classList.add(`lb-podium-${podiumRank}`);
      }

      item.innerHTML = `
        <div class="lb-left">
          <div class="rank-badge" aria-label="Rank ${podiumRank}">
            ${podiumRank <= 3
              ? `<span class="lb-podium-icon" aria-hidden="true">${podiumIcons[index]}</span><span class="lb-podium-number">${podiumRank}</span>`
              : podiumRank}
          </div>

          <div>
            <div class="lb-name">
              
            </div>

            <div class="lb-sub">
              <span class="dot ${
                player.online
                  ? "green"
                  : "red"
              }"></span>

              ${
                player.online
                  ? "Online"
                  : "Offline"
              }
              • Level ${player.level}
            </div>
          </div>
        </div>

        <div class="lb-points">
          ${player.points} pts
        </div>
      `;

      item.querySelector(".lb-name").textContent = String(player.name);

      leaderboardList.appendChild(
        item
      );
    }
  );
}

function renderHistory() {
  if (!historyList) return;

  historyList.innerHTML = "";

  if (!challengeData.history.length) {
    historyList.innerHTML =
      `<div class="empty-text">No challenge history yet</div>`;

    return;
  }

  challengeData.history
    .slice()
    .reverse()
    .forEach((entry) => {
      const item =
        document.createElement("div");

      item.className =
        "history-item";

      item.innerHTML = `
        <strong>${entry.title}</strong>
        <span>${entry.details}</span>
      `;

      historyList.appendChild(item);
    });
}

function renderAll() {
  renderProfile();
  renderLeaderboard();
  renderHistory();
  ensureLeaderboardTabs();

  updateRankedChallengeRestartVisibility();

  saveChallengeData();
}

/* =========================
   CHALLENGE MOTIVATION
========================= */

function getGlobalChallengeRanking() {
  const globalPlayers = new Map();

  VALID_LEVELS.forEach((level) => {
    const players = Array.isArray(
      challengeData.leaderboards[level]
    )
      ? challengeData.leaderboards[level]
      : [];

    players.forEach((player) => {
      if (
        !player ||
        !player.name ||
        !String(player.name).trim() ||
        player.name === "Player"
      ) {
        return;
      }

      const cleanName =
        String(player.name).trim();

      const playerId =
        String(
          player.playerId || ""
        ).trim();

      /*
       * Utiliser l'identité serveur si possible.
       */
      const key = playerId
        ? `id:${playerId}`
        : `name:${cleanName.toLowerCase()}`;

      const existing =
        globalPlayers.get(key);

      const points =
        Number(player.points) || 0;

      const playerLevel =
        Number(level) || 1;

      if (!existing) {
        globalPlayers.set(key, {
          playerId:
            playerId || null,

          name:
            cleanName,

          points,

          level:
            playerLevel,

          online:
            !!player.online
        });

        return;
      }

      /*
       * Points globaux =
       * addition des points des niveaux.
       */
      existing.points += points;

      /*
       * Afficher le niveau le plus élevé.
       */
      existing.level =
        Math.max(
          Number(existing.level) || 1,
          playerLevel
        );

      existing.online =
        existing.online ||
        !!player.online;
    });
  });

  return [...globalPlayers.values()]
    .sort((a, b) => {
      if (b.points !== a.points) {
        return b.points - a.points;
      }

      return (
        Number(b.level) -
        Number(a.level)
      );
    });
}

function getChallengeVictoryMotivation(
  pointsWon
) {
  const ranking = getGlobalChallengeRanking();
  const ownId = String(window.gomokuGuestId || "");
  const own = ranking.find(player => player.playerId === ownId);
  if (own) {
    own.points = VALID_LEVELS.reduce((sum, level) => sum + (Number(getStatsForLevel(level).points) || 0), 0);
    ranking.sort((a, b) => b.points - a.points || Number(b.level) - Number(a.level));
  }

  const serverPlayerId = String(window.gomokuGuestId || "").trim();
  const currentIndex = serverPlayerId ? ranking.findIndex(
    player => String(player.playerId || "") === serverPlayerId
  ) : -1;

  /*
   * Le classement n'est peut-être
   * pas encore synchronisé.
   */
  if (currentIndex < 0) {
    return {
      emoji: "🔥",
      message:
        "Great win! Keep climbing the leaderboard!"
    };
  }

  const currentPlayer =
    ranking[currentIndex];

  /*
   * Déjà premier.
   */
  if (currentIndex === 0) {
    return {
      emoji: "👑",
      message:
        "You're #1! Keep going to defend your top spot!"
    };
  }

  const playerAhead =
    ranking[currentIndex - 1];

  /*
   * +1 car il faut réellement dépasser,
   * pas seulement égaler.
   */
  const pointsNeeded =
    Math.max(
      1,
      playerAhead.points -
        currentPlayer.points +
        1
    );

  const safePointsWon =
    Math.max(
      1,
      Number(pointsWon) || 20
    );

  const winsNeeded =
    Math.max(
      1,
      Math.ceil(
        pointsNeeded /
          safePointsWon
      )
    );

  if (winsNeeded === 1) {
    return {
      emoji: "⚡",
      message:
        `Just one more win like this to pass ${playerAhead.name}!`
    };
  }

  return {
    emoji: "🔥",
    message:
      `Only ${winsNeeded} more wins like this to pass ${playerAhead.name}!`
  };
}

function openLeaderboardTemporarily(token) {
  if (token !== challengeResultToken || !isRankedChallengeActive()) return;
  if (!leaderboardList) {
    console.warn(
      "Leaderboard list not found."
    );
    return;
  }

  /*
   * Trouver automatiquement la carte
   * qui contient le titre du leaderboard.
   */
  let leaderboardCard =
    leaderboardList;

  let current =
    leaderboardList.parentElement;

  let attempts = 0;

  while (
    current &&
    attempts < 5
  ) {
    if (
      String(
        current.textContent || ""
      ).includes(
        "Challenge Leaderboard"
      )
    ) {
      leaderboardCard =
        current;
      break;
    }

    current =
      current.parentElement;

    attempts += 1;
  }

  /*
   * Sauvegarder l'état actuel
   * pour pouvoir le restaurer.
   */
  const oldCardStyle =
    leaderboardCard.getAttribute(
      "style"
    );

  const oldListStyle =
    leaderboardList.getAttribute(
      "style"
    );

  const oldCardHidden =
    leaderboardCard.hidden;

  const oldListHidden =
    leaderboardList.hidden;

  /*
   * Forcer temporairement
   * l'affichage du leaderboard.
   */
  leaderboardCard.hidden = false;
  leaderboardList.hidden = false;

  leaderboardCard.style.setProperty(
    "display",
    "block",
    "important"
  );

  leaderboardCard.style.setProperty(
    "visibility",
    "visible",
    "important"
  );

  leaderboardCard.style.setProperty(
    "opacity",
    "1",
    "important"
  );

  leaderboardCard.style.setProperty(
    "max-height",
    "none",
    "important"
  );

  leaderboardCard.style.setProperty(
    "overflow",
    "visible",
    "important"
  );

  leaderboardList.style.setProperty(
    "display",
    "block",
    "important"
  );

  const wasOpen = leaderboardCard.classList.contains("open");
  leaderboardCard.classList.add(
    "open"
  );

  /*
   * Aller automatiquement
   * vers le leaderboard.
   */
  challengeResultScrollTimer = setTimeout(() => {
    if (token !== challengeResultToken) return;
    leaderboardCard.scrollIntoView({
      behavior: "smooth",
      block: "center"
    });
  }, 200);

  clearTimeout(
    window.__challengeLeaderboardCloseTimer
  );

  /*
   * Restaurer son état après 5 secondes.
   */
  challengeResultRestore = () => {
      if (!wasOpen) leaderboardCard.classList.remove("open");

      leaderboardCard.hidden =
        oldCardHidden;

      leaderboardList.hidden =
        oldListHidden;

      if (oldCardStyle === null) {
        leaderboardCard.removeAttribute(
          "style"
        );
      } else {
        leaderboardCard.setAttribute(
          "style",
          oldCardStyle
        );
      }

      if (oldListStyle === null) {
        leaderboardList.removeAttribute(
          "style"
        );
      } else {
        leaderboardList.setAttribute(
          "style",
          oldListStyle
        );
      }
    };
  window.__challengeLeaderboardCloseTimer = setTimeout(() => {
    if (token !== challengeResultToken) return;
    const restore = challengeResultRestore;
    challengeResultRestore = null;
    if (restore) restore();
  }, 5000);
}

function showChallengeLevelUpNotice(newLevel) {
  const oldNotice =
    document.getElementById(
      "challengeLevelUpNotice"
    );

  if (oldNotice) {
    oldNotice.remove();
  }

  const notice =
    document.createElement("div");

  notice.id =
    "challengeLevelUpNotice";

  notice.innerHTML = `
    🏆 Level ${newLevel} Unlocked! 🚀
    <br>
    <span style="
      font-size:14px;
      font-weight:500;
    ">
      The AI is getting tougher.
    </span>
  `;

  Object.assign(
    notice.style,
    {
      position: "fixed",
      left: "50%",
      top: "20px",
      transform: "translateX(-50%)",
      zIndex: "99999",
      width: "90%",
      maxWidth: "420px",
      padding: "14px 18px",
      borderRadius: "14px",
      background: "rgba(17,24,39,0.96)",
      color: "#ffffff",
      fontSize: "17px",
      fontWeight: "700",
      textAlign: "center",
      boxShadow:
        "0 8px 30px rgba(0,0,0,0.30)"
    }
  );

  document.body.appendChild(
    notice
  );

  setTimeout(() => {
    if (notice.isConnected) {
      notice.remove();
    }
  }, 2500);
}

// Presentation only: never modifies match statistics.
var challengeResultToken = 0;
var challengeResultTimer = null;
var challengeResultScrollTimer = null;
var challengeResultRestore = null;
var challengeResultAudio = null;
var challengeResultNotes = [];
var challengeSoundBuffers = new Map();
var challengeSoundLoads = new Map();
const challengeSoundNames = ["victory", "defeat", "level-up", "winning-streak", "champion"];
function loadChallengeSound(name) {
  const ctx = challengeResultAudio;
  if (!ctx || challengeSoundLoads.has(name)) return;
  const task = fetch(`/sounds/${name}.mp3`)
    .then(response => { if (!response.ok) throw new Error("Sound unavailable"); return response.arrayBuffer(); })
    .then(data => ctx.decodeAudioData(data))
    .then(buffer => challengeSoundBuffers.set(name, buffer))
    .catch(() => { challengeSoundLoads.delete(name); });
  challengeSoundLoads.set(name, task);
}

function cancelChallengeResultPresentation() {
  challengeResultToken++;
  clearTimeout(challengeResultTimer);
  clearTimeout(challengeResultScrollTimer);
  clearTimeout(window.__challengeLeaderboardCloseTimer);
  if (challengeResultRestore) {
    const restore = challengeResultRestore;
    challengeResultRestore = null;
    restore();
  }
  document.getElementById("challengeMotivationToast")?.remove();
  for (const note of challengeResultNotes || []) {
    try { note.stop(); } catch (_) {}
  }
  challengeResultNotes = [];
}

// Unlock sound on a real player gesture (required on many mobile browsers).
function unlockChallengeResultAudio() {
  if (!isRankedChallengeActive()) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!challengeResultAudio) challengeResultAudio = new AudioContextClass();
    if (challengeResultAudio.state !== "running" && challengeResultAudio.state !== "closed") {
      challengeResultAudio.resume().catch(() => {});
    }
    challengeSoundNames.forEach(loadChallengeSound);
  } catch (_) {}
}
document.addEventListener("pointerdown", unlockChallengeResultAudio, true);
document.addEventListener("keydown", unlockChallengeResultAudio, true);
pageResetButton?.addEventListener("click", cancelChallengeResultPresentation, true);

function playChallengeResultSound(won, cue, token) {
  const ctx = challengeResultAudio;
  if (!ctx) return;
  const play = () => {
    if (token !== challengeResultToken || !isRankedChallengeActive() || ctx.state !== "running" || !document.getElementById("challengeMotivationToast")) return;
    const buffer = challengeSoundBuffers.get(cue);
    if (!buffer) { playChallengeFallbackSound(won); return; }
    try {
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = 0.38;
      source.connect(gain); gain.connect(ctx.destination);
      challengeResultNotes.push(source);
      source.onended = () => { source.disconnect(); gain.disconnect(); challengeResultNotes = challengeResultNotes.filter(note => note !== source); };
      source.start();
    } catch (_) { playChallengeFallbackSound(won); }
  };
  if (ctx.state === "running") play();
  else if (ctx.state !== "closed") ctx.resume().then(play).catch(() => {});
}

function playChallengeFallbackSound(won) {
  try {
    const ctx = challengeResultAudio;
    if (!ctx || ctx.state !== "running") return;
    const notes = won ? [523.25, 659.25, 783.99, 1046.5] : [392, 329.63, 440];
    notes.forEach((frequency, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime + i * 0.15;
      osc.type = "sine";
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.055, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.23);
      osc.connect(gain);
      gain.connect(ctx.destination);
      challengeResultNotes.push(osc);
      osc.onended = () => { osc.disconnect(); gain.disconnect(); challengeResultNotes = challengeResultNotes.filter(note => note !== osc); };
      osc.start(t);
      osc.stop(t + 0.25);
    });
  } catch (_) { /* Audio must never block the game. */ }
}

async function showChallengeMotivation(points, won = true, unlocked = null, streak = 0, newFirst = false, progress = null) {
  cancelChallengeResultPresentation();
  const token = challengeResultToken;
  const motivation = won ? getChallengeVictoryMotivation(points) : null;
  const ad = window.__gomokuInterstitialPromise;
  if (ad && typeof ad.then === "function") {
    try { await ad; } catch (_) {}
  }
  if (token !== challengeResultToken || !isRankedChallengeActive()) return;
  const toast = document.createElement("div");
  toast.id = "challengeMotivationToast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  const accent = won ? "#facc15" : "#fdba74";
  Object.assign(toast.style, {
    position: "fixed", left: "50%", top: "80px",
    transform: "translateX(-50%)", zIndex: "99999",
    width: "max-content", maxWidth: "90vw", boxSizing: "border-box",
    padding: "14px 20px", borderRadius: "14px",
    background: "rgba(17,24,39,0.97)", color: "#fff",
    textAlign: "center", pointerEvents: "none",
    border: `1px solid ${accent}`, boxShadow: "0 8px 30px rgba(0,0,0,.25)"
  });
  const title = document.createElement("div");
  title.textContent = won ? "🏆 VICTORY!" : "💪 NEVER GIVE UP!";
  Object.assign(title.style, {color: accent, fontSize: "22px", fontWeight: "800"});
  const delta = document.createElement("div");
  delta.textContent = `${points > 0 ? (won ? "+" : "−") : ""}${points} POINTS`;
  Object.assign(delta.style, {color: won ? "#4ade80" : "#fca5a5", fontSize: "19px", fontWeight: "700", marginTop: "5px"});
  const message = document.createElement("div");
  const encouragements = ["Every defeat is a chance to learn.", "Keep practicing. Your next victory awaits!", "Stay focused. A new game is a fresh start."];
  message.textContent = won ? `${motivation.emoji} ${motivation.message}` : encouragements[Math.floor(Math.random() * encouragements.length)];
  Object.assign(message.style, {fontSize: "14px", marginTop: "7px", overflowWrap: "anywhere"});
  toast.append(title, delta);
  if (progress) {
    const { level, wins, required, winDelta } = progress;
    const summary = document.createElement("div");
    summary.textContent = `Level ${level} • ${winDelta > 0 ? "+1 victory" : winDelta < 0 ? "−1 victory" : "No victory removed"}`;
    Object.assign(summary.style, {fontSize: "14px", fontWeight: "700", marginTop: "8px"});
    toast.appendChild(summary);
    const remaining = document.createElement("div");
    Object.assign(remaining.style, {fontSize: "15px", fontWeight: "700", marginTop: "7px"});
    if (required !== null) {
      const left = Math.max(0, required - wins);
      const count = document.createElement("div");
      count.textContent = `${Math.min(wins, required)}/${required} victories`;
      Object.assign(count.style, {fontSize: "13px", marginTop: "7px"});
      const track = document.createElement("div");
      Object.assign(track.style, {height: "8px", background: "#374151", borderRadius: "8px", overflow: "hidden", marginTop: "5px"});
      const fill = document.createElement("div");
      Object.assign(fill.style, {height: "100%", width: `${getChallengeUnlockProgress(level, wins)}%`, background: won ? "#4ade80" : "#fdba74"});
      track.appendChild(fill);
      toast.append(count, track);
      remaining.textContent = left === 0 ? "Level completed!" : `${left} more ${left === 1 ? "victory" : "victories"} to unlock Level ${Number(level) + 1}!`;
    } else {
      remaining.textContent = `Maximum level reached • ${wins} progression ${wins === 1 ? "victory" : "victories"}`;
    }
    toast.appendChild(remaining);
  }
  toast.appendChild(message);
  if (unlocked) {
    const level = document.createElement("div");
    level.textContent = `🚀 Level ${unlocked} Unlocked!`;
    Object.assign(level.style, {color: "#93c5fd", fontWeight: "700", marginTop: "7px"});
    toast.appendChild(level);
  }
  document.body.appendChild(toast);
  if (!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches && toast.animate) {
    toast.animate([{opacity: .3, transform: "translate(-50%, -8px)"}, {opacity: 1, transform: "translate(-50%, 0)"}], {duration: 350, fill: "both"});
    title.animate([{textShadow: `0 0 2px ${accent}`}, {textShadow: `0 0 16px ${accent}`}, {textShadow: `0 0 2px ${accent}`}], {duration: 2000, iterations: 5});
  }
  const cue = !won ? "defeat" : unlocked ? "level-up" : newFirst ? "champion" : [3, 5, 10].includes(streak) ? "winning-streak" : "victory";
  if (won && !unlocked && (newFirst || [3, 5, 10].includes(streak))) {
    const achievement = document.createElement("div");
    achievement.textContent = newFirst ? "👑 #1 in the current leaderboard!" : `🔥 ${streak} wins in a row!`;
    Object.assign(achievement.style, { color: accent, fontWeight: "700", marginTop: "7px" });
    toast.appendChild(achievement);
  }
  playChallengeResultSound(won, cue, token);
  challengeResultTimer = setTimeout(() => {
    if (token !== challengeResultToken || !isRankedChallengeActive()) return;
    toast.remove();
    openLeaderboardTemporarily(token);
  }, 10000);
}

/* =========================
   LEADERBOARD SERVER SYNC
========================= */

async function fetchChallengeLeaderboardFromServer(
  level = getSelectedLeaderboardLevel()
) {
  const epochAtStart = challengeResetEpoch;

  try {
    const cleanLevel = normalizeLevel(level);

    const res = await fetch(
      `/api/challenge/leaderboard?level=${cleanLevel}`,
      {
        cache: "no-store"
      }
    );

    if (epochAtStart !== challengeResetEpoch) {
      return;
    }

    const data = await res.json();

    if (
      !data.success ||
      !Array.isArray(data.leaderboard)
    ) {
      return;
    }

    challengeData.leaderboards[cleanLevel] =
      data.leaderboard.map((player) => ({
        playerId: player.playerId,
        name: player.name,
        points: Number(player.points) || 0,
        online: !!player.online,
        level: cleanLevel
      }));

    saveChallengeData();
    renderLeaderboard();
  } catch (error) {
    console.error(
      "Failed to fetch challenge leaderboard:",
      error
    );
  }
}

async function fetchAllLeaderboardsFromServer() {
  const epochAtStart = challengeResetEpoch;

  try {
    const res = await fetch(
      "/api/challenge/leaderboards",
      {
        cache: "no-store"
      }
    );

    if (epochAtStart !== challengeResetEpoch) {
      return;
    }

    const data = await res.json();

    if (
      !data.success ||
      !data.leaderboards
    ) {
      return;
    }

    VALID_LEVELS.forEach((level) => {
      const serverBoard = Array.isArray(
        data.leaderboards[level]
      )
        ? data.leaderboards[level]
        : [];

      challengeData.leaderboards[level] =
        serverBoard.map((player) => ({
          playerId: player.playerId,
          name: player.name,
          points: Number(player.points) || 0,
          online: !!player.online,
          level
        }));
    });

    saveChallengeData();
    renderLeaderboard();
  } catch (error) {
    console.error(
      "Failed to fetch all challenge leaderboards:",
      error
    );
  }
}

async function syncCurrentPlayerToServer() {
  if (!isRankedChallengeActive()) {
    return;
  }

  try {
    const playerName = String(
      challengeData.playerName ||
        localStorage.getItem(
          "challengePlayerName"
        ) ||
        localStorage.getItem(
          "playerName"
        ) ||
        ""
    ).trim();

    if (
      !playerName ||
      playerName === "Player"
    ) {
      return;
    }

    const level =
      getCurrentChallengeLevel();

    const challengeSocket =
      getChallengeSocket();

    if (challengeSocket) {
      registerRankedPresence(challengeSocket, {
          name:
            playerName,
          level
        }
      );
    }

    await fetchChallengeLeaderboardFromServer(
      level
    );
  } catch (error) {
    console.error(
      "Failed to sync player to server:",
      error
    );
  }
}

function syncPointsToServer(
  level = getCurrentChallengeLevel()
) {
  if (!isRankedChallengeActive()) {
    return;
  }

  const challengeSocket =
    getChallengeSocket();

  const cleanLevel =
    normalizeLevel(level);

  if (
    challengeSocket &&
    challengeData.playerName &&
    challengeData.playerName.trim() &&
    challengeData.playerName !== "Player"
  ) {
    challengeSocket.emit(
      "updateChallengePoints",
      {
        level: cleanLevel
      }
    );
  }
}

/* =========================
   SOCKET LISTENERS
========================= */

function registerChallengeSocketListeners() {
  const challengeSocket =
    getChallengeSocket();

  if (!challengeSocket) return;

  if (
    window.__challengeLeaderboardListenerBound
  ) {
    return;
  }

  window.__challengeLeaderboardListenerBound =
    true;

  challengeSocket.on(
    "challengeLeaderboard",
    ({ level, leaderboard }) => {
      const cleanLevel =
        normalizeLevel(level);

      if (!Array.isArray(leaderboard)) {
        return;
      }

      challengeData.leaderboards[cleanLevel] =
        leaderboard.map((player) => ({
          playerId: player.playerId,
          name: player.name,
          points:
            Number(player.points) || 0,
          online: !!player.online,
          level: cleanLevel
        }));

      saveChallengeData();
      renderLeaderboard();
    }
  );

  challengeSocket.on(
    "challengeGlobalReset",
    async (payload = {}) => {
      console.log(
        "♻️ Global Challenge reset received",
        payload
      );

      await applyGlobalChallengeResetInPlace(
        payload,
        {
          refreshLeaderboards: true,
          reinitializeGuestSession: false
        }
      );
    }
  );

  challengeSocket.on(
    "connect",
    async () => {
      refreshRankedPresence();
      await checkGlobalChallengeReset();
      await fetchAllLeaderboardsFromServer();

      const name = String(
        challengeData.playerName || ""
      ).trim();

      if (
        isRankedChallengeActive() &&
        name &&
        name !== "Player"
      ) {
        registerRankedPresence(challengeSocket, {
            name,
            level:
              getCurrentChallengeLevel()
          }
        );
      }
    }
  );
}

/* =========================
   LEGACY LAST RESULT
========================= */

function applyLastChallengeResult() {
  // Les anciens résultats ne contiennent pas une couleur fiable.
  // Seul script.js transmet maintenant le résultat de la manche.
  localStorage.removeItem("challengeResult");
}

/* =========================
   WIN / LOSS
========================= */

function handleWin({
  aiStarted = false,
  onlineGame = false,
  fastWin = false,
  aiLevel = null
} = {}) {

  if (!isRankedChallengeActive()) {
    console.log(
      "🎮 Normal AI win • no Ranked Challenge points"
    );

    return;
  }

  const level =
    normalizeLevel(
      aiLevel ||
        getCurrentChallengeLevel()
    );

  const stats =
    getStatsForLevel(level);

  const rankingBeforeWin = getGlobalChallengeRanking();
  const rankPlayerId = getChallengeServerPlayerId();
  const wasFirst = rankingBeforeWin[0]?.playerId === rankPlayerId;
  let gain = 20;

  if (aiStarted) {
    gain += 10;
  }

  if (onlineGame) {
    gain += 10;
  }

  if (fastWin) {
    gain += 5;
  }

  gain += getAiBonus(level);

  stats.points += gain;
  stats.wins += 1;
  stats.streak += 1;

  if (
    stats.streak >
    stats.bestStreak
  ) {
    stats.bestStreak =
      stats.streak;
  }

  /*
   * Vérifier le déblocage APRÈS
   * avoir ajouté la victoire.
   */
  const levelProgress =
    checkChallengeLevelUp(level);

  addHistory(
    "✅ Victory",
    `+${gain} pts • Level ${level}${aiStarted ? " • AI started first" : ""}${onlineGame ? " • Online match" : ""}${fastWin ? " • Fast win" : ""}`,
    level
  );

  updateCurrentPlayerInLocalLeaderboard(
    level
  );

  saveChallengeData();
  renderAll();

  const rankingAfterWin = getGlobalChallengeRanking();
  const newFirst = !wasFirst && rankingBeforeWin.length > 0 && rankingAfterWin.length > 1 && rankingAfterWin[0]?.playerId === rankPlayerId;
  showChallengeMotivation(gain, true, levelProgress.leveledUp ? levelProgress.level : null, stats.streak, newFirst, { level, wins: stats.wins, required: getWinsNeededForNextLevel(level), winDelta: 1 });

  /*
   * Sauvegarder le niveau sur lequel
   * la victoire vient réellement d'être gagnée,
   * même si le niveau suivant vient d'être débloqué.
   */
  saveGuestChallengeStats(level);

  syncPointsToServer(level);

  if (levelProgress.leveledUp) {
    /*
     * Le nouveau niveau devient immédiatement
     * le niveau du prochain match.
     */
    const nextLevel =
      levelProgress.level;

    localStorage.setItem(
      "challengeLevel",
      nextLevel
    );

    challengeData.selectedLeaderboardLevel =
      nextLevel;

    if (pageAiLevelSelect) {
      pageAiLevelSelect.value =
        nextLevel;
    }

    saveChallengeData();

    const challengeSocket =
      getChallengeSocket();

    const name = String(
      challengeData.playerName || ""
    ).trim();

    if (
      challengeSocket &&
      name &&
      name !== "Player"
    ) {
      registerRankedPresence(challengeSocket, {

          name,

          level:
            nextLevel
        }
      );
    }

    // Level-up notice is included in the animated result message.

    return;
  }

  if (levelProgress.maxLevel) {
    return;
  }
}

function handleLoss({
  onlineGame = false,
  aiLevel = null
} = {}) {

  if (!isRankedChallengeActive()) {
    console.log(
      "🎮 Normal AI loss • no Ranked Challenge points"
    );

    return;
  }

  const level =
    normalizeLevel(
      aiLevel ||
        getCurrentChallengeLevel()
    );

  const stats =
    getStatsForLevel(level);

  let loss = 10;

  if (onlineGame) {
    loss = 15;
  }

  if (
    Number(level) >= 5
  ) {
    loss = 15;
  }

  const pointsBeforeLoss = stats.points;
  stats.points =
    Math.max(
      0,
      stats.points - loss
    );

  // Une défaite retire une victoire de progression, sans changer de niveau.
  const winsBeforeLoss = Number(stats.wins || 0);
  stats.wins = Math.max(0, winsBeforeLoss - 1);
  stats.losses += 1;
  stats.streak = 0;

  addHistory(
    "❌ Defeat",
    `-${loss} pts • Level ${level}${onlineGame ? " • Online match" : ""}`,
    level
  );

  updateCurrentPlayerInLocalLeaderboard(
    level
  );

  saveChallengeData();
  renderAll();

  showChallengeMotivation(pointsBeforeLoss - stats.points, false, null, 0, false, { level, wins: stats.wins, required: getWinsNeededForNextLevel(level), winDelta: stats.wins - winsBeforeLoss });

  saveGuestChallengeStats(level);

  syncPointsToServer(level);
}

/* =========================
   RANKED / PLAY VS AI STATE
========================= */

function isRankedChallengeActive() {
  /*
   * SOURCE UNIQUE DE VÉRITÉ.
   *
   * Le Mode select, l'URL et Play vs AI
   * ne décident plus directement du scoring.
   */
  return (
    window.__rankedChallengeActive === true
  );
}

function rememberNormalAiSettings() {
  window.__normalAiSettingsBeforeRanked = {
    level:
      pageAiLevelSelect
        ? String(
            pageAiLevelSelect.value || ""
          )
        : "",

    first:
      pageFirstPlayerSelect
        ? String(
            pageFirstPlayerSelect.value || ""
          )
        : ""
  };
}

function restoreNormalAiSettings() {
  const saved =
    window.__normalAiSettingsBeforeRanked;

  if (!saved) {
    return;
  }

  if (
    pageAiLevelSelect &&
    saved.level
  ) {
    pageAiLevelSelect.value =
      saved.level;
  }

  if (
    pageFirstPlayerSelect &&
    saved.first
  ) {
    pageFirstPlayerSelect.value =
      saved.first;
  }
}

function releaseRankedChallengeRestartControl() {
  if (!pageResetButton) {
    return;
  }

  /*
   * Ne retirer que le masquage qui a été
   * posé par challenge.js.
   *
   * Ainsi Play vs AI garde le contrôle
   * normal de son bouton Restart / Play Again.
   */
  if (
    pageResetButton.dataset
      .rankedChallengeHidden === "1"
  ) {
    pageResetButton.hidden = false;

    pageResetButton.removeAttribute(
      "aria-hidden"
    );

    if (
      pageResetButton.style
        .getPropertyValue("display") ===
        "none" &&
      pageResetButton.style
        .getPropertyPriority("display") ===
        "important"
    ) {
      pageResetButton.style.removeProperty(
        "display"
      );
    }

    delete pageResetButton.dataset
      .rankedChallengeHidden;
  }
}

function setRankedChallengeActive(active) {
  const enabled =
    active === true;

  window.__rankedChallengeActive =
    enabled;

  if (!enabled) {
    window.__rankedChallengeRoundFinished =
      false;

    resetRoundSyncFlag();

    localStorage.removeItem(
      "challengeResult"
    );

    releaseRankedChallengeRestartControl();
  }
}

function updateRankedChallengeRestartVisibility() {
  if (!pageResetButton) {
    return;
  }

  if (!isRankedChallengeActive()) {
    releaseRankedChallengeRestartControl();
    return;
  }

  const buttonText =
    String(pageResetButton.textContent || "")
      .trim()
      .toLowerCase();

  const isPlayAgain =
    buttonText.includes("play again");

  /*
   * En Ranked :
   * Play Again peut apparaître après la partie.
   * Restart reste toujours caché.
   */
  if (isPlayAgain) {
    pageResetButton.hidden = false;

    pageResetButton.removeAttribute(
      "aria-hidden"
    );

    pageResetButton.style.removeProperty(
      "display"
    );

    delete pageResetButton.dataset
      .rankedChallengeHidden;

    return;
  }

  pageResetButton.dataset
    .rankedChallengeHidden = "1";

  pageResetButton.hidden = true;

  pageResetButton.setAttribute(
    "aria-hidden",
    "true"
  );

  pageResetButton.style.setProperty(
    "display",
    "none",
    "important"
  );
}

/* =========================
   ROUND PROTECTION
========================= */

function resetRoundSyncFlag() {
  cancelChallengeResultPresentation();
  /*
   * false = aucun résultat n'a encore été
   * enregistré pour cette nouvelle partie.
   */
  window.__challengeRoundApplied =
    false;
}

function markChallengeRoundApplied() {
  window.__challengeRoundApplied =
    true;
}

function hasChallengeRoundBeenApplied() {
  return (
    window.__challengeRoundApplied ===
    true
  );
}

/* =========================
   START CHALLENGE
========================= */

function startChallenge() {
  const storedName = getStoredChallengePlayerName();
  const typedName = getTypedPageName() || (storedName !== "Player" ? storedName : "");
  if (typedName && pagePlayerNameInput) pagePlayerNameInput.value = typedName;

  if (!typedName) {
    alert(
      "Please enter your name first."
    );

    if (pagePlayerNameInput) {
      pagePlayerNameInput.focus();
    }

    return;
  }

  /*
   * Sauvegarder les réglages Play vs AI
   * avant d'entrer dans Ranked.
   */
  if (!isRankedChallengeActive()) {
    rememberNormalAiSettings();
  }

  const oldName =
    challengeData.playerName;

  localStorage.setItem(
    "challengePlayerName",
    typedName
  );

  localStorage.setItem(
    "playerName",
    typedName
  );

  challengeData.playerName =
    typedName;

  challengeData.online = true;

  /*
   * IMPORTANT :
   * utiliser le niveau réellement débloqué.
   */
  const unlockedLevel =
    getStoredChallengeAiLevel();

  localStorage.setItem(
    "challengeLevel",
    unlockedLevel
  );

  challengeData.selectedLeaderboardLevel =
    unlockedLevel;

  if (pageAiLevelSelect) {
    pageAiLevelSelect.value =
      unlockedLevel;

    pageAiLevelSelect.disabled =
      false;
  }

  const firstPlayer = getStoredChallengeFirstPlayer();
  if (pageFirstPlayerSelect) pageFirstPlayerSelect.value = firstPlayer;

  localStorage.setItem(
    "challengeFirstPlayer",
    firstPlayer
  );

  updateLocalLeaderboardName(
    oldName,
    typedName
  );

  updateCurrentPlayerInLocalLeaderboard(
    unlockedLevel
  );

  /*
   * Cette variable est importante :
   * elle permet de distinguer un Ranked Challenge
   * d'une simple partie contre l'IA.
   */
  setRankedChallengeActive(true);

  window.__rankedChallengeRoundFinished =
    false;

  /*
   * Nouvelle partie =
   * autoriser exactement UN résultat.
   */
  resetRoundSyncFlag();

  /*
   * Supprimer tout résultat ancien
   * avant de lancer la nouvelle partie.
   */
  localStorage.removeItem(
    "challengeResult"
  );

  renderAll();

  const challengeSocket =
    getChallengeSocket();

  if (challengeSocket) {
    registerRankedPresence(challengeSocket, {

        name:
          typedName,

        level:
          unlockedLevel
      }
    );
  }

  /*
   * PostgreSQL est la source réelle
   * pour les statistiques.
   */
  syncCurrentPlayerToServer();

  /*
 * Revalider le patch du résultat
 * au moment exact où Ranked démarre.
 */
patchChallengeGameSync();

bindRankedResultFallback();

  /*
   * Lancer/réinitialiser la grille.
   */
  if (
  typeof window.resetGame ===
  "function"
) {
  window.resetGame();
} else if (
  typeof resetGame ===
  "function"
) {
  resetGame();
}

/*
 * Après resetGame(), confirmer que
 * cette partie reste bien Ranked.
 */
setRankedChallengeActive(true);

window.__rankedChallengeRoundFinished =
  false;

resetRoundSyncFlag();

/*
 * Pendant une partie Ranked,
 * Restart doit rester caché.
 */
updateRankedChallengeRestartVisibility();

setTimeout(() => {
  if (isRankedChallengeActive()) {
    updateRankedChallengeRestartVisibility();
  }
}, 0);

setTimeout(() => {
  if (isRankedChallengeActive()) {
    updateRankedChallengeRestartVisibility();
  }
}, 300);
}

/* =========================
   SHOW WINNER PATCH
   ONE RESULT PER ROUND
========================= */

function patchChallengeGameSync() {
  // script.js applique lui-même le résultat à partir de winnerColor.
  // Ne pas intercepter showWinner() : cela évite toute double attribution.
}

function bindRankedResultFallback() {
  // Le texte affiché n'est jamais une source fiable de résultat.
  // Le MutationObserver du bouton Restart reste actif séparément.
}

/* =========================
   RESTART PATCH
========================= */

function patchChallengeRestart() {
  if (
    typeof window.resetGame !==
    "function"
  ) {
    return;
  }

  if (
    window.__challengeResetGamePatched
  ) {
    return;
  }

  window.__challengeResetGamePatched =
    true;

  const originalResetGame =
    window.resetGame;

  window.resetGame =
    function patchedChallengeResetGame() {
      /*
       * Play vs AI :
       * laisser resetGame() fonctionner
       * exactement comme avant.
       */
      if (!isRankedChallengeActive()) {
        return originalResetGame.apply(
          this,
          arguments
        );
      }

      /*
       * Ranked :
       * nouvelle manche, aucun ancien résultat
       * ne doit être recompté.
       */
      localStorage.removeItem(
        "challengeResult"
      );

      resetRoundSyncFlag();

      window.__rankedChallengeRoundFinished =
        false;

      const result =
        originalResetGame.apply(
          this,
          arguments
        );

      updateRankedChallengeRestartVisibility();

      return result;
    };
}

/* =========================
   PREPARE NEXT RANKED ROUND
========================= */

function prepareNextChallengeRound() {
  /*
   * Cette fonction appartient UNIQUEMENT
   * au Ranked Challenge.
   */
  if (!isRankedChallengeActive()) {
    return;
  }

  localStorage.removeItem(
    "challengeResult"
  );

  resetRoundSyncFlag();

  window.__rankedChallengeRoundFinished =
    false;

  const level =
    getStoredChallengeAiLevel();

  if (pageAiLevelSelect) {
    pageAiLevelSelect.value =
      level;
  }

  updateRankedChallengeRestartVisibility();

  console.log(
    "▶️ New Ranked Challenge round ready:",
    level
  );
}

/* =========================
   PAGE CONTROLS
========================= */

function bindChallengePageControls() {
  if (!isChallengePage) {
    return;
  }

  /*
   * Sur la page Challenge séparée,
   * il est normal d'hydrater les réglages Ranked.
   *
   * Sur la page intégrée, ne pas écraser
   * les réglages normaux de Play vs AI.
   */
  if (isStandaloneChallengePage) {
    hydratePlayerNameIntoInput();
  }

  renderAll();

  /*
   * IMPORTANT :
   * CAPTURE PHASE = Ranked est désactivé
   * AVANT que le bouton Play vs AI
   * n'exécute son propre resetGame().
   */
  if (!window.__playVsAiChallengeGuardBound) {
    window.__playVsAiChallengeGuardBound =
      true;

    document.addEventListener(
  "click",
  (event) => {

    if (!event.isTrusted) {
      return;
    }

    const button =
      event.target.closest("button");

    if (!button) {
      return;
    }

        const text =
          String(
            button.textContent || ""
          )
            .trim()
            .toLowerCase();

        if (
          text.includes("play vs ai")
        ) {
          setRankedChallengeActive(
            false
          );

          restoreNormalAiSettings();

          console.log(
            "🎮 Play vs AI • Ranked fully disabled"
          );
        }
      },
      true
    );
  }

  function saveFinalChallengeName() {
    if (
      !pagePlayerNameInput ||
      !isRankedChallengeActive()
    ) {
      return;
    }

    const name =
      pagePlayerNameInput.value.trim();

    const oldName =
      challengeData.playerName;

    if (name) {
      localStorage.setItem(
        "challengePlayerName",
        name
      );

      localStorage.setItem(
        "playerName",
        name
      );

      challengeData.playerName =
        name;

      challengeData.online =
        true;

      updateLocalLeaderboardName(
        oldName,
        name
      );

      updateCurrentPlayerInLocalLeaderboard(
        getCurrentChallengeLevel()
      );
    } else {
      localStorage.removeItem(
        "challengePlayerName"
      );

      challengeData.playerName =
        "Player";

      challengeData.online =
        false;
    }

    saveChallengeData();
    renderAll();

    const challengeSocket =
      getChallengeSocket();

    if (
      challengeSocket &&
      name &&
      name !== "Player"
    ) {
      registerRankedPresence(challengeSocket, {

          name,

          level:
            getCurrentChallengeLevel()
        }
      );
    }

    fetchChallengeLeaderboardFromServer(
      getCurrentChallengeLevel()
    );
  }

  /* =========================
     PLAYER NAME INPUT
  ========================= */

  if (pagePlayerNameInput) {
    pagePlayerNameInput.addEventListener(
      "input",
      () => {
        if (!isRankedChallengeActive()) {
          return;
        }

        const name =
          pagePlayerNameInput.value.trim();

        if (name) {
          challengeData.playerName =
            name;

          challengeData.online =
            true;
        } else {
          challengeData.playerName =
            "Player";

          challengeData.online =
            false;
        }

        updateAvatar();
        renderProfile();
      }
    );

    pagePlayerNameInput.addEventListener(
      "change",
      saveFinalChallengeName
    );

    pagePlayerNameInput.addEventListener(
      "blur",
      saveFinalChallengeName
    );

    pagePlayerNameInput.addEventListener(
      "keydown",
      (event) => {
        if (
          event.key === "Enter" &&
          isRankedChallengeActive()
        ) {
          saveFinalChallengeName();

          pagePlayerNameInput.blur();
        }
      }
    );
  }

  /* =========================
     AI LEVEL
  ========================= */

  if (pageAiLevelSelect) {
    if (isStandaloneChallengePage) {
      pageAiLevelSelect.value =
        getStoredChallengeAiLevel();

      pageAiLevelSelect.disabled =
        false;
    }

    pageAiLevelSelect.addEventListener(
      "change",
      async () => {
        /*
         * Play vs AI garde son propre niveau.
         */
        if (!isRankedChallengeActive()) {
          return;
        }

        const cleanLevel =
          normalizeLevel(
            pageAiLevelSelect.value
          );

        localStorage.setItem(
          "challengeLevel",
          cleanLevel
        );

        challengeData.selectedLeaderboardLevel =
          cleanLevel;

        prepareNextChallengeRound();

        saveChallengeData();
        renderAll();

        await fetchChallengeLeaderboardFromServer(
          cleanLevel
        );

        const challengeSocket =
          getChallengeSocket();

        const name = String(
          challengeData.playerName || ""
        ).trim();

        if (
          challengeSocket &&
          name &&
          name !== "Player"
        ) {
          registerRankedPresence(challengeSocket, {

              name,

              level:
                cleanLevel
            }
          );
        }
      }
    );
  }

  /* =========================
     FIRST PLAYER
  ========================= */

  if (pageFirstPlayerSelect) {
    if (isStandaloneChallengePage) {
      pageFirstPlayerSelect.value =
        getStoredChallengeFirstPlayer();
    }

    pageFirstPlayerSelect.addEventListener(
      "change",
      () => {
        /*
         * Play vs AI garde son propre choix First.
         */
        if (!isRankedChallengeActive()) {
          return;
        }

        // Ranked : aucun choix manuel ni réinitialisation de manche.
        // script.js restaure le premier joueur de la manche en cours.
      }
    );
  }

  /* =========================
     NORMAL RESET / PLAY AGAIN
  ========================= */

  if (pageResetButton) {
    pageResetButton.addEventListener(
      "click",
      () => {
        if (!isRankedChallengeActive()) {
          return;
        }

        prepareNextChallengeRound();
      }
    );
  }

  /*
   * Changer complètement de mode
   * désactive toujours Ranked.
   *
   * Entrer dans "Challenge" n'active pas Ranked :
   * seul le bouton Ranked Challenge le fait.
   */
  if (pageModeSelect) {
  pageModeSelect.addEventListener(
    "change",
    () => {
      const mode =
        pageModeSelect.value;

      if (
        mode !== "challenge" &&
        mode !== "ai"
      ) {
        setRankedChallengeActive(
          false
        );
      }
    },
    true
  );
}

  if (
    isStandaloneChallengePage &&
    pageModeSelect
  ) {
    pageModeSelect.value = "ai";

    setRankedChallengeActive(
      true
    );
  }
}

/* =========================
   START BUTTON
========================= */

if (startChallengeBtn) {
  startChallengeBtn.addEventListener(
    "click",
    startChallenge
  );
}

/* =========================
   DEV TEST BUTTONS
========================= */

if (simulateWinBtn) {
  simulateWinBtn.addEventListener(
    "click",
    () => {
      handleWin({
        aiStarted: false,
        onlineGame: false,
        fastWin: false,
        aiLevel:
          getStoredChallengeAiLevel()
      });
    }
  );
}

if (simulateLossBtn) {
  simulateLossBtn.addEventListener(
    "click",
    () => {
      handleLoss({
        onlineGame: false,
        aiLevel:
          getStoredChallengeAiLevel()
      });
    }
  );
}

if (simulateHardWinBtn) {
  simulateHardWinBtn.addEventListener(
    "click",
    () => {
      handleWin({
        aiStarted: true,
        onlineGame: false,
        fastWin: true,
        aiLevel:
          getStoredChallengeAiLevel()
      });
    }
  );
}

/* =========================
   RESET CURRENT PLAYER LEVEL
========================= */

if (resetChallengeDataBtn) {
  resetChallengeDataBtn.addEventListener(
    "click",
    async () => {
      const currentName = String(
        challengeData.playerName || ""
      ).trim();

      const currentLevel =
        getCurrentChallengeLevel();

      if (
        !currentName ||
        currentName === "Player"
      ) {
        alert(
          "Please enter your player name first."
        );

        return;
      }

      const ok = confirm(
        `Reset stats for ${currentName} in Level ${currentLevel}?`
      );

      if (!ok) {
        return;
      }

      /*
       * IMPORTANT :
       * garder la révision PostgreSQL actuelle.
       *
       * Sinon PostgreSQL répondrait 409.
       */
      const currentStats =
        getStatsForLevel(
          currentLevel
        );

      const currentRevision =
        Number(
          currentStats.revision
        ) || 0;

      challengeData.levelStats[
        currentLevel
      ] = {
        points: 0,
        wins: 0,
        losses: 0,
        streak: 0,
        bestStreak: 0,
        revision:
          currentRevision
      };

      challengeData.history =
        challengeData.history.filter(
          (entry) =>
            normalizeLevel(
              entry.level
            ) !== currentLevel
        );

      /*
       * Supprimer l'ancienne version locale
       * du joueur dans le classement.
       * PostgreSQL renverra ensuite la vraie valeur.
       */
      challengeData.leaderboards[
        currentLevel
      ] = (
        challengeData.leaderboards[
          currentLevel
        ] || []
      ).filter(
        (player) =>
          String(
            player.playerId || ""
          ) !==
          getChallengePlayerId()
      );

      updateCurrentPlayerInLocalLeaderboard(
        currentLevel
      );

      prepareNextChallengeRound();

      saveChallengeData();
      renderAll();

      /*
       * Sauvegarder 0 dans PostgreSQL.
       */
      await saveGuestChallengeStats(
        currentLevel
      );

      await fetchChallengeLeaderboardFromServer(
        currentLevel
      );

      renderAll();

      console.log(
        `✅ Challenge Level ${currentLevel} reset for ${currentName}`
      );
    }
  );
}

/* =========================
   SHARE CHALLENGE
========================= */

if (shareChallengeBtn) {
  shareChallengeBtn.addEventListener(
    "click",
    async () => {
      const level =
        getStoredChallengeAiLevel();

      const shareUrl =
        `https://gomoku-morpion-5-online.onrender.com/index.html?mode=ai&challenge=1&level=${encodeURIComponent(level)}`;

      const shareText =
        `🟢 I'm dominating Gomoku right now.

🧠 Challenge your brain.
😏 Think you're smarter?

Join the challenge:
${shareUrl}`;

      try {
        const imageBlob =
          await generateChallengeImage();

        if (!imageBlob) {
          return;
        }

        const file = new File(
          [imageBlob],
          "challenge.png",
          {
            type: "image/png"
          }
        );

        if (
          navigator.share &&
          navigator.canShare &&
          navigator.canShare({
            files: [file]
          })
        ) {
          await navigator.share({
            title:
              "Gomoku Challenge",

            text:
              shareText,

            url:
              shareUrl,

            files:
              [file]
          });
        } else {
          const link =
            document.createElement(
              "a"
            );

          const objectUrl =
            URL.createObjectURL(
              imageBlob
            );

          link.href =
            objectUrl;

          link.download =
            "challenge.png";

          link.click();

          setTimeout(() => {
            URL.revokeObjectURL(
              objectUrl
            );
          }, 1000);

          if (
            navigator.clipboard &&
            navigator.clipboard.writeText
          ) {
            await navigator.clipboard.writeText(
              shareText
            );
          }

          alert(
            "Image downloaded + text copied 🚀"
          );
        }
      } catch (error) {
        console.error(
          "Challenge share error:",
          error
        );
      }
    }
  );
}

/* =========================
   GENERATE SHARE IMAGE
========================= */

async function generateChallengeImage() {
  const canvas =
    document.createElement(
      "canvas"
    );

  const ctx =
    canvas.getContext("2d");

  if (!ctx) {
    return null;
  }

  canvas.width = 1080;
  canvas.height = 1080;

  ctx.fillStyle = "#f7efd8";

  ctx.fillRect(
    0,
    0,
    canvas.width,
    canvas.height
  );

  ctx.textAlign = "center";

  ctx.fillStyle = "#111";
  ctx.font =
    "bold 62px Arial";

  ctx.fillText(
    "GOMOKU",
    540,
    120
  );

  ctx.fillStyle = "#777";
  ctx.font =
    "26px Arial";

  ctx.fillText(
    "Morpion à 5 • Five in a row",
    540,
    165
  );

  ctx.fillStyle =
    "#2563eb";

  ctx.font =
    "bold 34px Arial";

  ctx.fillText(
    "Challenge your brain 🧠",
    540,
    220
  );

  ctx.fillStyle = "#111";
  ctx.font =
    "30px Arial";

  ctx.fillText(
    "Think you're smarter? 😏",
    540,
    265
  );

  const selectedLevel =
    getSelectedLeaderboardLevel();

  ctx.fillStyle =
    "#6b7280";

  ctx.font =
    "bold 28px Arial";

  ctx.fillText(
    `TOP PLAYERS • LEVEL ${selectedLevel}`,
    540,
    330
  );

  const topPlayers = [
    ...(
      challengeData.leaderboards[
        selectedLevel
      ] || []
    )
  ]
    .sort(
      (a, b) =>
        (Number(b.points) || 0) -
        (Number(a.points) || 0)
    )
    .slice(0, 3);

  topPlayers.forEach(
    (player, index) => {
      const y =
        420 + index * 80;

      ctx.textAlign =
        "left";

      ctx.beginPath();

      ctx.arc(
        300,
        y - 10,
        10,
        0,
        Math.PI * 2
      );

      ctx.fillStyle =
        player.online
          ? "#22c55e"
          : "#9ca3af";

      ctx.fill();

      ctx.fillStyle =
        "#111";

      ctx.font =
        "bold 30px Arial";

      ctx.fillText(
        `#${index + 1} ${player.name}`,
        330,
        y
      );

      ctx.fillStyle =
        "#6b7280";

      ctx.font =
        "24px Arial";

      ctx.fillText(
        `${Number(player.points) || 0} pts`,
        700,
        y
      );
    }
  );

  const logo =
    new Image();

  logo.src =
    "logo.png";

  await new Promise(
    (resolve) => {
      logo.onload =
        resolve;

      logo.onerror =
        resolve;
    }
  );

  const logoSize =
    220;

  if (
    logo.complete &&
    logo.naturalWidth > 0
  ) {
    ctx.drawImage(
      logo,
      canvas.width / 2 -
        logoSize / 2,
      650,
      logoSize,
      logoSize
    );
  }

  ctx.textAlign =
    "center";

  ctx.fillStyle =
    "#111";

  ctx.font =
    "bold 28px Arial";

  ctx.fillText(
    `Join the Level ${selectedLevel} challenge 🔥`,
    540,
    910
  );

  ctx.fillStyle =
    "#2563eb";

  ctx.font =
    "bold 26px Arial";

  ctx.fillText(
    "gomoku-morpion-5-online.onrender.com",
    540,
    960
  );

  return new Promise(
    (resolve) => {
      canvas.toBlob(
        resolve,
        "image/png"
      );
    }
  );
}

/* =========================
   COLLAPSIBLE CARDS
========================= */

function bindCollapseCards() {
  document
    .querySelectorAll(
      ".collapse-toggle"
    )
    .forEach((btn) => {
      btn.addEventListener(
        "click",
        () => {
          const card =
            btn.closest(
              ".collapsible-card"
            );

          if (card) {
            card.classList.toggle(
              "open"
            );
          }
        }
      );
    });
}

/* =========================
   PERIODIC RESET CHECK
========================= */

let challengeResetCheckTimer =
  null;

function startChallengeResetMonitoring() {
  if (
    challengeResetCheckTimer
  ) {
    return;
  }

  /*
   * Ce contrôle est une sécurité supplémentaire.
   *
   * Le Socket.IO reste le système principal
   * pour les joueurs connectés.
   */
  challengeResetCheckTimer =
    setInterval(
      async () => {
        await checkGlobalChallengeReset();
      },
      10000
    );
}

window.addEventListener(
  "focus",
  async () => {
    await checkGlobalChallengeReset();
    await fetchAllLeaderboardsFromServer();
  }
);

document.addEventListener(
  "visibilitychange",
  async () => {
    if (
      document.visibilityState ===
      "visible"
    ) {
      await checkGlobalChallengeReset();
      await fetchAllLeaderboardsFromServer();
    }
  }
);

/* =========================
   GLOBAL FUNCTIONS
========================= */

window.handleWin =
  handleWin;

window.handleLoss =
  handleLoss;

window.renderAllChallenge =
  renderAll;

window.renderProfileChallenge =
  renderProfile;

window.renderLeaderboardChallenge =
  renderLeaderboard;

window.renderHistoryChallenge =
  renderHistory;

window.prepareNextChallengeRound =
  prepareNextChallengeRound;

/* =========================
   INITIAL PAGE SETUP
========================= */

bindChallengePageControls();

const urlParams =
  getChallengeParamsFromURL();

/*
 * Les paramètres URL sont appliqués
 * seulement avant le contrôle global.
 *
 * Si un reset global est détecté ensuite,
 * Level 1 remplacera correctement cette valeur.
 */
if (
  urlParams.level &&
  pageAiLevelSelect
) {
  pageAiLevelSelect.value =
    urlParams.level;

  localStorage.setItem(
    "challengeLevel",
    urlParams.level
  );

  challengeData.selectedLeaderboardLevel =
    normalizeLevel(
      urlParams.level
    );
}

if (urlParams.first && pageFirstPlayerSelect && !urlParams.challenge &&
    !isStandaloneChallengePage && pageModeSelect?.value !== "challenge") {
  pageFirstPlayerSelect.value = urlParams.first;
}

if (
  urlParams.challenge ||
  isStandaloneChallengePage
) {
  setRankedChallengeActive(true);
} else {
  setRankedChallengeActive(false);
}

window.__rankedChallengeRoundFinished =
  false;

renderAll();

resetRoundSyncFlag();
bindCollapseCards();

/* =========================
   DEV BUTTON VISIBILITY
========================= */

const isLocal =
  location.hostname ===
    "localhost" ||
  location.hostname ===
    "127.0.0.1";

const isAdmin =
  localStorage.getItem(
    "adminMode"
  ) === "true";

if (isLocal || isAdmin) {
  document
    .querySelectorAll(
      ".dev-only"
    )
    .forEach((element) => {
      element.style.display =
        "block";
    });
}

if (pageResetButton) {
  const challengeRestartObserver =
    new MutationObserver(() => {
      updateRankedChallengeRestartVisibility();
    });

  /*
   * On surveille seulement le changement
   * de texte Restart <-> Play Again.
   *
   * IMPORTANT :
   * ne pas surveiller style/hidden,
   * sinon l'observer réagit à ses propres
   * modifications.
   */
  challengeRestartObserver.observe(
    pageResetButton,
    {
      childList: true,
      characterData: true,
      subtree: true
    }
  );
}

/* =========================
   MAIN INITIALIZATION
========================= */

document.addEventListener(
  "DOMContentLoaded",
  async () => {
    /*
     * Installer la protection du résultat
     * Ranked Challenge.
     */
    patchChallengeGameSync();
    bindRankedResultFallback();

    /*
     * Installer la protection Restart.
     *
     * Si script.js a déjà créé resetGame(),
     * le patch fonctionne immédiatement.
     */
    patchChallengeRestart();

    /*
     * Petite seconde tentative au cas où
     * script.js est chargé juste après challenge.js.
     */
    setTimeout(() => {
      patchChallengeGameSync();
      patchChallengeRestart();
    }, 500);

    /*
     * 1. Vérifier d'abord le reset global.
     */
    const globalResetApplied =
      await checkGlobalChallengeReset();

    if (globalResetApplied) {
      /*
       * Forcer de nouveau le niveau 1
       * dans tous les éléments de l'interface.
       */
      localStorage.setItem(
        "challengeLevel",
        "1"
      );

      challengeData.selectedLeaderboardLevel =
        "1";

      challengeData.playerName =
        "Player";

      challengeData.online =
        false;

      if (pageAiLevelSelect) {
        pageAiLevelSelect.value =
          "1";

        pageAiLevelSelect.disabled =
          false;
      }

      if (pagePlayerNameInput) {
        pagePlayerNameInput.value =
          "";
      }

      localStorage.removeItem(
        "challengeResult"
      );

      resetRoundSyncFlag();

      saveChallengeData();
      renderAll();
    }

    /*
     * 2. Initialiser la session Guest.
     */
    window.gomokuGuestSessionReady =
      initializeGomokuGuestSession();

    await window.gomokuGuestSessionReady;

    /*
     * 3. Charger PostgreSQL uniquement
     * si aucun reset vient d'être appliqué.
     */
    if (window.gomokuGuestId) {
      await loadGuestChallengeStats();
    }

    /*
     * 4. L'ancien système challengeResult
     * n'est plus utilisé pour compter les points.
     *
     * La couleur gagnante transmise par script.js est maintenant
     * l'unique source des résultats Ranked.
     * Cela évite les doubles comptes et tout
     * mélange avec Play vs AI.
     */
    localStorage.removeItem(
      "challengeResult"
    );

    /*
     * 5. Activer les événements Socket.IO.
     */
    registerChallengeSocketListeners();

    /*
     * 6. PostgreSQL est la source permanente
     * du leaderboard.
     */
    await fetchAllLeaderboardsFromServer();

    /*
     * 7. Réessayer les résultats qui n'avaient
     * pas pu être sauvegardés.
     */
    if (!globalResetApplied) {
      await retryPendingGuestChallengeSaves();
    }

    /*
     * 8. Réenregistrer le joueur déjà connu.
     */
    const playerName = String(
      challengeData.playerName ||
        localStorage.getItem(
          "challengePlayerName"
        ) ||
        localStorage.getItem(
          "playerName"
        ) ||
        ""
    ).trim();

    const level =
      getCurrentChallengeLevel();

    const challengeSocket =
      getChallengeSocket();

    if (
      !globalResetApplied &&
      isRankedChallengeActive() &&
      challengeSocket &&
      playerName &&
      playerName !== "Player"
    ) {
      challengeData.online =
        true;

      registerRankedPresence(challengeSocket, {

          name:
            playerName,

          level
        }
      );
    }

    /*
     * 9. Rafraîchir le classement
     * du joueur.
     */
    if (
      !globalResetApplied &&
      isRankedChallengeActive()
    ) {
      await syncCurrentPlayerToServer();
    }

    /*
     * 10. Démarrer la surveillance
     * du reset global.
     */
    startChallengeResetMonitoring();
    startRankedPresenceMonitoring();

    renderAll();

    console.log(
      "✅ Challenge system initialized"
    );
  }
);