require("dotenv").config();
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

/* =========================
   POSTGRESQL DATABASE
========================= */

const { Pool } = require("pg");

// Render uses its production database; local tests must use a separate database.
const onRender = process.env.RENDER === "true";
const databaseUrl = onRender ? process.env.DATABASE_URL : process.env.DATABASE_URL_LOCAL;
if (!databaseUrl) throw new Error(onRender ? "DATABASE_URL missing" : "DATABASE_URL_LOCAL required: use a separate test database");
if (!onRender && process.env.DATABASE_URL) {
  const local = new URL(databaseUrl), prod = new URL(process.env.DATABASE_URL);
  if (local.hostname === prod.hostname && local.pathname === prod.pathname ||
      local.hostname.split(".")[0] === prod.hostname.split(".")[0] && local.pathname === prod.pathname) {
    throw new Error("Local database must not be the production database");
  }
}
const pool = databaseUrl
  ? new Pool({
      connectionString: databaseUrl,
      ssl: !onRender && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl).hostname) ? false : { rejectUnauthorized: false },
      max: 5,
      connectionTimeoutMillis: 10000
    })
  : null;

if (pool) {
  pool.query("SELECT 1")
    .then(() => {
      console.log("✅ PostgreSQL connected successfully");
    })
    .catch((err) => {
      console.error("❌ PostgreSQL connection error:", err.message);
    });
} else {
  console.log("DATABASE_URL not configured");
}

/* =========================
   GOMOKU GUEST DATABASE
========================= */

async function initializeGuestDatabase() {
  if (!pool) {
    console.log("Guest database unavailable");
    return;
  }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guest_players (
        id UUID PRIMARY KEY,
        token_hash CHAR(64) UNIQUE NOT NULL,
        display_name VARCHAR(20) NOT NULL DEFAULT 'Guest',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await pool.query(`
  CREATE TABLE IF NOT EXISTS guest_challenge_stats (
    guest_id UUID NOT NULL
      REFERENCES guest_players(id) ON DELETE CASCADE,

    level INTEGER NOT NULL
      CHECK (level IN (1,2, 3, 4, 5)),

    points INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0,
    best_streak INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (guest_id, level)
  )
`);
await pool.query(`
  CREATE TABLE IF NOT EXISTS challenge_system_state (
    key TEXT PRIMARY KEY,
    value BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
`);

await pool.query(`
  INSERT INTO challenge_system_state (
    key,
    value
  )
  VALUES (
    'reset_version',
    1
  )
  ON CONFLICT (key)
  DO UPDATE SET
    value = GREATEST(
      challenge_system_state.value,
      1
    )
`);

console.log(
  "✅ Challenge reset version table ready"
);

// Préparer la protection contre
// les anciennes sauvegardes

await pool.query(`
  ALTER TABLE guest_challenge_stats
  ADD COLUMN IF NOT EXISTS revision
  INTEGER NOT NULL DEFAULT 0
`);

await pool.query(`
  ALTER TABLE guest_challenge_stats
  DROP CONSTRAINT IF EXISTS guest_challenge_stats_level_check
`);

await pool.query(`
  ALTER TABLE guest_challenge_stats
  ADD CONSTRAINT guest_challenge_stats_level_check
  CHECK (level IN (1, 2, 3, 4, 5))
`);

console.log("✅ Guest Challenge stats table ready");

    console.log("✅ Guest players table ready");

  } catch (error) {
    console.error(
      "❌ Guest database initialization error:",
      error.message
    );
  }
}

initializeGuestDatabase();

async function getChallengeResetVersion() {
  if (!pool) {
    return 0;
  }

  const result = await pool.query(`
    SELECT value
    FROM challenge_system_state
    WHERE key = 'reset_version'
  `);

  return Number(
    result.rows[0]?.value
  ) || 0;
}

async function incrementChallengeResetVersion(
  databaseClient = pool
) {
  const result =
    await databaseClient.query(`
      UPDATE challenge_system_state
      SET
        value = value + 1,
        updated_at = NOW()
      WHERE key = 'reset_version'
      RETURNING value
    `);

  return Number(
    result.rows[0]?.value
  ) || 0;
}

const app = express();
const server = http.createServer(app);

app.use(express.json());

app.get(
  "/api/challenge/reset-version",
  async (req, res) => {
    res.setHeader(
      "Cache-Control",
      "no-store"
    );

    try {
      const version =
        await getChallengeResetVersion();

      return res.json({
        success: true,
        version
      });
    } catch (error) {
      console.error(
        "Challenge reset version error:",
        error.message
      );

      return res.status(500).json({
        success: false,
        version: 0
      });
    }
  }
);
const nodemailer = require("nodemailer");

/* =========================
   GOMOKU GUEST SESSION
========================= */

const guestCrypto = require("node:crypto");

app.post("/api/guest/session", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (!pool) {
    return res.status(503).json({
      success: false,
      message: "Database unavailable"
    });
  }

  try {
    const suppliedToken = (req.headers.cookie || "")
  .split(";")
  .map((item) => item.trim())
  .find((item) => item.startsWith("gomoku_guest="))
  ?.slice("gomoku_guest=".length);

    // Retrouver un invité existant
    if (suppliedToken !== undefined && suppliedToken !== null) {
      if (
        typeof suppliedToken !== "string" ||
        !/^[a-f0-9]{64}$/.test(suppliedToken)
      ) {
        return res.status(401).json({
          success: false,
          message: "Invalid guest token"
        });
      }

      const tokenHash = guestCrypto
        .createHash("sha256")
        .update(suppliedToken)
        .digest("hex");

      const result = await pool.query(
        `SELECT id, display_name
         FROM guest_players
         WHERE token_hash = $1`,
        [tokenHash]
      );

      if (result.rows.length === 0) {
  // L'ancien cookie existe encore, mais le joueur a été supprimé
  // de PostgreSQL après un reset. On supprime ce cookie et on
  // continue plus bas pour créer automatiquement un nouvel invité.
  res.clearCookie("gomoku_guest", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/"
  });
} else {
  return res.json({
    success: true,
    guestId: result.rows[0].id,
    playerName: result.rows[0].display_name
  });
}
  }
    

    // Créer un nouvel invité
    const guestToken = guestCrypto
      .randomBytes(32)
      .toString("hex");

    const tokenHash = guestCrypto
      .createHash("sha256")
      .update(guestToken)
      .digest("hex");

    const guestId = guestCrypto.randomUUID();

    await pool.query(
      `INSERT INTO guest_players
       (id, token_hash, display_name)
       VALUES ($1, $2, $3)`,
      [guestId, tokenHash, "Guest"]
    );

    res.cookie("gomoku_guest", guestToken, {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: 365 * 24 * 60 * 60 * 1000
});

return res.status(201).json({
  success: true,
  guestId,
  playerName: "Guest"
});

  } catch (error) {
    console.error("Guest session error:", error.message);

    return res.status(503).json({
      success: false,
      message: "Guest service temporarily unavailable"
    });
  }
});

/* =========================
   GET GUEST CHALLENGE STATS
========================= */

app.get("/api/guest/challenge-stats", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (!pool) {
    return res.status(503).json({
      success: false,
      message: "Database unavailable"
    });
  }

  try {
    const guestToken = (req.headers.cookie || "")
      .split(";")
      .map(item => item.trim())
      .find(item => item.startsWith("gomoku_guest="))
      ?.slice("gomoku_guest=".length);

    if (!guestToken || !/^[a-f0-9]{64}$/.test(guestToken)) {
      return res.status(401).json({
        success: false,
        message: "Guest session required"
      });
    }

    const tokenHash = guestCrypto
      .createHash("sha256")
      .update(guestToken)
      .digest("hex");

    const result = await pool.query(`
      SELECT
        s.level,
        s.points,
        s.wins,
        s.losses,
        s.streak,
        s.best_streak,
        s.revision
      FROM guest_players p
      LEFT JOIN guest_challenge_stats s
        ON s.guest_id = p.id
      WHERE p.token_hash = $1
      ORDER BY s.level
    `, [tokenHash]);

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Guest session not found"
      });
    }

    return res.json({
      success: true,
      stats: result.rows.filter(row => row.level !== null)
    });

  } catch (error) {
    console.error("Guest stats error:", error.message);

    return res.status(503).json({
      success: false,
      message: "Unable to load guest stats"
    });
  }
});

/* =========================
   SAVE GUEST CHALLENGE STATS
========================= */

app.post("/api/guest/challenge-stats", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (!pool) {
    return res.status(503).json({
      success: false,
      message: "Database unavailable"
    });
  }

  try {
    const cookie = (req.headers.cookie || "")
      .split(";")
      .map(item => item.trim())
      .find(item => item.startsWith("gomoku_guest="));

    const guestToken = cookie
      ? cookie.slice("gomoku_guest=".length)
      : "";

    if (!/^[a-f0-9]{64}$/.test(guestToken)) {
      return res.status(401).json({
        success: false,
        message: "Guest session required"
      });
    }

    const {
      level,
      points,
      wins,
      losses,
      streak,
      bestStreak
    } = req.body || {};

    const cleanLevel = Number(level);
    const cleanRevision = req.body?.revision;
    const values = [
      points, wins, losses, streak, bestStreak
    ];

    if (
      ![1,2, 3, 4, 5].includes(cleanLevel) ||
      !Number.isSafeInteger(cleanRevision) ||
      cleanRevision < 0 ||
      !values.every(value =>
        Number.isSafeInteger(value) &&
        value >= 0 &&
        value <= 100000000
      ) ||
      streak > wins ||
      bestStreak < streak
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid challenge stats"
      });
    }

    const tokenHash = guestCrypto
      .createHash("sha256")
      .update(guestToken)
      .digest("hex");

      // Enregistrer le nom du joueur invité
const cleanGuestName = normalizePlayerName(
  req.body?.name
);

if (
  cleanGuestName &&
  cleanGuestName !== "Player"
) {
  await pool.query(
    `UPDATE guest_players
     SET display_name = $1,
         updated_at = NOW()
     WHERE token_hash = $2`,
    [cleanGuestName, tokenHash]
  );
}

    const result = await pool.query(`
      INSERT INTO guest_challenge_stats (
        guest_id,
        level,
        points,
        wins,
        losses,
        streak,
        best_streak,
        revision
      )
      SELECT
  p.id, $2, $3, $4, $5, $6, $7, 1
FROM guest_players p
WHERE p.token_hash = $1
  AND (
    $8 = 0
    OR EXISTS (
      SELECT 1
      FROM guest_challenge_stats existing
      WHERE existing.guest_id = p.id
        AND existing.level = $2
    )
  )

ON CONFLICT (guest_id, level)
      DO UPDATE SET
        points = EXCLUDED.points,
        wins = EXCLUDED.wins,
        losses = EXCLUDED.losses,
        streak = EXCLUDED.streak,
        best_streak = EXCLUDED.best_streak,
        revision = guest_challenge_stats.revision + 1,
        updated_at = NOW()

        WHERE guest_challenge_stats.revision = $8

       RETURNING
        level,
        points,
        wins,
        losses,
        streak,
        best_streak,
        revision
    `, [
      tokenHash,
      cleanLevel,
      points,
      wins,
      losses,
      streak,
      bestStreak,
      cleanRevision
    ]);

    if (result.rows.length === 0) {
  // Récupérer la version actuelle
  // des statistiques dans PostgreSQL.
  const currentResult = await pool.query(
    `
    SELECT
      s.level,
      s.points,
      s.wins,
      s.losses,
      s.streak,
      s.best_streak,
      s.revision
    FROM guest_challenge_stats s
    JOIN guest_players p
      ON p.id = s.guest_id
    WHERE p.token_hash = $1
      AND s.level = $2
    `,
    [tokenHash, cleanLevel]
  );

  return res.status(409).json({
    success: false,
    message: "Challenge stats revision conflict",
    serverStats: currentResult.rows[0] || null
  });
}

    await broadcastChallengeLeaderboard(cleanLevel);

    console.log("✅ Guest Challenge stats saved");

    return res.json({
      success: true,
      stats: result.rows[0]
    });

  } catch (error) {
    console.error(
      "Guest Challenge save error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Unable to save challenge stats"
    });
  }
});

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()"
  );
  next();
});

const fs = require("fs");

const possibleWwwPath = path.join(__dirname, "www");

const PUBLIC_PATH = fs.existsSync(possibleWwwPath)
  ? possibleWwwPath
  : __dirname;

console.log("Using PUBLIC_PATH =", PUBLIC_PATH);

console.log("www exists:", fs.existsSync(PUBLIC_PATH));
console.log("index exists:", fs.existsSync(path.join(PUBLIC_PATH, "index.html")));
console.log("script exists:", fs.existsSync(path.join(PUBLIC_PATH, "script.js")));
console.log("worker exists:", fs.existsSync(path.join(PUBLIC_PATH, "aiWorker.js")));
console.log("icon-192 exists:", fs.existsSync(path.join(PUBLIC_PATH, "icons", "icon-192.png")));
console.log("click.mp3 exists:", fs.existsSync(path.join(PUBLIC_PATH, "sounds", "click.mp3")));
console.log("ROOT files:", fs.readdirSync(__dirname));

app.use((req, res, next) => {
  const userAgent = req.get("user-agent") || "";

  if (/Mediapartners-Google|Googlebot/i.test(userAgent)) {
    console.log(
      `[GOOGLE CRAWLER] ${req.method} ${req.originalUrl} | ${userAgent}`
    );
  }

  next();
});

app.use(express.static(PUBLIC_PATH));

app.get("/service-worker.js", (req, res) => {
  res.sendFile(path.join(PUBLIC_PATH, "service-worker.js"));
});

app.get("/manifest.json", (req, res) => {
  res.sendFile(path.join(PUBLIC_PATH, "manifest.json"));
});

app.get("/", (req, res) => {
  res.sendFile(path.join(PUBLIC_PATH, "index.html"));
});

const io = new Server(server, {
  cors: {
    origin: true,
    methods: ["GET", "POST"]
  },
  maxHttpBufferSize: 1e5,
  pingTimeout: 20000,
  pingInterval: 25000
});
const ADMIN_PASSWORD =
  process.env.ADMIN_PASSWORD || "";
const BOARD_SIZE = 15;
const BOARD_CELLS = BOARD_SIZE * BOARD_SIZE;
const MAX_NAME_LENGTH = 20;
const MAX_CHAT_LENGTH = 200;
const MAX_PENDING_INVITES = 1;

const TOURNAMENT_TURN_TIME_MS =
  2 * 60 * 1000; // 2 minutes

  const TOURNAMENT_RECONNECT_TIME_MS =
  3 * 60 * 1000; // 3 minutes

const tournamentReconnectTimers =
  new Map();

const onlinePlayers = new Map();
const publicMatches = [];
const pendingInvites = new Map();
const tournaments = new Map();
const tournamentIdentities = new Map();

// Persistent tournament player identity
function getTournamentIdentity(socket) {
  const token = socket.handshake.auth?.tournamentToken;

  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    return null;
  }

  return guestCrypto
    .createHash("sha256")
    .update(token)
    .digest("hex");
}

/* =========================
   TOURNAMENT DATABASE
========================= */

async function initializeTournamentDatabase() {
  if (!pool) {
    throw new Error("Tournament database unavailable");
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS gomoku_tournaments (
      code TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  console.log("Tournament database ready");
}


/* =========================
   SAVE TOURNAMENT
========================= */

const tournamentSaveQueues = new Map();
const closingTournaments = new WeakSet();

async function saveTournamentToDatabase(tournament) {
  if (!pool) {
    throw new Error("Tournament database unavailable");
  }

  
const code = tournament.code;

if (
  closingTournaments.has(tournament) ||
  tournaments.get(code) !== tournament
) {
  throw new Error("Tournament is closing or deleted");
}

const activeMatches = publicMatches
  .filter(
    (match) =>
      match.isTournamentMatch &&
      match.tournamentCode === code
  )
  .map(buildTournamentMatchSnapshot)
  .filter(Boolean);

const data = JSON.stringify({
  ...tournament,
  activeMatches,
  privateIdentities:
    tournamentIdentities.get(code) || {}
});

  const previous =
    tournamentSaveQueues.get(code) || Promise.resolve();

  const current = previous.catch(() => {}).then(async () => {
    await pool.query(
      `
      INSERT INTO gomoku_tournaments (code, data)
      VALUES ($1, $2::jsonb)
      ON CONFLICT (code)
      DO UPDATE SET
        data = EXCLUDED.data,
        updated_at = NOW()
      `,
      [code, data]
    );

    console.log("Tournament saved:", code);
  });

  tournamentSaveQueues.set(code, current);

  try {
    await current;
  } finally {
    if (tournamentSaveQueues.get(code) === current) {
      tournamentSaveQueues.delete(code);
    }
  }
}

/* =========================
   RESTORE TOURNAMENTS
========================= */

async function loadTournamentsFromDatabase() {
  if (!pool) {
    throw new Error("Tournament database unavailable");
  }

  const result = await pool.query(`
    SELECT code, data
    FROM gomoku_tournaments
  `);

  for (const row of result.rows) {
    const {
      privateIdentities,
      activeMatches = [],
      ...tournamentData
    } = row.data;

    tournamentIdentities.set(
      row.code,
      privateIdentities || {}
    );

    tournamentData.organizerSocketId = null;

    for (const match of tournamentData.matches || []) {
      match.playerSockets = {};
      match.joinedPlayers = [];

      if (match.status !== "finished") {
        match.status = "waiting";
        match.waitingPlayer = null;
      }
    }

    tournaments.set(row.code, tournamentData);

    for (const snapshot of activeMatches) {
      if (!snapshot) continue;

      const tournamentMatch =
        (tournamentData.matches || []).find(
          item => item.id === snapshot.tournamentMatchId
        );

      if (
        !tournamentMatch ||
        tournamentMatch.status === "finished"
      ) {
        continue;
      }

      const liveMatch = {
        ...snapshot,

        blackId: null,
        whiteId: null,
        nextStarterId: null,

        spectators: new Set(),

        isTournamentMatch: true,
        tournamentCode: row.code,

        turnTimer: null,
        turnDeadline: null,

        restoredFromDatabase: true
      };

      publicMatches.push(liveMatch);

      tournamentMatch.liveMatchId = liveMatch.id;
    }
  }

  console.log(
    "Tournaments restored:", tournaments.size
  );

  console.log(
    "Tournament matches restored:",
    publicMatches.filter(
      match => match.isTournamentMatch
    ).length
  );
}


/* =========================
   DELETE TOURNAMENT
========================= */

async function deleteTournamentFromDatabase(code) {
  if (!pool) {
    throw new Error("Tournament database unavailable");
  }

  const tournament = tournaments.get(code);

  if (!tournament || closingTournaments.has(tournament)) {
    throw new Error("Tournament unavailable or already closing");
  }

  closingTournaments.add(tournament);

  const previous =
    tournamentSaveQueues.get(code) || Promise.resolve();

  const current = previous.catch(() => {}).then(async () => {
    await pool.query(
      "DELETE FROM gomoku_tournaments WHERE code = $1",
      [code]
    );

    console.log("Tournament deleted:", code);
  });

  tournamentSaveQueues.set(code, current);

  try {
    await current;
  } catch (error) {
    closingTournaments.delete(tournament);
    throw error;
  } finally {
    if (tournamentSaveQueues.get(code) === current) {
      tournamentSaveQueues.delete(code);
    }
  }
}

/* =========================
   TOURNAMENT MATCH SNAPSHOT
========================= */

function buildTournamentMatchSnapshot(match) {
  if (!match || !match.isTournamentMatch) {
    return null;
  }

  return {
    id: match.id,
    tournamentCode: match.tournamentCode,
    tournamentMatchId: match.tournamentMatchId,

    board: [...match.board],

    blackName: match.blackName,
    whiteName: match.whiteName,

    nextStarterName:
  match.nextStarterId === match.blackId
    ? match.blackName
    : match.nextStarterId === match.whiteId
      ? match.whiteName
      : null,

    currentPlayer: match.currentPlayer,
    gameOver: match.gameOver,
    winnerName: match.winnerName || null,

    matchScore: {
      ...(match.matchScore || {
        black: 0,
        white: 0
      })
    },

    winningCells: match.winningCells || [],
    lastMove: match.lastMove ?? null,
    turnDeadline: match.turnDeadline || null
  };
}

function getAvailableTournaments() {
  return Array.from(tournaments.values())
    .filter((tournament) => !tournament.started && !tournament.locked)
    .map((tournament) => ({
      name: tournament.name,
      code: tournament.code,
      organizer: tournament.organizer || tournament.creator,
      players: Array.isArray(tournament.players) ? [...tournament.players] : [],
      playersCount: Array.isArray(tournament.players)
        ? tournament.players.length
        : 0,
      maxPlayers: 10
    }));
}

function sendTournamentMemberships(socket) {
  const identity = getTournamentIdentity(socket);
  const memberships = [];
  if (identity) for (const [code, tournament] of tournaments) {
    const ids = tournamentIdentities.get(code);
    if (!ids || closingTournaments.has(tournament)) continue;
    const role = ids.organizer === identity ? "organizer" : "player";
    const name = role === "organizer" ? tournament.organizer : Object.keys(ids.players || {}).find(n => ids.players[n] === identity);
    if (name) memberships.push({code, name, role, title: tournament.name});
  }
  socket.emit("tournamentMemberships", memberships);
}
function broadcastAvailableTournaments() {
  io.emit("tournamentAvailableUpdated", getAvailableTournaments());
}

/* =========================
   CHALLENGE LEADERBOARD BY LEVEL
========================= */

const VALID_LEVELS = ["1", "2", "3", "4", "5"];

const challengeLeaderboards = {
  "1": [],
  "2": [],
  "3": [],
  "4": [],
  "5": []
};

function normalizePlayerName(name) {
  return String(name || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
}

function normalizePlayerId(playerId) {
  return String(playerId || "").trim().slice(0, 80);
}

function normalizeLevel(level) {
  const clean = String(level || "").trim();
  return VALID_LEVELS.includes(clean) ? clean : "1";
}

function getLevelBoard(level) {
  return challengeLeaderboards[normalizeLevel(level)];
}

function sortLevelBoard(level) {
  getLevelBoard(level).sort((a, b) => (b.points || 0) - (a.points || 0));
}

function findChallengePlayer(level, playerId) {
  const cleanId = normalizePlayerId(playerId);
  if (!cleanId) return null;

  return getLevelBoard(level).find((p) => p.playerId === cleanId) || null;
}

function upsertChallengePlayer(level, playerId, name, updates = {}) {
  const cleanLevel = normalizeLevel(level);
  const cleanId = normalizePlayerId(playerId);
  const cleanName = normalizePlayerName(name);

  if (!cleanId || !cleanName || cleanName === "Player") return null;

  const board = getLevelBoard(cleanLevel);
  let player = findChallengePlayer(cleanLevel, cleanId);

  if (!player) {
    player = {
      playerId: cleanId,
      name: cleanName,
      points: 0,
      online: false,
      level: cleanLevel
    };
    board.push(player);
  }

  player.name = cleanName;

  if (typeof updates.points === "number" && Number.isFinite(updates.points)) {
    player.points = Math.max(0, Math.floor(updates.points));
  }

  if (typeof updates.online === "boolean") {
    player.online = updates.online;
  }

  player.level = cleanLevel;

  sortLevelBoard(cleanLevel);
  return player;
}

function setChallengePlayerOffline(level, playerId) {
  const player = findChallengePlayer(level, playerId);
  if (!player) return;

  player.online = false;
  sortLevelBoard(level);
}

function getChallengeLeaderboardView(level) {
  const cleanLevel = normalizeLevel(level);
  sortLevelBoard(cleanLevel);

  return getLevelBoard(cleanLevel).map((player, index) => ({
    rank: index + 1,
    playerId: player.playerId,
    name: player.name,
    points: player.points || 0,
    online: !!player.online,
    level: cleanLevel
  }));
}

function getAllChallengeLeaderboardViews() {
  const result = {};
  VALID_LEVELS.forEach((level) => {
    result[level] = getChallengeLeaderboardView(level);
  });
  return result;
}

function isChallengePlayerOnline(
  playerId,
  level
) {
  const cleanPlayerId =
    String(playerId || "").trim();

  const cleanLevel =
    normalizeLevel(level);

  if (!cleanPlayerId) {
    return false;
  }

  for (
    const connectedSocket
    of io.sockets.sockets.values()
  ) {
    if (
      String(
        connectedSocket.challengePlayerId ||
        ""
      ).trim() === cleanPlayerId && connectedSocket.connected &&
      Date.now() - (connectedSocket.rankedPresenceAt || 0) < 60000
    ) {
      return true;
    }
  }

  return false;
}

/* =========================
   PERMANENT CHALLENGE LEADERBOARD
   POSTGRESQL
========================= */
async function getChallengeLeaderboardFromDatabase(level) {
  if (!pool) {
    throw new Error("PostgreSQL unavailable");
  }

  const cleanLevel = normalizeLevel(level);

  if (![1, 2, 3, 4, 5].includes(Number(cleanLevel))) {
  throw new Error("Invalid Challenge level");
}

  const result = await pool.query(
    `
    SELECT
      p.id::text AS "playerId",
      p.display_name AS name,
      s.points
    FROM guest_challenge_stats s
    JOIN guest_players p
      ON p.id = s.guest_id
    WHERE s.level = $1
      AND p.display_name NOT IN ('Guest', 'Player')
    ORDER BY
      s.points DESC,
      s.updated_at ASC,
      p.id ASC
    LIMIT 100
    `,
    [Number(cleanLevel)]
  );

  return result.rows.map(
  (player, index) => ({
    rank: index + 1,

    playerId:
      player.playerId,

    name:
      player.name,

    points:
      Number(player.points) || 0,

    online:
      isChallengePlayerOnline(
        player.playerId,
        cleanLevel
      ),

    level:
      cleanLevel
  })
);
}

// Expire stale Ranked presence without disconnecting Online Multiplayer.
setInterval(() => {
  let changed = false;
  for (const connection of io.sockets.sockets.values()) {
    if (connection.challengePlayerId && Date.now() - (connection.rankedPresenceAt || 0) >= 60000) {
      setChallengePlayerOffline(connection.challengeLevel, connection.challengePlayerId);
      connection.challengePlayerId = null;
      connection.challengePlayerName = null;
      connection.challengeLevel = null;
      connection.rankedPresenceAt = 0;
      changed = true;
    }
  }
  if (changed) for (const level of VALID_LEVELS) broadcastChallengeLeaderboard(level);
}, 10000).unref();

async function broadcastChallengeLeaderboard(level) {
  const cleanLevel = normalizeLevel(level);

  if (!pool) {
    console.warn(
      "PostgreSQL unavailable for Challenge leaderboard"
    );
    return;
  }

  try {
    const leaderboard =
      await getChallengeLeaderboardFromDatabase(cleanLevel);

    io.emit("challengeLeaderboard", {
      level: cleanLevel,
      leaderboard
    });

    console.log(
      `✅ PostgreSQL leaderboard broadcast: Level ${cleanLevel}`
    );

  } catch (error) {
    console.error(
      "Challenge leaderboard broadcast error:",
      error.message
    );
  }
}

/* =========================
   STATS
========================= */

const stats = {
  totalConnections: 0,
  totalGamesStarted: 0,
  totalGamesFinished: 0,
  totalWatchJoins: 0,
  dailyConnections: {}
};

function getToday() {
  const d = new Date();
  return d.toISOString().split("T")[0];
}

function logStats() {
  console.log("📊 ===== PROJECT STATS =====");
  console.log("👥 Total connections :", stats.totalConnections);
  console.log("🎮 Games started    :", stats.totalGamesStarted);
  console.log("🏁 Games finished   :", stats.totalGamesFinished);
  console.log("👀 Watch joins      :", stats.totalWatchJoins);
  console.log("📅 Today connections:", stats.dailyConnections[getToday()] || 0);
  console.log("============================");
}

/* =========================
   GAME HELPERS
========================= */

const WIN_DIRS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

function rcOf(index) {
  return [Math.floor(index / BOARD_SIZE), index % BOARD_SIZE];
}

function idxOf(r, c) {
  return r * BOARD_SIZE + c;
}

function inBounds(r, c) {
  return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

function countLine(board, row, col, dr, dc, player) {
  let count = 1;

  let r = row + dr;
  let c = col + dc;
  while (inBounds(r, c) && board[idxOf(r, c)] === player) {
    count++;
    r += dr;
    c += dc;
  }

  r = row - dr;
  c = col - dc;
  while (inBounds(r, c) && board[idxOf(r, c)] === player) {
    count++;
    r -= dr;
    c -= dc;
  }

  return count;
}

function isWinningMove(board, index, player) {
  const [row, col] = rcOf(index);

  for (const [dr, dc] of WIN_DIRS) {
    if (countLine(board, row, col, dr, dc, player) >= 5) {
      return true;
    }
  }

  return false;
}

function playerCanStillMakeFive(board, player) {
  if (
    !Array.isArray(board) ||
    board.length !== BOARD_CELLS
  ) {
    return false;
  }

  const opponent =
    player === "black"
      ? "white"
      : "black";

  /*
   * Examiner toutes les séries possibles
   * de 5 cases :
   * horizontal, vertical et diagonales.
   */
  for (let row = 0; row < BOARD_SIZE; row++) {
    for (let col = 0; col < BOARD_SIZE; col++) {
      for (const [dr, dc] of WIN_DIRS) {
        const endRow =
          row + dr * 4;

        const endCol =
          col + dc * 4;

        if (!inBounds(endRow, endCol)) {
          continue;
        }

        let possible = true;

        for (let step = 0; step < 5; step++) {
          const r =
            row + dr * step;

          const c =
            col + dc * step;

          const cell =
            board[idxOf(r, c)];

          /*
           * Si l'adversaire occupe une case
           * de cette série de 5,
           * cette série est impossible.
           */
          if (cell === opponent) {
            possible = false;
            break;
          }
        }

        if (possible) {
          return true;
        }
      }
    }
  }

  return false;
}

function boardHasNoPossibleFive(board) {
  const blackCanWin =
    playerCanStillMakeFive(
      board,
      "black"
    );

  const whiteCanWin =
    playerCanStillMakeFive(
      board,
      "white"
    );

  return (
    !blackCanWin &&
    !whiteCanWin
  );
}

function sanitizeName(name) {
  return String(name || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
}

function sanitizeChatMessage(msg) {
  return String(msg || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_CHAT_LENGTH);
}

function isValidIndex(index) {
  return Number.isInteger(index) && index >= 0 && index < BOARD_CELLS;
}

/* =========================
   ONLINE PLAYERS / MATCHES
========================= */

function buildPlayersForSocket(socketId) {
  return [...onlinePlayers.entries()].map(([id, p]) => ({
    id,
    name: p.name,
    code: p.code,
    status: p.status,
    isMe: id === socketId
  }));
}

function getSpectatorCount(match) {
  return match.spectators ? match.spectators.size : 0;
}

function broadcastPlayers() {
  for (const [socketId] of onlinePlayers.entries()) {
    io.to(socketId).emit("onlinePlayers", buildPlayersForSocket(socketId));
  }
}

function buildSafeMatchesForSocket(socketId) {
  return publicMatches.map((m) => {
    const isPlayerInThisMatch =
      m.blackId === socketId || m.whiteId === socketId;

    return {
  id: m.id,
  blackId: m.blackId,
  whiteId: m.whiteId,
  blackName: m.blackName,
  whiteName: m.whiteName,
  currentPlayer: m.currentPlayer,
  gameOver: m.gameOver,
  winnerName: m.winnerName,
  spectatorCount: getSpectatorCount(m),
  matchScore: m.matchScore || { black: 0, white: 0 },
  canWatch: !isPlayerInThisMatch,
};
  });
}

function broadcastMatches() {
  for (const [socketId] of onlinePlayers.entries()) {
    io.to(socketId).emit("publicMatches", buildSafeMatchesForSocket(socketId));
  }
}

function findMatchBySocketId(socketId) {
  return publicMatches.find(
    (m) => m.blackId === socketId || m.whiteId === socketId
  );
}

function findMatchById(matchId) {
  return publicMatches.find((m) => m.id === matchId);
}

function removeMatchById(matchId) {
  const index = publicMatches.findIndex((m) => m.id === matchId);
  if (index !== -1) {
    publicMatches.splice(index, 1);
  }
}


function removeAllMatchesForPlayer(socketId) {
  for (let i = publicMatches.length - 1; i >= 0; i--) {
    const match = publicMatches[i];

    // Protect tournament matches
    if (match.isTournamentMatch) {
      continue;
    }

    if (
      match.blackId === socketId ||
      match.whiteId === socketId
    ) {
      publicMatches.splice(i, 1);
    }
  }
}


function getPlayerColor(match, socketId) {
  if (match.blackId === socketId) return "black";
  if (match.whiteId === socketId) return "white";
  return null;
}

function emitMatchState(match) {
  io.to(match.id).emit("matchState", {
    matchId: match.id,
    board: match.board,
    blackName: match.blackName,
    whiteName: match.whiteName,
    currentPlayer: match.currentPlayer,
    gameOver: match.gameOver,
    winnerName: match.winnerName,
    spectatorCount: getSpectatorCount(match),
    matchScore: match.matchScore || { black: 0, white: 0 },
  });

  broadcastMatches();
}

function joinMatchRoom(socketId, matchId) {
  const s = io.sockets.sockets.get(socketId);
  if (s) s.join(matchId);
}

function leaveMatchRoom(socketId, matchId) {
  const s = io.sockets.sockets.get(socketId);
  if (s) s.leave(matchId);
}

function setSocketMatchId(socketId, matchId) {
  const s = io.sockets.sockets.get(socketId);
  if (s) {
    s.matchId = matchId;
  }
}

function clearSocketMatchId(socketId) {
  const s = io.sockets.sockets.get(socketId);
  if (s) {
    s.matchId = null;
  }
}

function clearTournamentTurnTimer(match) {
  if (!match) return;

  if (match.turnTimer) {
    clearTimeout(match.turnTimer);
    match.turnTimer = null;
  }

  match.turnDeadline = null;
}

function getCurrentTournamentPlayerName(match) {
  if (!match) return "";

  return match.currentPlayer === "black"
    ? match.blackName
    : match.whiteName;
}

function startTournamentTurnTimer(match) {
  if (
    !match ||
    !match.isTournamentMatch ||
    match.gameOver
  ) {
    return;
  }

  clearTournamentTurnTimer(match);

  match.turnDeadline =
    Date.now() + TOURNAMENT_TURN_TIME_MS;

  const currentPlayerName =
    getCurrentTournamentPlayerName(match);

  io.to(match.id).emit(
    "tournamentTurnTimerStarted",
    {
      matchId: match.id,
      deadline: match.turnDeadline,
      currentPlayer: match.currentPlayer,
      currentPlayerName
    }
  );

  match.turnTimer = setTimeout(() => {
    handleTournamentTurnTimeout(
      match.id
    );
  }, TOURNAMENT_TURN_TIME_MS);
}

function clearTournamentSocketMatch(socketId) {
  const playerSocket =
    io.sockets.sockets.get(socketId);

  if (!playerSocket) return;

  playerSocket.matchId = null;
  playerSocket.tournamentMatchId = null;
  playerSocket.tournamentRoomId = null;
}

function findTournamentPlayerSocketId(
  tournamentCode,
  playerName
) {
  for (const connectedSocket of io.sockets.sockets.values()) {
    if (
      connectedSocket.tournamentCode === tournamentCode &&
      connectedSocket.tournamentPlayerName === playerName
    ) {
      return connectedSocket.id;
    }
  }

  return null;
}

function removeSpectatorFromMatch(socketId, match) {
  if (match.spectators && match.spectators.has(socketId)) {
    match.spectators.delete(socketId);
    leaveMatchRoom(socketId, match.id);
    clearSocketMatchId(socketId);
    emitMatchState(match);
  }
}

function removeSpectatorFromAllMatches(socketId) {
  for (const match of publicMatches) {
    if (match.spectators && match.spectators.has(socketId)) {
      match.spectators.delete(socketId);
      leaveMatchRoom(socketId, match.id);
      clearSocketMatchId(socketId);
      emitMatchState(match);
    }
  }
}

function generatePlayerCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let attempts = 0;

  while (attempts < 50) {
    let code = "";
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }

    const exists = [...onlinePlayers.values()].some((p) => p.code === code);
    if (!exists) return code;
    attempts++;
  }

  return `${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function cleanupDisconnectedPlayer(socketId) {
  onlinePlayers.delete(socketId);
  pendingInvites.delete(socketId);
  removeSpectatorFromAllMatches(socketId);

  for (const [targetId, invite] of pendingInvites.entries()) {
    if (invite.fromId === socketId) {
      pendingInvites.delete(targetId);
    }
  }

  for (let i = publicMatches.length - 1; i >= 0; i--) {
    const match = publicMatches[i];

    if (match.isTournamentMatch) {
  continue;
}

    if (match.blackId === socketId || match.whiteId === socketId) {
      const otherId =
        match.blackId === socketId ? match.whiteId : match.blackId;

      const other = onlinePlayers.get(otherId);
      if (other) {
        other.status = "available";
        io.to(otherId).emit("matchEnded", {
  message: "Opponent disconnected. Match ended.",
  winnerName: match.winnerName,
  blackName: match.blackName,
  whiteName: match.whiteName,
  matchScore: match.matchScore || { black: 0, white: 0 },
});
      }

      io.to(match.id).emit("matchEnded", {
  message: "A player disconnected. Match ended.",
  winnerName: match.winnerName,
  blackName: match.blackName,
  whiteName: match.whiteName,
  matchScore: match.matchScore || { black: 0, white: 0 },
});

      leaveMatchRoom(match.blackId, match.id);
      leaveMatchRoom(match.whiteId, match.id);
      clearSocketMatchId(match.blackId);
      clearSocketMatchId(match.whiteId);

      if (match.spectators) {
        for (const spectatorId of match.spectators) {
          leaveMatchRoom(spectatorId, match.id);
          clearSocketMatchId(spectatorId);
        }
      }

      publicMatches.splice(i, 1);
    }
  }

  broadcastPlayers();
  broadcastMatches();
}

/* =========================
   RATE LIMIT
========================= */

function canPerformAction(socket, key, limitMs) {
  if (!socket._rateLimits) socket._rateLimits = {};
  const now = Date.now();
  const last = socket._rateLimits[key] || 0;

  if (now - last < limitMs) {
    return false;
  }

  socket._rateLimits[key] = now;
  return true;
}

/* =========================
   API ROUTES - CHALLENGE
========================= */

app.get("/api/challenge/leaderboard", async (req, res) => {
  const level = normalizeLevel(req.query.level || "1");

  if (!pool) {
    return res.status(503).json({
      success: false,
      message: "PostgreSQL unavailable"
    });
  }

  try {
    const leaderboard =
      await getChallengeLeaderboardFromDatabase(level);

    return res.json({
      success: true,
      level,
      leaderboard
    });

  } catch (error) {
    console.error(
      "Challenge leaderboard database error:",
      error.message
    );

    return res.status(503).json({
      success: false,
      message: "Unable to load Challenge leaderboard"
    });
  }
}); 

app.get("/api/challenge/leaderboards", async (req, res) => {
  if (!pool) {
    return res.status(503).json({
      success: false,
      message: "PostgreSQL unavailable"
    });
  }

  try {
    const leaderboards = {};

    for (const level of VALID_LEVELS) {
      leaderboards[level] =
        await getChallengeLeaderboardFromDatabase(level);
    }

    return res.json({
      success: true,
      leaderboards
    });

  } catch (error) {
    console.error(
      "Challenge leaderboards database error:",
      error.message
    );

    return res.status(503).json({
      success: false,
      message: "Unable to load Challenge leaderboards"
    });
  }
});
/* =========================
   CHALLENGE LEGACY SYNC
   POSTGRESQL SOURCE
========================= */

app.post("/api/challenge/leaderboard/upsert", async (req, res) => {
  const level = normalizeLevel(req.body?.level);

  if (!pool) {
    return res.status(503).json({
      success: false,
      message: "PostgreSQL unavailable"
    });
  }

  try {
    // Ancienne route conservée pour compatibilité.
    // Les points sont maintenant enregistrés
    // uniquement via la session Guest authentifiée.

    const leaderboard =
      await getChallengeLeaderboardFromDatabase(level);

    return res.json({
      success: true,
      level,
      leaderboard
    });

  } catch (error) {
    console.error(
      "Challenge legacy sync error:",
      error.message
    );

    return res.status(503).json({
      success: false,
      message: "Unable to synchronize Challenge"
    });
  }
});
/* =========================
   TOURNAMENT HELPERS
========================= */

function generateRoundRobinMatches(players, tournamentCode) {
  const matches = [];

  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      matches.push({
        id: `${tournamentCode}-M${matches.length + 1}`,

        player1: players[i],
        player2: players[j],

        // Série au meilleur de 7 :
        // le premier à 4 victoires gagne la série
        player1Wins: 0,
        player2Wins: 0,
        gamesPlayed: 0,
        maxGames: 7,
        winsRequired: 4,

        winner: null,
        status: "waiting"
      });
    }
  }

  return matches;
}

function generateTournamentStandings(players) {
  return players.map((name) => ({
    name,
    points: 0,
    seriesPlayed: 0,
    seriesWins: 0,
    seriesLosses: 0,
    gamesWon: 0,
    gamesLost: 0
  }));
}

function syncTournamentSeriesScore(match, tournamentMatch) {
  const player1Score = tournamentMatch.player1Wins || 0;
  const player2Score = tournamentMatch.player2Wins || 0;

  match.matchScore = {
    black:
      match.blackName === tournamentMatch.player1
        ? player1Score
        : player2Score,

    white:
      match.whiteName === tournamentMatch.player1
        ? player1Score
        : player2Score
  };
}

function updateTournamentStandings(tournament, tournamentMatch) {
  // Empêcher de compter deux fois la même série
  if (tournamentMatch.standingsUpdated) {
    return;
  }

  const player1Standing = tournament.standings.find(
    (standing) => standing.name === tournamentMatch.player1
  );

  const player2Standing = tournament.standings.find(
    (standing) => standing.name === tournamentMatch.player2
  );

  if (!player1Standing || !player2Standing) {
    console.log("Tournament standing not found.");
    return;
  }

  player1Standing.seriesPlayed += 1;
  player2Standing.seriesPlayed += 1;

  player1Standing.gamesWon += tournamentMatch.player1Wins;
  player1Standing.gamesLost += tournamentMatch.player2Wins;

  player2Standing.gamesWon += tournamentMatch.player2Wins;
  player2Standing.gamesLost += tournamentMatch.player1Wins;

  if (tournamentMatch.winner === tournamentMatch.player1) {
    player1Standing.seriesWins += 1;
    player1Standing.points += 3;

    player2Standing.seriesLosses += 1;
  } else {
    player2Standing.seriesWins += 1;
    player2Standing.points += 3;

    player1Standing.seriesLosses += 1;
  }

  tournamentMatch.standingsUpdated = true;

  tournament.standings.sort((a, b) => {
    if (b.points !== a.points) {
      return b.points - a.points;
    }

    if (b.seriesWins !== a.seriesWins) {
      return b.seriesWins - a.seriesWins;
    }

    if (b.gamesWon !== a.gamesWon) {
      return b.gamesWon - a.gamesWon;
    }

    
    return a.gamesLost - b.gamesLost;
  });

  saveTournamentToDatabase(tournament).catch((error) => {
    console.error(
      "Tournament standings save error:",
      error
    );
  });
}

function checkTournamentFinished(
  tournament,
  lastFinishedMatch
) {
  if (
    !tournament ||
    !Array.isArray(tournament.matches) ||
    tournament.matches.length === 0
  ) {
    return false;
  }

  // Éviter d'annoncer plusieurs fois le champion
  if (tournament.finished) {
    return true;
  }

  const allSeriesFinished =
    tournament.matches.every(
      (match) =>
        match.status === "finished" &&
        Boolean(match.winner)
    );

  if (!allSeriesFinished) {
    return false;
  }

  tournament.finished = true;
  tournament.finishedAt = Date.now();

  const finalStandings = [
    ...(tournament.standings || [])
  ].sort((a, b) => {
    if (b.points !== a.points) {
      return b.points - a.points;
    }

    if (b.seriesWins !== a.seriesWins) {
      return b.seriesWins - a.seriesWins;
    }

    if (b.gamesWon !== a.gamesWon) {
      return b.gamesWon - a.gamesWon;
    }

    return a.gamesLost - b.gamesLost;
  });

  const champion =
    finalStandings[0]?.name || "—";

  const runnerUp =
    finalStandings[1]?.name || "—";

  const thirdPlace =
    finalStandings[2]?.name || "—";

  const finalMatch = lastFinishedMatch
    ? {
        player1: lastFinishedMatch.player1,
        player2: lastFinishedMatch.player2,
        player1Wins:
          lastFinishedMatch.player1Wins || 0,
        player2Wins:
          lastFinishedMatch.player2Wins || 0,
        winner:
          lastFinishedMatch.winner || champion
      }
    : null;

  
tournament.finalResults = {
  champion,
  runnerUp,
  thirdPlace,
  standings: finalStandings,
  finalMatch
};

saveTournamentToDatabase(tournament).catch((error) => {
  console.error(
    "Tournament final results save error:",
    error
  );
});


  // Envoyer uniquement aux personnes de ce tournoi
  for (
    const connectedSocket
    of io.sockets.sockets.values()
  ) {
    if (
      connectedSocket.tournamentCode ===
      tournament.code
    ) {
      connectedSocket.emit(
        "tournamentFinished",
        {
          tournamentCode:
            tournament.code,

          tournamentName:
            tournament.name,

          organizer:
            tournament.organizer,

          champion,
          runnerUp,
          thirdPlace,

          standings:
            finalStandings,

          finalMatch
        }
      );
    }
  }

  console.log(
    `🏆 Tournament finished: ` +
    `${tournament.code}. ` +
    `Champion: ${champion}`
  );

  return true;
}

function handleTournamentTurnTimeout(matchId) {
  const match = findMatchById(matchId);

  if (
    !match ||
    !match.isTournamentMatch ||
    match.gameOver
  ) {
    return;
  }

  const tournament =
    tournaments.get(match.tournamentCode);

  const tournamentMatch =
    tournament?.matches.find(
      (item) =>
        item.id === match.tournamentMatchId
    );

  if (!tournament || !tournamentMatch) {
    console.log(
      "⚠️ Tournament match not found after timeout."
    );
    return;
  }

  clearTournamentTurnTimer(match);

  // Le joueur dont c’était le tour perd.
  const loserColor =
    match.currentPlayer;

  const winnerColor =
    loserColor === "black"
      ? "white"
      : "black";

  const loserName =
    loserColor === "black"
      ? match.blackName
      : match.whiteName;

  const winnerName =
    winnerColor === "black"
      ? match.blackName
      : match.whiteName;

  match.gameOver = true;

  clearTournamentTurnTimer(match);

  match.winnerName = winnerName;

  tournamentMatch.gamesPlayed += 1;

  if (
    winnerName === tournamentMatch.player1
  ) {
    tournamentMatch.player1Wins += 1;
  } else {
    tournamentMatch.player2Wins += 1;
  }

  syncTournamentSeriesScore(
    match,
    tournamentMatch
  );

  const seriesFinished =
    tournamentMatch.player1Wins >=
      tournamentMatch.winsRequired ||
    tournamentMatch.player2Wins >=
      tournamentMatch.winsRequired;

  if (seriesFinished) {
    tournamentMatch.winner =
      tournamentMatch.player1Wins >=
      tournamentMatch.winsRequired
        ? tournamentMatch.player1
        : tournamentMatch.player2;

    tournamentMatch.status =
      "finished";

    updateTournamentStandings(
      tournament,
      tournamentMatch
    );
    checkTournamentFinished(
  tournament,
  tournamentMatch
);
  }

  stats.totalGamesFinished++;

  io.to(match.id).emit(
    "tournamentTurnExpired",
    {
      loserName,
      winnerName,
      loserColor,
      winnerColor,

      message:
        `⏱️ ${loserName} did not play within 2 minutes. ` +
        `${winnerName} wins the game.`,

      matchScore:
        match.matchScore,

      seriesFinished
    }
  );

  io.to(match.id).emit(
    "gameWon",
    {
      winnerColor,
      winnerName,

      blackName:
        match.blackName,

      whiteName:
        match.whiteName,

      matchScore:
        match.matchScore,

      isTournamentMatch: true,
      seriesFinished,

      winReason: "timeout"
    }
  );

  if (seriesFinished) {
    io.to(match.id).emit(
      "tournamentSeriesFinished",
      {
        winnerName:
          tournamentMatch.winner,

        player1:
          tournamentMatch.player1,

        player2:
          tournamentMatch.player2,

        player1Wins:
          tournamentMatch.player1Wins,

        player2Wins:
          tournamentMatch.player2Wins,

        standings:
          tournament.standings
      }
    );
  }

  saveTournamentToDatabase(tournament)
  .catch((error) => {
    console.error(
      "Tournament timeout save error:",
      error
    );
  });

  io.emit(
  "tournamentUpdated",
  tournament
);

emitMatchState(match);

if (!seriesFinished) {
  setTimeout(() => {
    const currentMatch =
      findMatchById(matchId);

    if (
      !currentMatch ||
      !currentMatch.isTournamentMatch
    ) {
      return;
    }

    clearTournamentTurnTimer(
      currentMatch
    );

    currentMatch.board =
      Array(BOARD_CELLS).fill(null);

    currentMatch.gameOver = false;
    currentMatch.winnerName = null;
    currentMatch.winningCells = [];
    currentMatch.lastMove = null;
    currentMatch.currentPlayer = "black";

    io.to(currentMatch.id).emit(
      "onlineGameReset",
      {
        board: currentMatch.board,
        currentPlayer:
          currentMatch.currentPlayer,
        blackName:
          currentMatch.blackName,
        whiteName:
          currentMatch.whiteName,
        matchScore:
          currentMatch.matchScore,
        isTournamentMatch: true
      }
    );

    io.to(currentMatch.id).emit(
  "tournamentTurnTimerStopped"
);

    emitMatchState(currentMatch);

  }, 5000);

  return;
}

console.log(
  `⏱️ Timeout: ${loserName} lost. ` +
  `${winnerName} wins the game.`
);
}

/* =========================
   TOURNAMENT DISCONNECT
========================= */

function getTournamentReconnectKey(
  tournamentCode,
  tournamentMatchId,
  playerName
) {
  return (
    tournamentCode +
    ":" +
    tournamentMatchId +
    ":" +
    playerName
  );
}

function clearTournamentReconnectTimer(
  tournamentCode,
  tournamentMatchId,
  playerName
) {
  const key =
    getTournamentReconnectKey(
      tournamentCode,
      tournamentMatchId,
      playerName
    );

  const timer =
    tournamentReconnectTimers.get(key);

  if (timer) {
    clearTimeout(timer);
    tournamentReconnectTimers.delete(key);
  }
}

function tournamentBoardHasMove(match) {
  return Boolean(
    match &&
    Array.isArray(match.board) &&
    match.board.some(
      (cell) => cell !== null
    )
  );
}

function resetTournamentGameAfterDisconnect(
  liveMatch,
  tournamentMatch
) {
  if (!liveMatch || !tournamentMatch) {
    return;
  }

  clearTournamentTurnTimer(liveMatch);

  liveMatch.board =
    Array(BOARD_CELLS).fill(null);

  liveMatch.gameOver = false;
  liveMatch.winnerName = null;
  liveMatch.currentPlayer = "black";

  /*
   * Alterner les couleurs comme après
   * une partie normale du tournoi.
   */
  const oldBlackId =
    liveMatch.blackId;

  const oldBlackName =
    liveMatch.blackName;

  liveMatch.blackId =
    liveMatch.whiteId;

  liveMatch.whiteId =
    oldBlackId;

  liveMatch.blackName =
    liveMatch.whiteName;

  liveMatch.whiteName =
    oldBlackName;

  syncTournamentSeriesScore(
    liveMatch,
    tournamentMatch
  );

  io.to(liveMatch.id).emit(
    "onlineGameReset",
    {
      board: liveMatch.board,
      currentPlayer:
        liveMatch.currentPlayer,

      blackName:
        liveMatch.blackName,

      whiteName:
        liveMatch.whiteName,

      gameOver: false,
      winnerName: null,

      spectatorCount:
        getSpectatorCount(
          liveMatch
        ),

      matchScore:
        liveMatch.matchScore,

      isTournamentMatch: true
    }
  );

  io.to(liveMatch.id).emit(
    "tournamentTurnTimerStopped"
  );

  emitMatchState(liveMatch);
}

function finishTournamentSeriesByDisconnect(
  tournament,
  tournamentMatch,
  loserName
) {
  if (
    !tournament ||
    !tournamentMatch ||
    tournamentMatch.status === "finished"
  ) {
    return;
  }

  const winnerName =
    loserName === tournamentMatch.player1
      ? tournamentMatch.player2
      : tournamentMatch.player1;

  clearTournamentReconnectTimer(
    tournament.code,
    tournamentMatch.id,
    loserName
  );

  tournamentMatch.reconnectPending =
    false;

  tournamentMatch.disconnectedPlayer =
    null;

  tournamentMatch.reconnectDeadline =
    null;

  tournamentMatch.winner =
    winnerName;

  tournamentMatch.status =
    "finished";

  tournamentMatch.waitingPlayer =
    null;

  tournamentMatch.forfeit = true;
  tournamentMatch.forfeitLoser =
    loserName;

  updateTournamentStandings(
    tournament,
    tournamentMatch
  );

  checkTournamentFinished(
    tournament,
    tournamentMatch
  );

  const liveMatch =
    tournamentMatch.liveMatchId
      ? findMatchById(
          tournamentMatch.liveMatchId
        )
      : null;

  if (liveMatch) {
    clearTournamentTurnTimer(
      liveMatch
    );

    liveMatch.gameOver = true;
    liveMatch.winnerName =
      winnerName;

    io.to(liveMatch.id).emit(
      "tournamentSeriesFinished",
      {
        winnerName,

        player1:
          tournamentMatch.player1,

        player2:
          tournamentMatch.player2,

        player1Wins:
          tournamentMatch.player1Wins,

        player2Wins:
          tournamentMatch.player2Wins,

        standings:
          tournament.standings,

        winReason:
          "disconnect_forfeit",

        message:
          `${loserName} did not reconnect within 3 minutes. ` +
          `${winnerName} wins the series by forfeit.`
      }
    );

    io.to(liveMatch.id).emit(
      "tournamentSeriesClosed",
      {
        board:
          [...liveMatch.board],

        winnerName,

        player1:
          tournamentMatch.player1,

        player2:
          tournamentMatch.player2,

        player1Wins:
          tournamentMatch.player1Wins,

        player2Wins:
          tournamentMatch.player2Wins,

        matchId:
          liveMatch.id,

        winReason:
          "disconnect_forfeit"
      }
    );

    if (liveMatch.spectators) {
      for (
        const spectatorId
        of liveMatch.spectators
      ) {
        clearSocketMatchId(
          spectatorId
        );
      }
    }

    removeMatchById(
      liveMatch.id
    );
  }

  tournamentMatch.liveMatchId =
    null;

  tournamentMatch.joinedPlayers =
    [];

  tournamentMatch.playerSockets =
    {};

  io.emit(
    "tournamentUpdated",
    tournament
  );

  broadcastMatches();

  console.log(
    `🏳️ ${loserName} lost tournament series ` +
    `${tournamentMatch.id} by disconnect. ` +
    `Winner: ${winnerName}`
  );
}

function startTournamentReconnectTimer(
  tournament,
  tournamentMatch,
  disconnectedPlayer
) {
  clearTournamentReconnectTimer(
    tournament.code,
    tournamentMatch.id,
    disconnectedPlayer
  );

  const deadline =
    Date.now() +
    TOURNAMENT_RECONNECT_TIME_MS;

  tournamentMatch.reconnectPending =
    true;

  tournamentMatch.disconnectedPlayer =
    disconnectedPlayer;

  tournamentMatch.reconnectDeadline =
    deadline;

  const key =
    getTournamentReconnectKey(
      tournament.code,
      tournamentMatch.id,
      disconnectedPlayer
    );

  const timer =
    setTimeout(() => {
      const currentTournament =
        tournaments.get(
          tournament.code
        );

      if (!currentTournament || closingTournaments.has(currentTournament)) {
        return;
      }

      const currentTournamentMatch =
        currentTournament.matches.find(
          (item) =>
            item.id ===
            tournamentMatch.id
        );

      if (
        !currentTournamentMatch ||
        currentTournamentMatch.status ===
          "finished" ||
        !currentTournamentMatch
          .reconnectPending ||
        currentTournamentMatch
          .disconnectedPlayer !==
          disconnectedPlayer
      ) {
        return;
      }

      tournamentReconnectTimers.delete(
        key
      );

      finishTournamentSeriesByDisconnect(
        currentTournament,
        currentTournamentMatch,
        disconnectedPlayer
      );
    }, TOURNAMENT_RECONNECT_TIME_MS);

  tournamentReconnectTimers.set(
    key,
    timer
  );

  io.emit(
    "tournamentUpdated",
    tournament
  );

  console.log(
    `⏳ ${disconnectedPlayer} has 3 minutes ` +
    `to reconnect to tournament ${tournament.code}.`
  );
}

function clearTournamentReconnectOnReturn(
  tournament,
  playerName
) {
  if (
    !tournament ||
    !Array.isArray(tournament.matches)
  ) {
    return;
  }

  const tournamentMatch =
    tournament.matches.find(
      (match) =>
        match.reconnectPending === true &&
        match.disconnectedPlayer ===
          playerName &&
        match.status !== "finished"
    );

  if (!tournamentMatch) {
    return;
  }

  clearTournamentReconnectTimer(
    tournament.code,
    tournamentMatch.id,
    playerName
  );

  tournamentMatch.reconnectPending =
    false;

  tournamentMatch.disconnectedPlayer =
    null;

  tournamentMatch.reconnectDeadline =
    null;

  io.emit(
    "tournamentUpdated",
    tournament
  );

  console.log(
    `✅ ${playerName} reconnected before ` +
    `the 3 minute tournament limit.`
  );
}

function handleTournamentDisconnect(
  socket
) {
  const tournamentCode =
    String(
      socket.tournamentCode || ""
    )
      .trim()
      .toUpperCase();

  const playerName =
    sanitizeName(
      socket.tournamentPlayerName
    );

  const tournamentMatchId =
    socket.tournamentMatchId;

  if (
    !tournamentCode ||
    !playerName ||
    !tournamentMatchId
  ) {
    return false;
  }

  const tournament =
    tournaments.get(
      tournamentCode
    );

  if (!tournament) {
    return false;
  }

  /*
   * L'organisateur n'est pas joueur.
   */
  if (
    playerName ===
    tournament.organizer
  ) {
    return false;
  }

  const tournamentMatch =
    tournament.matches.find(
      (item) =>
        item.id ===
        tournamentMatchId
    );

  if (
    !tournamentMatch ||
    tournamentMatch.status === "finished"
  ) {
    return false;
  }

  const liveMatch =
    tournamentMatch.liveMatchId
      ? findMatchById(
          tournamentMatch.liveMatchId
        )
      : null;

  const boardHasMove =
    tournamentBoardHasMove(
      liveMatch
    );

  /*
   * La série est commencée si :
   *
   * 1. au moins une partie a déjà été jouée
   * OU
   * 2. un pion existe sur la grille actuelle.
   */
  const seriesStarted =
    tournamentMatch.gamesPlayed > 0 ||
    boardHasMove;

  /*
   * Retirer uniquement le socket déconnecté
   * de la room logique de la série.
   */
  if (
    Array.isArray(
      tournamentMatch.joinedPlayers
    )
  ) {
    tournamentMatch.joinedPlayers =
      tournamentMatch.joinedPlayers.filter(
        (name) =>
          name !== playerName
      );
  }

  if (
    tournamentMatch.playerSockets
  ) {
    delete tournamentMatch
      .playerSockets[playerName];
  }

  const opponentName =
    playerName ===
      tournamentMatch.player1
      ? tournamentMatch.player2
      : tournamentMatch.player1;

  tournamentMatch.status =
    "waiting";

  /*
   * L'adversaire connecté est celui qui attend.
   * Le joueur qui revient verra alors
   * "Join <opponent>".
   */
  tournamentMatch.waitingPlayer =
    opponentName;

  if (liveMatch) {
    clearTournamentTurnTimer(
      liveMatch
    );

    io.to(liveMatch.id).emit(
      "tournamentTurnTimerStopped"
    );
  }

  /*
   * Si la série n'a jamais commencé,
   * aucune pénalité et aucun timer de 3 minutes.
   */
  if (!seriesStarted) {
    io.emit(
      "tournamentUpdated",
      tournament
    );

    console.log(
      `ℹ️ ${playerName} disconnected before ` +
      `the tournament series started.`
    );

    return true;
  }

  /*
   * Si un pion était déjà posé,
   * le joueur perd immédiatement
   * cette partie.
   */
  if (
    boardHasMove &&
    liveMatch &&
    !liveMatch.gameOver
  ) {
    const winnerName =
      opponentName;

    const winnerColor =
      liveMatch.blackName ===
        winnerName
        ? "black"
        : "white";

    liveMatch.gameOver = true;
    liveMatch.winnerName =
      winnerName;

    tournamentMatch.gamesPlayed +=
      1;

    if (
      winnerName ===
      tournamentMatch.player1
    ) {
      tournamentMatch.player1Wins +=
        1;
    } else {
      tournamentMatch.player2Wins +=
        1;
    }

    syncTournamentSeriesScore(
      liveMatch,
      tournamentMatch
    );

    stats.totalGamesFinished++;

    const seriesFinished =
      tournamentMatch.player1Wins >=
        tournamentMatch.winsRequired ||
      tournamentMatch.player2Wins >=
        tournamentMatch.winsRequired;

    if (seriesFinished) {
      tournamentMatch.winner =
        winnerName;

      tournamentMatch.status =
        "finished";

      tournamentMatch.waitingPlayer =
        null;

      updateTournamentStandings(
        tournament,
        tournamentMatch
      );

      checkTournamentFinished(
        tournament,
        tournamentMatch
      );
    }

    io.to(liveMatch.id).emit(
      "gameWon",
      {
        winnerColor,
        winnerName,

        blackName:
          liveMatch.blackName,

        whiteName:
          liveMatch.whiteName,

        matchScore:
          liveMatch.matchScore,

        isTournamentMatch: true,

        seriesFinished,

        winReason:
          "disconnect"
      }
    );

    if (seriesFinished) {
      io.to(liveMatch.id).emit(
        "tournamentSeriesFinished",
        {
          winnerName,

          player1:
            tournamentMatch.player1,

          player2:
            tournamentMatch.player2,

          player1Wins:
            tournamentMatch.player1Wins,

          player2Wins:
            tournamentMatch.player2Wins,

          standings:
            tournament.standings,

          winReason:
            "disconnect"
        }
      );

      saveTournamentToDatabase(tournament)
    .catch((error) => {
        console.error(
            "Tournament disconnect save error:",
            error
        );
    });

      io.emit(
        "tournamentUpdated",
        tournament
      );

      emitMatchState(
        liveMatch
      );

      /*
       * La déconnexion a donné la 4e victoire.
       * La série est déjà terminée :
       * pas besoin d'attendre 3 minutes.
       */
      return true;
    }

    /*
     * Préparer la prochaine partie,
     * mais NE PAS lancer le timer 2 minutes.
     * On attend le retour du joueur.
     */
    resetTournamentGameAfterDisconnect(
      liveMatch,
      tournamentMatch
    );

    tournamentMatch.status =
      "waiting";

    tournamentMatch.waitingPlayer =
      opponentName;
  }

  /*
   * La série est commencée et n'est pas
   * encore terminée :
   * 3 minutes pour revenir.
   */
  startTournamentReconnectTimer(
    tournament,
    tournamentMatch,
    playerName
  );

  saveTournamentToDatabase(tournament)
    .catch((error) => {
        console.error(
            "Tournament reconnect save error:",
            error
        );
    });

  return true;
}
/* =========================
   SOCKET.IO
========================= */

io.on("connection", (socket) => {
  officialAdmin.register(socket);
  stats.totalConnections++;

  const today = getToday();

  if (!stats.dailyConnections[today]) {
    stats.dailyConnections[today] = 0;
  }

  stats.dailyConnections[today]++;

  console.log("🟢 New connection:", socket.id);
  logStats();

  socket.matchId = null;
  socket.challengePlayerName = null;
  socket.isAdmin = false;
  socket.challengePlayerId = null;
  socket.challengeLevel = null;

  socket.tournamentCode = null;
  socket.tournamentMatchId = null;
  socket.tournamentRoomId = null;
  socket.tournamentPlayerName = null;
  socket.tournamentChatRoom = null;

  socket.emit(
    "publicMatches",
    buildSafeMatchesForSocket(socket.id)
  );

  console.log("👥 Players online:", onlinePlayers.size);

  broadcastPlayers();
  broadcastMatches();

  // ===============================
// REGISTER ONLINE PLAYER
// ===============================

socket.on("registerOnlinePlayer", ({ playerId, name }) => {
  const cleanName = sanitizeName(name);
  const cleanPlayerId = normalizePlayerId(playerId);

  console.log(
    "📥 registerOnlinePlayer received:",
    cleanName,
    cleanPlayerId,
    socket.id
  );

  if (!cleanName) {
    socket.emit(
      "errorMessage",
      "Please enter a valid player name."
    );
    return;
  }

  if (!cleanPlayerId) {
    socket.emit(
      "errorMessage",
      "Invalid player ID."
    );
    return;
  }

  /*
   * Ce socket est déjà enregistré.
   */
  const existingPlayer = onlinePlayers.get(socket.id);

  if (existingPlayer) {
    existingPlayer.name = cleanName;
    existingPlayer.playerId = cleanPlayerId;

    if (existingPlayer.status !== "playing") {
      existingPlayer.status = "available";
    }

    socket.onlinePlayerId = cleanPlayerId;

    broadcastPlayers();
    broadcastMatches();

    console.log(
      `✅ Online player updated: ${cleanName} (${socket.id})`
    );

    return;
  }

  /*
   * Chercher le même joueur avec son playerId permanent.
   */
  let previousPlayer = null;
  let previousSocketId = null;

  for (const [savedSocketId, savedPlayer] of onlinePlayers.entries()) {
    if (
      savedPlayer &&
      savedPlayer.playerId === cleanPlayerId &&
      savedSocketId !== socket.id
    ) {
      previousPlayer = savedPlayer;
      previousSocketId = savedSocketId;
      break;
    }
  }

  /*
   * Si le joueur vient simplement de changer de page,
   * retirer l'ancien socket de la liste.
   */
  if (
    previousPlayer &&
    previousSocketId &&
    previousPlayer.status !== "playing"
  ) {
    onlinePlayers.delete(previousSocketId);
  }

  /*
   * Enregistrer le joueur avec le nouveau socket,
   * mais conserver son identité permanente.
   */
  const player = {
    id: socket.id,
    playerId: cleanPlayerId,
    name: cleanName,
    code:
      previousPlayer && previousPlayer.code
        ? previousPlayer.code
        : generatePlayerCode(),
    status: "available"
  };

  onlinePlayers.set(socket.id, player);

  socket.onlinePlayerId = cleanPlayerId;

  console.log(
    `✅ Online player registered: ${player.name}#${player.code}`
  );

  console.log(
    "👥 Players online:",
    onlinePlayers.size
  );

  broadcastPlayers();
  broadcastMatches();
});

// ===============================
// ADMIN LOGIN
// ===============================

socket.on(
  "adminLogin",
  ({ password }) => {

    if (
      !canPerformAction(
        socket,
        "adminLogin",
        1000
      )
    ) {
      socket.emit("adminError", {
        message:
          "Please wait before trying again."
      });
      return;
    }

    const enteredPassword =
      String(password || "");

    if (
      !ADMIN_PASSWORD ||
      enteredPassword !== ADMIN_PASSWORD
    ) {
      socket.isAdmin = false;

      socket.emit("adminError", {
        message:
          "Invalid admin password."
      });

      return;
    }

    socket.isAdmin = true;

    socket.emit(
      "adminLoginSuccess",
      {
        success: true
      }
    );

    console.log(
      "🛡️ Admin authenticated:",
      socket.id
    );
  }
);

// ===============================
// ADMIN - RESET CHALLENGE DATA
// ===============================
// ===============================
// ADMIN - RESET CHALLENGE DATA
// ===============================

socket.on(
  "adminResetChallengeData",
  async () => {
    if (!socket.isAdmin) {
      socket.emit("adminError", {
        message:
          "Admin access required."
      });

      return;
    }

    if (!pool) {
      socket.emit("adminError", {
        message:
          "PostgreSQL is not available."
      });

      return;
    }

    const client =
      await pool.connect();

    try {
      console.log(
        "🔄 Admin Challenge reset started..."
      );

      /*
       * Tout le reset PostgreSQL est fait
       * dans une seule transaction.
       */
      await client.query("BEGIN");

      /*
       * 1. Supprimer toutes les statistiques
       * Challenge permanentes.
       */
      await client.query(`
        TRUNCATE TABLE
          guest_challenge_stats
        RESTART IDENTITY
      `);

      /*
       * 2. Effacer également les anciens noms
       * Challenge du serveur.
       *
       * On garde les Guest ID afin que la session
       * du joueur reste valide.
       */
      await client.query(`
        UPDATE guest_players
        SET
          display_name = 'Guest',
          updated_at = NOW()
      `);

      /*
       * 3. Augmenter la version permanente
       * du reset.
       */
      const resetVersion =
        await incrementChallengeResetVersion(
          client
        );

      await client.query("COMMIT");

      console.log(
        "✅ PostgreSQL Challenge data reset."
      );

      /*
       * 4. Nettoyer également l'ancien
       * leaderboard temporaire en mémoire.
       */
      VALID_LEVELS.forEach(
        (level) => {
          challengeLeaderboards[level] =
            [];
        }
      );

      /*
       * 5. Nettoyer l'identité Challenge
       * de tous les sockets déjà connectés.
       *
       * Aucun joueur n'a besoin de se
       * déconnecter ou reconnecter.
       */
      for (
        const connectedSocket
        of io.sockets.sockets.values()
      ) {
        connectedSocket.challengePlayerId =
          null;

        connectedSocket.challengePlayerName =
          null;

        connectedSocket.challengeLevel =
          null;
      }

      const resetAt =
        Date.now();

      /*
       * 6. Informer IMMÉDIATEMENT tous
       * les joueurs actuellement connectés.
       */
      io.emit(
        "challengeGlobalReset",
        {
          version:
            resetVersion,

          resetVersion:
            resetVersion,

          resetAt
        }
      );

      console.log(
        `♻️ Challenge global reset broadcast • version ${resetVersion}`
      );

      /*
       * 7. Envoyer les 5 classements vides.
       *
       * PostgreSQL est la source permanente.
       */
      for (
        const level of VALID_LEVELS
      ) {
        await broadcastChallengeLeaderboard(
          level
        );
      }

      /*
       * 8. Confirmation pour l'admin.
       */
      socket.emit(
        "adminChallengeReset",
        {
          success: true,

          version:
            resetVersion,

          resetAt,

          message:
            "✅ All Challenge data has been reset."
        }
      );

      console.log(
        `✅ Admin Challenge reset completed • version ${resetVersion}`
      );

    } catch (error) {
      try {
        await client.query(
          "ROLLBACK"
        );
      } catch (_) {
        // Rien à faire.
      }

      console.error(
        "❌ Admin Challenge reset error:",
        error.message
      );

      socket.emit(
        "adminError",
        {
          message:
            "Challenge reset failed: " +
            error.message
        }
      );
    } finally {
      client.release();
    }
  }
);

socket.on("getAvailableTournaments", () => {
  sendTournamentMemberships(socket);
  socket.emit(
    "tournamentAvailableUpdated",
    getAvailableTournaments()
  );
});

  // ===============================
  // CREATE TOURNAMENT
  // ===============================
 
socket.on(
  "createTournament",
  async ({ name, code, playerName }) => {
    const identity = getTournamentIdentity(socket);

if (!identity) {
  socket.emit("tournamentError", {
    message: "Unable to identify your device. Please reload the game."
  });
  return;
}

      const cleanCode = String(code || "")
        .trim()
        .toUpperCase();
      if (socket.tournamentMatchId && socket.tournamentCode !== cleanCode) {
        socket.emit("tournamentError", {message: "Finish or leave your current match before opening another tournament."});
        return;
      }


      const cleanTournamentName = String(name || "")
        .trim()
        .slice(0, 50);

      const cleanPlayerName = sanitizeName(playerName);

      if (!cleanCode) {
        socket.emit("tournamentError", {
          message: "Tournament code is required."
        });
        return;
      }

      if (!cleanPlayerName) {
        socket.emit("tournamentError", {
          message: "Player name is required."
        });
        return;
      }

      if (tournaments.has(cleanCode)) {
        socket.emit("tournamentError", {
          message: "This tournament code already exists."
        });
        return;
      }

      const tournament = {
        name: cleanTournamentName || "Gomoku Tournament",
        code: cleanCode,

        organizer: cleanPlayerName,
creator: cleanPlayerName,

// L’organisateur est l’arbitre.
// Il n’est pas ajouté aux joueurs.
organizerSocketId: socket.id,
players: [],

started: false,
        locked: false,

        matches: [],
        standings: [],

        createdAt: Date.now()
      };

      
tournamentIdentities.set(cleanCode, {
  organizer: identity,
  players: {}
});

tournaments.set(cleanCode, tournament);


try {
  await saveTournamentToDatabase(tournament);
} catch (error) {
  tournaments.delete(cleanCode);
tournamentIdentities.delete(cleanCode);


  console.error(
    "Tournament save error:", error
  );

  socket.emit("tournamentError", {
    message: "Unable to save tournament. Please try again."
  });

  return;
}


      socket.tournamentCode = cleanCode;
socket.tournamentPlayerName = cleanPlayerName;

const tournamentChatRoom =
  `tournament-chat-${cleanCode}`;

socket.join(tournamentChatRoom);

socket.tournamentChatRoom =
  tournamentChatRoom;

      socket.emit("tournamentCreated", {
        success: true,
        tournament,
        playerName: cleanPlayerName,
        role: "player"
      });

      io.emit("tournamentUpdated", tournament);

      broadcastAvailableTournaments();

      console.log(
        `🏆 Tournament created: ${cleanCode} by ${cleanPlayerName}`
      );
    }
  );

  // ===============================
  // JOIN TOURNAMENT
  // ===============================

  
socket.on(
  "joinTournament",
  async ({ code, playerName }) => {

      const cleanCode = String(code || "")
        .trim()
        .toUpperCase();
      if (socket.tournamentMatchId && socket.tournamentCode !== cleanCode) {
        socket.emit("tournamentError", {message: "Finish or leave your current match before opening another tournament."});
        return;
      }


      const cleanPlayerName = sanitizeName(playerName);

      if (!cleanCode || !cleanPlayerName) {
        socket.emit("tournamentError", {
          message: "Tournament code and player name are required."
        });
        return;
      }

      const tournament = tournaments.get(cleanCode);

      if (!tournament || closingTournaments.has(tournament)) {
        socket.emit("tournamentError", {
          message: "Tournament not found."
        });
        return;
      }

    const identity = getTournamentIdentity(socket);
const identities = tournamentIdentities.get(cleanCode);

if (!identity || !identities?.organizer) {
  socket.emit("tournamentError", {
    message: "Tournament identity unavailable."
  });
  return;
}

// Only the real organizer can reconnect as organizer.
if (identities.organizer === identity) {
  tournament.organizerSocketId = socket.id;

  socket.tournamentCode = cleanCode;
  socket.tournamentPlayerName =
    tournament.organizer;

  if (socket.tournamentChatRoom) socket.leave(socket.tournamentChatRoom);
  socket.tournamentChatRoom = `tournament-chat-${cleanCode}`;
  socket.join(socket.tournamentChatRoom);
  socket.emit("tournamentJoined", {
    success: true,
    tournament,
    role: "organizer"
  });

  return;
}
const registeredPlayers = identities.players || {};

const registeredName = Object.keys(registeredPlayers)
  .find(name => registeredPlayers[name] === identity);

if (registeredName && registeredName !== cleanPlayerName) {
  socket.emit("tournamentError", {
    message: `You are already registered as ${registeredName}.`
  });
  return;
}

if (
  cleanPlayerName === tournament.organizer ||
  (
    tournament.players.includes(cleanPlayerName) &&
    registeredPlayers[cleanPlayerName] !== identity
  )
) {
  socket.emit("tournamentError", {
    message: "This player name is already taken."
  });
  return;
}

      if (
        tournament.locked &&
        !tournament.players.includes(cleanPlayerName)
      ) {
        socket.emit("tournamentError", {
          message: "Tournament has already started."
        });
        return;
      }

      if (
        tournament.players.length >= 10 &&
        !tournament.players.includes(cleanPlayerName)
      ) {
        socket.emit("tournamentError", {
          message: "Tournament is full. Maximum 10 players."
        });
        return;
      }

      
if (!tournament.players.includes(cleanPlayerName)) {
  tournament.players.push(cleanPlayerName);
identities.players = registeredPlayers;
Object.defineProperty(registeredPlayers, cleanPlayerName, {
  value: identity,
  enumerable: true,
  configurable: true,
  writable: true
});


  try {
    await saveTournamentToDatabase(tournament);
  } catch (error) {
    tournament.players = tournament.players.filter(
      (name) => name !== cleanPlayerName
    );
delete registeredPlayers[cleanPlayerName];
    console.error(
      "Tournament player save error:", error
    );

    socket.emit("tournamentError", {
      message: "Unable to save registration. Please try again."
    });

    return;
  }
}


      socket.tournamentCode = cleanCode;
      socket.tournamentPlayerName = cleanPlayerName;

      clearTournamentReconnectOnReturn(
  tournament,
  cleanPlayerName
);

      /*
 * Quitter une ancienne room de tournoi
 * avant d’entrer dans la nouvelle.
 */
if (
  socket.tournamentChatRoom &&
  socket.tournamentChatRoom !==
    `tournament-chat-${cleanCode}`
) {
  socket.leave(
    socket.tournamentChatRoom
  );
}

const tournamentChatRoom =
  `tournament-chat-${cleanCode}`;

socket.join(tournamentChatRoom);

socket.tournamentChatRoom =
  tournamentChatRoom;

      socket.emit("tournamentJoined", {
        success: true,
        tournament
      });

      io.emit("tournamentUpdated", tournament);

      broadcastAvailableTournaments();

      console.log(
        `🏆 ${cleanPlayerName} joined tournament ${cleanCode}`
      );
    }
  );

  // ===============================
  // START TOURNAMENT
  // ===============================

  
socket.on(
  "startTournament",
  async ({ code, playerName }) => {
      const cleanCode = String(code || "")
        .trim()
        .toUpperCase();

      const cleanPlayerName = sanitizeName(playerName);

      const tournament = tournaments.get(cleanCode);

      if (!tournament || closingTournaments.has(tournament)) {
        socket.emit("tournamentError", {
          message: "Tournament not found."
        });
        return;
      }

      const identity = getTournamentIdentity(socket);
const identities = tournamentIdentities.get(cleanCode);

if (
  !identity ||
  identities?.organizer !== identity
) {
  socket.emit("tournamentError", {
    message:
      "Only the tournament organizer can start the tournament."
  });
  return;
}

      if (tournament.started) {
        socket.emit("tournamentError", {
          message: "Tournament already started."
        });
        return;
      }

      if (tournament.players.length < 2) {
        socket.emit("tournamentError", {
          message: "At least 2 players are required."
        });
        return;
      }

      tournament.started = true;
      tournament.locked = true;

      tournament.matches = generateRoundRobinMatches(
        tournament.players,
        tournament.code
      );

      
tournament.standings = generateTournamentStandings(
  tournament.players
);

try {
  await saveTournamentToDatabase(tournament);
} catch (error) {
  tournament.started = false;
  tournament.locked = false;
  tournament.matches = [];
  tournament.standings = [];

  console.error(
    "Tournament start save error:", error
  );

  socket.emit("tournamentError", {
    message: "Unable to start tournament. Please try again."
  });

  return;
}

      io.emit("tournamentStarted", tournament);
      io.emit("tournamentUpdated", tournament);

      broadcastAvailableTournaments();

      console.log(
        `🏆 Tournament ${cleanCode} started with ` +
        `${tournament.players.length} players and ` +
        `${tournament.matches.length} series.`
      );
    }
  );

  // ===============================
// CLOSE TOURNAMENT
// ===============================


async function closeTournamentRequest({ code } = {}, admin = false) {
    const errorEvent = admin ? "adminError" : "tournamentError";
    if (admin && !socket.isAdmin) return socket.emit(errorEvent, {message: "Admin access required."});
    const cleanCode =
      String(code || "")
        .trim()
        .toUpperCase();

    if (!cleanCode) {
      socket.emit(
        errorEvent,
        {
          message:
            "Tournament code is required."
        }
      );

      return;
    }

    const tournament =
      tournaments.get(cleanCode);

    if (!tournament) {
      socket.emit(
        errorEvent,
        {
          message:
            "Tournament not found or already closed."
        }
      );

      return;
    }

    /*
     * Vérification importante :
     * seul l’organisateur peut fermer
     * le tournoi.
     */
    const identity = getTournamentIdentity(socket);
const identities = tournamentIdentities.get(cleanCode);

if (
  !admin && (!identity ||
  identities?.organizer !== identity)
) {
      socket.emit(
        errorEvent,
        {
          message:
            "Only the organizer can close the tournament."
        }
      );

      return;
    }

    /*
     * Le tournoi doit être complètement
     * terminé avant sa fermeture.
     */
    // Organizer may cancel an unfinished tournament as well.
    const wasFinished = Boolean(tournament.finished);

    /*
     * Informer tous les utilisateurs
     * enregistrés dans ce tournoi.
     */

try {
  await deleteTournamentFromDatabase(cleanCode);
} catch (error) {
  console.error("Tournament delete error:", error);

  socket.emit(errorEvent, {
    message: "Unable to close tournament. Please try again."
  });

  return;
}

    // Notify every connected client, including members viewing another tournament.
    io.emit("tournamentClosed", {
      tournamentCode: cleanCode,
      message: wasFinished ? "🏁 The organizer closed the tournament." : "🏁 The organizer cancelled the tournament."
    });
    for (const item of tournament.matches || []) {
      for (const name of [item.player1, item.player2]) {
        clearTournamentReconnectTimer(cleanCode, item.id, name);
      }
    }

    /*
     * Supprimer toutes les parties actives
     * appartenant à ce tournoi.
     */
    for (
      let i = publicMatches.length - 1;
      i >= 0;
      i--
    ) {
      const match =
        publicMatches[i];

      if (
        !match.isTournamentMatch ||
        match.tournamentCode !== cleanCode
      ) {
        continue;
      }

      clearTournamentTurnTimer(match);

      leaveMatchRoom(
        match.blackId,
        match.id
      );

      leaveMatchRoom(
        match.whiteId,
        match.id
      );

      clearTournamentSocketMatch(
        match.blackId
      );

      clearTournamentSocketMatch(
        match.whiteId
      );

      if (match.spectators) {
        for (
          const spectatorId
          of match.spectators
        ) {
          leaveMatchRoom(
            spectatorId,
            match.id
          );

          clearSocketMatchId(
            spectatorId
          );
        }
      }

      publicMatches.splice(i, 1);
    }

    /*
     * Nettoyer les informations du tournoi
     * sur chaque socket.
     */
    for (
      const connectedSocket
      of io.sockets.sockets.values()
    ) {
      if (
        connectedSocket.tournamentCode !==
        cleanCode
      ) {
        continue;
      }

      if (
  connectedSocket.tournamentChatRoom
) {
  connectedSocket.leave(
    connectedSocket.tournamentChatRoom
  );
}
connectedSocket.tournamentCode =
        null;

      connectedSocket.tournamentMatchId =
        null;

      connectedSocket.tournamentRoomId =
        null;

      connectedSocket.tournamentPlayerName =
        null;

      connectedSocket.tournamentChatRoom =
        null;

      connectedSocket.matchId =
        null;
    }

    tournaments.delete(cleanCode);
    tournamentIdentities.delete(cleanCode);
    broadcastAvailableTournaments();
    for (const peer of io.sockets.sockets.values()) sendTournamentMemberships(peer);

    broadcastMatches();
    broadcastPlayers();

    console.log(
  `🏁 Tournament closed: ${cleanCode} ` +
  `by ${admin ? "administrator" : tournament.organizer}`
);
    if (admin) socket.emit("adminTournamentClosed", {code: cleanCode, message: "Tournament closed."});
  }
  socket.on("closeTournament", payload => closeTournamentRequest(payload));
  socket.on("adminCloseTournament", payload => closeTournamentRequest(payload, true));

  // ===============================
  // JOIN TOURNAMENT MATCH ROOM
  // ===============================

  socket.on(
    "joinTournamentMatch",
    ({ tournamentCode, matchId, playerName }) => {
      const cleanCode = String(tournamentCode || "")
        .trim()
        .toUpperCase();
      if (socket.tournamentMatchId && socket.tournamentCode !== cleanCode) {
        socket.emit("tournamentError", {message: "Finish or leave your current match before opening another tournament."});
        return;
      }


      const cleanMatchId = String(matchId || "").trim();
      const cleanPlayerName = sanitizeName(playerName);

      const tournament = tournaments.get(cleanCode);

      if (!tournament || closingTournaments.has(tournament)) {
        socket.emit("tournamentError", {
          message: "Tournament not found."
        });
        return;
      }

      if (!tournament.started) {
        socket.emit("tournamentError", {
          message: "Tournament has not started yet."
        });
        return;
      }

      const tournamentMatch = tournament.matches.find(
        (match) => match.id === cleanMatchId
      );

      if (!tournamentMatch) {
        socket.emit("tournamentError", {
          message: "Tournament match not found."
        });
        return;
      }

      if (tournamentMatch.winner) {
        socket.emit("tournamentError", {
          message: "This tournament series is already finished."
        });
        return;
      }

      const identity = getTournamentIdentity(socket);
const identities = tournamentIdentities.get(cleanCode);

if (
  !identity ||
  !identities?.players ||
  !Object.hasOwn(identities.players, cleanPlayerName) ||
  identities.players[cleanPlayerName] !== identity
) {
  socket.emit("tournamentError", {
    message: "You are not authorized to play as this player."
  });
  return;
}


      const isPlayer1 =
        tournamentMatch.player1 === cleanPlayerName;

      const isPlayer2 =
        tournamentMatch.player2 === cleanPlayerName;

      if (!isPlayer1 && !isPlayer2) {
        socket.emit("tournamentError", {
          message: "You are not a player in this match."
        });
        return;
      }

      const roomId =
        `tournament-${cleanCode}-${tournamentMatch.id}`;

      if (!tournamentMatch.playerSockets) {
        tournamentMatch.playerSockets = {};
      }

      if (!Array.isArray(tournamentMatch.joinedPlayers)) {
        tournamentMatch.joinedPlayers = [];
      }

      tournamentMatch.playerSockets[cleanPlayerName] =
        socket.id;

      if (
        !tournamentMatch.joinedPlayers.includes(
          cleanPlayerName
        )
      ) {
        tournamentMatch.joinedPlayers.push(
          cleanPlayerName
        );
      }

      socket.join(roomId);

      socket.tournamentCode = cleanCode;
      socket.tournamentMatchId = tournamentMatch.id;
      socket.tournamentRoomId = roomId;
      socket.tournamentPlayerName = cleanPlayerName;

      if (tournamentMatch.joinedPlayers.length < 2) {
  tournamentMatch.status = "waiting";
  tournamentMatch.waitingPlayer =
    cleanPlayerName;

  const opponentName =
    cleanPlayerName === tournamentMatch.player1
      ? tournamentMatch.player2
      : tournamentMatch.player1;

  const opponentSocketId =
    findTournamentPlayerSocketId(
      cleanCode,
      opponentName
    );

  // Confirmer au premier joueur qu’il attend
  socket.emit(
    "tournamentMatchRoomUpdated",
    {
      tournamentCode: cleanCode,
      roomId,
      match: tournamentMatch,
      ready: false,
      waitingPlayer: cleanPlayerName,
      opponentName
    }
  );

  socket.emit(
    "tournamentWaitingForOpponent",
    {
      tournamentCode: cleanCode,
      matchId: tournamentMatch.id,
      playerName: cleanPlayerName,
      opponentName
    }
  );

  // Avertir directement l’adversaire
  if (opponentSocketId) {
    io.to(opponentSocketId).emit(
      "tournamentOpponentWaiting",
      {
        tournamentCode: cleanCode,
        matchId: tournamentMatch.id,
        waitingPlayer: cleanPlayerName,
        opponentName,
        player1: tournamentMatch.player1,
        player2: tournamentMatch.player2
      }
    );
  }

  io.emit("tournamentUpdated", tournament);

  console.log(
    `⏳ ${cleanPlayerName} is waiting for ` +
    `${opponentName} in ${roomId}`
  );

  return;
}

      const player1SocketId =
        tournamentMatch.playerSockets[
          tournamentMatch.player1
        ];

      const player2SocketId =
        tournamentMatch.playerSockets[
          tournamentMatch.player2
        ];

      const player1Socket =
        io.sockets.sockets.get(player1SocketId);

      const player2Socket =
        io.sockets.sockets.get(player2SocketId);

      if (!player1Socket || !player2Socket) {
        tournamentMatch.status = "waiting";

        socket.emit("tournamentError", {
          message: "The second player is not connected yet."
        });

        return;
      }

      tournamentMatch.status = "playing";
      tournamentMatch.waitingPlayer = null;

      let liveMatch = tournamentMatch.liveMatchId
        ? findMatchById(tournamentMatch.liveMatchId)
        : null;

      if (!liveMatch) {
        liveMatch = {
          id: roomId,

          blackId: player1SocketId,
          whiteId: player2SocketId,

          blackName: tournamentMatch.player1,
          whiteName: tournamentMatch.player2,

          board: Array(BOARD_CELLS).fill(null),
          currentPlayer: "black",
          nextStarterId: player2SocketId,

          gameOver: false,
          winnerName: null,

          spectators: new Set(),

          matchScore: {
            black: tournamentMatch.player1Wins || 0,
            white: tournamentMatch.player2Wins || 0
          },

          isTournamentMatch: true,
          tournamentCode: cleanCode,
          tournamentMatchId: tournamentMatch.id
        };

        publicMatches.push(liveMatch);

        tournamentMatch.liveMatchId = liveMatch.id;

        stats.totalGamesStarted++;

        console.log("🎮 Tournament game created");
        logStats();
      } else {
  /*
   * Préserver les couleurs actuelles
   * après une reconnexion.
   */
  liveMatch.blackId =
    liveMatch.blackName ===
      tournamentMatch.player1
      ? player1SocketId
      : player2SocketId;

  liveMatch.whiteId =
    liveMatch.whiteName ===
      tournamentMatch.player1
      ? player1SocketId
      : player2SocketId;
        if (liveMatch.restoredFromDatabase) {
    liveMatch.nextStarterId =
      liveMatch.nextStarterName === liveMatch.blackName
        ? liveMatch.blackId
        : liveMatch.whiteId;

    
if (liveMatch.gameOver) {
  liveMatch.board = Array(BOARD_CELLS).fill(null);

  liveMatch.gameOver = false;
  liveMatch.winnerName = null;
  liveMatch.winningCells = [];
  liveMatch.lastMove = null;

  [liveMatch.blackId, liveMatch.whiteId] =
    [liveMatch.whiteId, liveMatch.blackId];

  [liveMatch.blackName, liveMatch.whiteName] =
    [liveMatch.whiteName, liveMatch.blackName];

  liveMatch.currentPlayer = "black";
  liveMatch.nextStarterId = liveMatch.whiteId;

  syncTournamentSeriesScore(
    liveMatch,
    tournamentMatch
  );
}

liveMatch.restoredFromDatabase = false;

  }
}

      joinMatchRoom(player1SocketId, liveMatch.id);
      joinMatchRoom(player2SocketId, liveMatch.id);

      setSocketMatchId(player1SocketId, liveMatch.id);
      setSocketMatchId(player2SocketId, liveMatch.id);

      const player1Color =
  liveMatch.blackName ===
    tournamentMatch.player1
    ? "black"
    : "white";

const player2Color =
  player1Color === "black"
    ? "white"
    : "black";

      io.to(player1SocketId).emit("gameStart", {
        matchId: liveMatch.id,
        color: player1Color,
        opponentName: tournamentMatch.player2,

        blackName: liveMatch.blackName,
        whiteName: liveMatch.whiteName,

        board: liveMatch.board,
        currentPlayer: liveMatch.currentPlayer,
        gameOver: liveMatch.gameOver,
        winnerName: liveMatch.winnerName,

        spectatorCount: getSpectatorCount(liveMatch),
        matchScore: liveMatch.matchScore,

        isTournamentMatch: true,
        tournamentCode: cleanCode,
        tournamentMatchId: tournamentMatch.id
      });

      io.to(player2SocketId).emit("gameStart", {
        matchId: liveMatch.id,
        color: player2Color,
        opponentName: tournamentMatch.player1,

        blackName: liveMatch.blackName,
        whiteName: liveMatch.whiteName,

        board: liveMatch.board,
        currentPlayer: liveMatch.currentPlayer,
        gameOver: liveMatch.gameOver,
        winnerName: liveMatch.winnerName,

        spectatorCount: getSpectatorCount(liveMatch),
        matchScore: liveMatch.matchScore,

        isTournamentMatch: true,
        tournamentCode: cleanCode,
        tournamentMatchId: tournamentMatch.id
      });

      io.to(roomId).emit(
        "tournamentMatchRoomUpdated",
        {
          tournamentCode: cleanCode,
          roomId,
          match: tournamentMatch,
          ready: true
        }
      );

      io.emit("tournamentUpdated", tournament);

      emitMatchState(liveMatch);

      if (
  !liveMatch.gameOver &&
  !liveMatch.turnTimer &&
  io.sockets.sockets.has(liveMatch.blackId) &&
  io.sockets.sockets.has(liveMatch.whiteId)
) {
  startTournamentTurnTimer(liveMatch);
}

saveTournamentToDatabase(tournament)
  .catch((error) => {
    console.error(
      "Tournament match save error:",
      error
    );
  });


      console.log(
        `✅ Tournament match started: ` +
        `${tournamentMatch.player1} vs ` +
        `${tournamentMatch.player2}`
      );
    }
  );

  // ===============================
// TOURNAMENT CHAT
// ===============================

socket.on(
  "sendTournamentMessage",
  ({ message }) => {
    if (
      !canPerformAction(
        socket,
        "sendTournamentMessage",
        300
      )
    ) {
      socket.emit(
        "tournamentChatError",
        {
          message:
            "Please wait before sending another message."
        }
      );
      return;
    }

    const cleanMessage =
      sanitizeChatMessage(message);

    const cleanCode =
      String(
        socket.tournamentCode || ""
      )
        .trim()
        .toUpperCase();

    const senderName =
      sanitizeName(
        socket.tournamentPlayerName
      );

    if (
      !cleanCode ||
      !senderName ||
      !cleanMessage
    ) {
      socket.emit(
        "tournamentChatError",
        {
          message:
            "You must join a tournament before using the tournament chat."
        }
      );
      return;
    }

    const tournament =
      tournaments.get(cleanCode);

    if (!tournament) {
      socket.emit(
        "tournamentChatError",
        {
          message:
            "Tournament not found."
        }
      );
      return;
    }

    const isOrganizer =
      tournament.organizer ===
      senderName;

    const isTournamentPlayer =
      tournament.players.includes(
        senderName
      );

    if (
      !isOrganizer &&
      !isTournamentPlayer
    ) {
      socket.emit(
        "tournamentChatError",
        {
          message:
            "You are not a member of this tournament."
        }
      );
      return;
    }

    const tournamentChatRoom =
      `tournament-chat-${cleanCode}`;

    /*
     * Envoyer seulement aux personnes
     * du même tournoi.
     */
    io.to(tournamentChatRoom).emit(
      "receiveTournamentMessage",
      {
        tournamentCode:
          cleanCode,

        name:
          senderName,

        message:
          cleanMessage,

        role:
          isOrganizer
            ? "organizer"
            : "player",

        sentAt:
          Date.now()
      }
    );
  }
);

// ===============================
// ONLINE CHAT
// ===============================

socket.on("sendMessage", (message) => {
  if (
    !canPerformAction(
      socket,
      "sendMessage",
      300
    )
  ) {
    return;
  }

  const cleanMessage =
    sanitizeChatMessage(message);

  if (!cleanMessage) {
    return;
  }

  const matchId = socket.matchId;

  if (!matchId) {
    socket.emit(
      "errorMessage",
      "No active match found."
    );
    return;
  }

  const match =
    findMatchById(matchId);

  if (!match) {
    socket.emit(
      "errorMessage",
      "Match not found."
    );
    return;
  }

  const player =
    onlinePlayers.get(socket.id);

  let senderName =
    player?.name || "Spectator";

  if (socket.id === match.blackId) {
    senderName = match.blackName;
  }

  if (socket.id === match.whiteId) {
    senderName = match.whiteName;
  }

  io.to(match.id).emit(
    "receiveMessage",
    {
      name: senderName,
      message: cleanMessage
    }
  );
});

  /* ===== INVITES ===== */

socket.on("invitePlayer", ({ targetId }) => {
    if (!canPerformAction(socket, "invitePlayer", 1000)) {
      socket.emit("errorMessage", "Please wait before sending another invite.");
      return;
    }

    const me = onlinePlayers.get(socket.id);
    const other = onlinePlayers.get(targetId);

    if (!me) {
      socket.emit("errorMessage", "You must go online first.");
      return;
    }

    if (!other) {
      socket.emit("errorMessage", "This player is no longer online.");
      return;
    }

    if (socket.id === targetId) {
      socket.emit("errorMessage", "You cannot invite yourself.");
      return;
    }

    const invitesFromMe = [...pendingInvites.values()].filter(
      (invite) => invite.fromId === socket.id
    ).length;

    if (invitesFromMe >= MAX_PENDING_INVITES) {
      socket.emit("errorMessage", "You already have a pending invite.");
      return;
    }

    if (me.status !== "available" || other.status !== "available") {
      socket.emit("errorMessage", "One of the players is already in a game.");
      return;
    }

    pendingInvites.set(targetId, {
      fromId: socket.id,
      fromName: me.name,
      toId: targetId,
      toName: other.name,
    });

    io.to(targetId).emit("matchInvite", {
      fromId: socket.id,
      fromName: me.name,
    });

    socket.emit("inviteSent", { ok: true });
  });

  socket.on("acceptInvite", ({ fromId }) => {
    if (!canPerformAction(socket, "acceptInvite", 800)) {
      socket.emit("errorMessage", "Please wait a moment.");
      return;
    }

    const invite = pendingInvites.get(socket.id);
    const me = onlinePlayers.get(socket.id);
    const other = onlinePlayers.get(fromId);

    if (!invite || invite.fromId !== fromId) {
      socket.emit("errorMessage", "Invitation not found.");
      return;
    }

    if (!me || !other) {
      socket.emit("errorMessage", "One player is no longer online.");
      pendingInvites.delete(socket.id);
      return;
    }

    if (me.status !== "available" || other.status !== "available") {
      socket.emit("errorMessage", "One of the players is already in a game.");
      pendingInvites.delete(socket.id);
      return;
    }


    // Prevent online matches during a tournament
    const tournamentMatchActive = publicMatches.some(
      (match) =>
        match.isTournamentMatch &&
        (
          match.blackId === socket.id ||
          match.whiteId === socket.id ||
          match.blackId === fromId ||
          match.whiteId === fromId
        )
    );

    if (tournamentMatchActive) {
      socket.emit(
        "errorMessage",
        "One of the players is currently in a tournament match."
      );

      pendingInvites.delete(socket.id);
      return;
    }

    removeAllMatchesForPlayer(socket.id);
    removeAllMatchesForPlayer(fromId);

    other.status = "playing";
    me.status = "playing";

    stats.totalGamesStarted++;
    console.log("🎮 Match started");
    logStats();

    const match = {
  id: `${fromId}-${socket.id}-${Date.now()}`,
  blackId: fromId,
  whiteId: socket.id,
  blackName: other.name,
  whiteName: me.name,
  board: Array(BOARD_CELLS).fill(null),
  currentPlayer: "black",
  nextStarterId: socket.id,
  gameOver: false,
  winnerName: null,
  spectators: new Set(),
  matchScore: {
    black: 0,
    white: 0,
  },
};

    publicMatches.push(match);
    pendingInvites.delete(socket.id);

    joinMatchRoom(match.blackId, match.id);
    joinMatchRoom(match.whiteId, match.id);
    setSocketMatchId(match.blackId, match.id);
    setSocketMatchId(match.whiteId, match.id);

    io.to(fromId).emit("gameStart", {
  matchId: match.id,
  color: "black",
  opponentName: me.name,
  blackName: match.blackName,
  whiteName: match.whiteName,
  currentPlayer: match.currentPlayer,
  board: match.board,
  gameOver: match.gameOver,
  winnerName: match.winnerName,
  spectatorCount: getSpectatorCount(match),
  matchScore: match.matchScore,
});

    socket.emit("gameStart", {
  matchId: match.id,
  color: "white",
  opponentName: other.name,
  blackName: match.blackName,
  whiteName: match.whiteName,
  currentPlayer: match.currentPlayer,
  board: match.board,
  gameOver: match.gameOver,
  winnerName: match.winnerName,
  spectatorCount: getSpectatorCount(match),
  matchScore: match.matchScore,
});

    emitMatchState(match);
    broadcastPlayers();
  });

  socket.on("declineInvite", ({ fromId }) => {
    if (!canPerformAction(socket, "declineInvite", 500)) {
      socket.emit("errorMessage", "Please wait a moment.");
      return;
    }

    const invite = pendingInvites.get(socket.id);

    if (!invite || invite.fromId !== fromId) {
      socket.emit("errorMessage", "Invitation not found.");
      return;
    }

    pendingInvites.delete(socket.id);
    io.to(fromId).emit("errorMessage", "Invitation declined.");
  });

  // ======================================
// ORGANIZER WATCHES A TOURNAMENT MATCH
// ======================================

socket.on(
  "watchTournamentMatch",
  ({ tournamentCode, tournamentMatchId }) => {
    if (
      !canPerformAction(
        socket,
        "watchTournamentMatch",
        500
      )
    ) {
      socket.emit("tournamentError", {
        message:
          "Please wait before watching another match."
      });
      return;
    }

    const cleanCode = String(
      tournamentCode || ""
    )
      .trim()
      .toUpperCase();

    const cleanTournamentMatchId =
      String(
        tournamentMatchId || ""
      ).trim();

    const tournament =
      tournaments.get(cleanCode);

    if (!tournament || closingTournaments.has(tournament)) {
      socket.emit("tournamentError", {
        message: "Tournament not found."
      });
      return;
    }

    /*
     * Vérifier que ce socket est réellement
     * celui de l’organisateur.
     */
    const identity = getTournamentIdentity(socket);
const identities = tournamentIdentities.get(cleanCode);

const isOrganizer =
  !!identity &&
  identities?.organizer === identity &&
  socket.tournamentCode === cleanCode &&
  socket.tournamentPlayerName === tournament.organizer;

    if (!isOrganizer) {
      socket.emit("tournamentError", {
        message:
          "Only the organizer can watch tournament matches as referee."
      });
      return;
    }

    const tournamentMatch =
      tournament.matches.find(
        (item) =>
          item.id ===
          cleanTournamentMatchId
      );

    if (!tournamentMatch) {
      socket.emit("tournamentError", {
        message:
          "Tournament match not found."
      });
      return;
    }

    if (
      tournamentMatch.status !==
        "playing" ||
      !tournamentMatch.liveMatchId
    ) {
      socket.emit("tournamentError", {
        message:
          "This match is not currently being played."
      });
      return;
    }

    const liveMatch =
      findMatchById(
        tournamentMatch.liveMatchId
      );

    if (!liveMatch) {
      socket.emit("tournamentError", {
        message:
          "The live match is not available yet."
      });
      return;
    }

    if (
      !liveMatch.isTournamentMatch ||
      liveMatch.tournamentCode !==
        cleanCode
    ) {
      socket.emit("tournamentError", {
        message:
          "Invalid tournament match."
      });
      return;
    }

    /*
     * Quitter l’ancien match regardé,
     * s’il y en avait un.
     */
    removeSpectatorFromAllMatches(
      socket.id
    );

    if (!liveMatch.spectators) {
      liveMatch.spectators =
        new Set();
    }

    liveMatch.spectators.add(
      socket.id
    );

    joinMatchRoom(
      socket.id,
      liveMatch.id
    );

    setSocketMatchId(
      socket.id,
      liveMatch.id
    );

    socket.tournamentRoomId =
      liveMatch.id;

    stats.totalWatchJoins++;

    socket.emit(
      "watchStart",
      {
        matchId:
          liveMatch.id,

        board:
          liveMatch.board,

        blackName:
          liveMatch.blackName,

        whiteName:
          liveMatch.whiteName,

        currentPlayer:
          liveMatch.currentPlayer,

        gameOver:
          liveMatch.gameOver,

        winnerName:
          liveMatch.winnerName,

        spectatorCount:
          getSpectatorCount(
            liveMatch
          ),

        matchScore:
          liveMatch.matchScore || {
            black: 0,
            white: 0
          },

        isTournamentMatch: true,
        organizerWatching: true,

        tournamentCode:
          cleanCode,

        tournamentMatchId:
          tournamentMatch.id,

        turnDeadline:
          liveMatch.turnDeadline ||
          null
      }
    );

    /*
     * Si le chronomètre tourne déjà,
     * l’organisateur doit voir le même temps.
     */
    if (
      liveMatch.turnDeadline &&
      !liveMatch.gameOver
    ) {
      socket.emit(
        "tournamentTurnTimerStarted",
        {
          matchId:
            liveMatch.id,

          deadline:
            liveMatch.turnDeadline,

          currentPlayer:
            liveMatch.currentPlayer,

          currentPlayerName:
            getCurrentTournamentPlayerName(
              liveMatch
            )
        }
      );
    }

    emitMatchState(
      liveMatch
    );

    console.log(
      `👑 Organizer ${tournament.organizer} ` +
      `is watching ${liveMatch.blackName} ` +
      `vs ${liveMatch.whiteName}`
    );
  }
);

  /* ===== WATCH ===== */

  socket.on("watchMatch", ({ matchId }) => {
    if (!canPerformAction(socket, "watchMatch", 500)) {
      socket.emit("errorMessage", "Please wait a moment.");
      return;
    }

    stats.totalWatchJoins++;
    console.log("👀 Spectator joined");
    logStats();

    const match = findMatchById(matchId);

    if (!match) {
      socket.emit("errorMessage", "Match not found.");
      return;
    }

    if (match.blackId === socket.id || match.whiteId === socket.id) {
      socket.emit("errorMessage", "Players in the match cannot watch their own game.");
      return;
    }

    removeSpectatorFromAllMatches(socket.id);

    joinMatchRoom(socket.id, match.id);
    setSocketMatchId(socket.id, match.id);

    if (!match.spectators) {
      match.spectators = new Set();
    }

    match.spectators.add(socket.id);

    socket.emit("watchStart", {
  matchId: match.id,
  board: match.board,
  blackName: match.blackName,
  whiteName: match.whiteName,
  currentPlayer: match.currentPlayer,
  gameOver: match.gameOver,
  winnerName: match.winnerName,
  spectatorCount: getSpectatorCount(match),

  matchScore:
    match.matchScore || {
      black: 0,
      white: 0
    },

  isTournamentMatch:
    !!match.isTournamentMatch,

  organizerWatching: false,

  tournamentCode:
    match.tournamentCode || null,

  tournamentMatchId:
    match.tournamentMatchId || null,

  turnDeadline:
    match.turnDeadline || null
});

emitMatchState(match);
});

  socket.on("leaveWatch", () => {
    for (const match of publicMatches) {
      if (match.spectators && match.spectators.has(socket.id)) {
        removeSpectatorFromMatch(socket.id, match);
        socket.emit("watchEnded", { ok: true });
        break;
      }
    }
  });

  /* ===== MOVES ===== */

  socket.on("playMove", ({ index }) => {
    if (!canPerformAction(socket, "playMove", 80)) {
      socket.emit("errorMessage", "Too many actions. Slow down.");
      return;
    }

    const match = findMatchBySocketId(socket.id);

    if (!match) {
      socket.emit("errorMessage", "No active match found.");
      return;
    }


    // Protect tournament matches while waiting for reconnection
    if (match.isTournamentMatch) {
      const tournament = tournaments.get(
        match.tournamentCode
      );

      const tournamentMatch = tournament?.matches.find(
        item => item.id === match.tournamentMatchId
      );

      if (
        !tournamentMatch ||
        closingTournaments.has(tournament) ||
        tournamentMatch.status !== "playing" ||
        !io.sockets.sockets.has(match.blackId) ||
        !io.sockets.sockets.has(match.whiteId)
      ) {
        socket.emit(
          "errorMessage",
          "Waiting for your opponent to reconnect."
        );
        return;
      }
    }



    if (match.gameOver) {
      socket.emit("errorMessage", "Game is already over.");
      return;
    }

    const player = getPlayerColor(match, socket.id);

    if (!player) {
      socket.emit("errorMessage", "You are not a player in this match.");
      return;
    }

    if (match.currentPlayer !== player) {
      socket.emit("errorMessage", "Not your turn");
      return;
    }

    if (!isValidIndex(index)) {
      socket.emit("errorMessage", "Invalid move.");
      return;
    }

    if (match.board[index] !== null) {
      socket.emit("errorMessage", "Cell already occupied.");
      return;
    }

    match.board[index] = player;

    if (!match.isTournamentMatch) {
  if (!Array.isArray(match.moveHistory)) {
    match.moveHistory = [];
  }

  match.moveHistory.push({
    index,
    player
  });

  match.undoAvailable = true;
}

    io.to(match.id).emit("movePlayed", { index, player });

    if (isWinningMove(match.board, index, player)) {
  match.gameOver = true;

  clearTournamentTurnTimer(match);

  match.winnerName =
    player === "black"
      ? match.blackName
      : match.whiteName;

  let tournament = null;
  let tournamentMatch = null;
  let seriesFinished = false;

  // ==================================
  // TOURNAMENT MATCH
  // ==================================

  if (
    match.isTournamentMatch &&
    match.tournamentCode &&
    match.tournamentMatchId
  ) {
    tournament = tournaments.get(
      match.tournamentCode
    );

    tournamentMatch =
      tournament?.matches.find(
        (item) =>
          item.id === match.tournamentMatchId
      );

    if (tournament && tournamentMatch) {
      tournamentMatch.gamesPlayed += 1;

      // Ajouter la victoire selon le nom,
      // et non selon la couleur.
      if (
        match.winnerName ===
        tournamentMatch.player1
      ) {
        tournamentMatch.player1Wins += 1;
      } else if (
        match.winnerName ===
        tournamentMatch.player2
      ) {
        tournamentMatch.player2Wins += 1;
      }

      // Synchroniser le score avec les noms
      syncTournamentSeriesScore(
        match,
        tournamentMatch
      );

      seriesFinished =
        tournamentMatch.player1Wins >=
          tournamentMatch.winsRequired ||
        tournamentMatch.player2Wins >=
          tournamentMatch.winsRequired;

      if (seriesFinished) {
        tournamentMatch.winner =
          tournamentMatch.player1Wins >=
          tournamentMatch.winsRequired
            ? tournamentMatch.player1
            : tournamentMatch.player2;

        tournamentMatch.status = "finished";

        updateTournamentStandings(
  tournament,
  tournamentMatch
);

checkTournamentFinished(
  tournament,
  tournamentMatch
);

io.to(match.id).emit(
  "tournamentSeriesFinished",
          {
            winnerName:
              tournamentMatch.winner,

            player1:
              tournamentMatch.player1,

            player2:
              tournamentMatch.player2,

            player1Wins:
              tournamentMatch.player1Wins,

            player2Wins:
              tournamentMatch.player2Wins,

            standings:
              tournament.standings
          }
        );

        console.log(
          `🏆 Series finished: ` +
          `${tournamentMatch.winner} wins ` +
          `${tournamentMatch.player1Wins} - ` +
          `${tournamentMatch.player2Wins}`
        );
      }

      saveTournamentToDatabase(tournament)
  .catch((error) => {
    console.error(
      "Tournament result save error:",
      error
    );
  });
      io.emit(
        "tournamentUpdated",
        tournament
      );
    }
  } else {
    // ==================================
    // NORMAL ONLINE MATCH
    // ==================================

    if (!match.matchScore) {
      match.matchScore = {
        black: 0,
        white: 0
      };
    }

    if (player === "black") {
      match.matchScore.black += 1;
    } else {
      match.matchScore.white += 1;
    }
  }

  stats.totalGamesFinished++;

  console.log("🏁 Match finished");
  logStats();

  io.to(match.id).emit("gameWon", {
    winnerColor: player,
    winnerName: match.winnerName,
    blackName: match.blackName,
    whiteName: match.whiteName,
    matchScore:
      match.matchScore || {
        black: 0,
        white: 0
      },

    isTournamentMatch:
      !!match.isTournamentMatch,

    seriesFinished
  });

  // ==================================
  // RESET TOURNAMENT GRID AFTER 3 SECONDS
  // ==================================

  if (
    match.isTournamentMatch &&
    tournament &&
    tournamentMatch &&
    !seriesFinished
  ) {
    setTimeout(() => {
      const currentMatch =
        findMatchById(match.id);

      if (!currentMatch) {
        return;
      }

      const currentTournament =
        tournaments.get(
          currentMatch.tournamentCode
        );

      const currentTournamentMatch =
        currentTournament?.matches.find(
          (item) =>
            item.id ===
            currentMatch.tournamentMatchId
        );

      if (
        !currentTournament ||
        !currentTournamentMatch ||
        currentTournamentMatch.status ===
          "finished"
      ) {
        return;
      }

      currentMatch.board =
        Array(BOARD_CELLS).fill(null);

      currentMatch.gameOver = false;
      currentMatch.winnerName = null;

      // Alterner les couleurs
      const oldBlackId =
        currentMatch.blackId;

      const oldBlackName =
        currentMatch.blackName;

      currentMatch.blackId =
        currentMatch.whiteId;

      currentMatch.whiteId =
        oldBlackId;

      currentMatch.blackName =
        currentMatch.whiteName;

      currentMatch.whiteName =
        oldBlackName;

      currentMatch.currentPlayer =
        "black";

      currentMatch.nextStarterId =
        currentMatch.whiteId;

      // Replacer le score devant les bons noms
      syncTournamentSeriesScore(
        currentMatch,
        currentTournamentMatch
      );

      io.to(currentMatch.blackId).emit(
        "tournamentColorChanged",
        {
          color: "black",
          opponentName:
            currentMatch.whiteName
        }
      );

      io.to(currentMatch.whiteId).emit(
        "tournamentColorChanged",
        {
          color: "white",
          opponentName:
            currentMatch.blackName
        }
      );

      io.to(currentMatch.id).emit(
  "onlineGameReset",
  {
    board: currentMatch.board,
    currentPlayer:
      currentMatch.currentPlayer,

    blackName:
      currentMatch.blackName,

    whiteName:
      currentMatch.whiteName,

    gameOver: false,
    winnerName: null,

    spectatorCount:
      getSpectatorCount(
        currentMatch
      ),

    matchScore:
      currentMatch.matchScore,

    isTournamentMatch: true
  }
);

io.to(currentMatch.id).emit(
  "tournamentTurnTimerStopped"
);

      emitMatchState(currentMatch);

      console.log(
        `▶️ Tournament grid reset: ` +
        `${currentMatch.blackName} is black, ` +
        `${currentMatch.whiteName} is white`
      );
    }, 3000);
  }

  emitMatchState(match);
  
  if (
  seriesFinished &&
  match.isTournamentMatch &&
  tournamentMatch
) {
  const finishedMatchId = match.id;
  const blackId = match.blackId;
  const whiteId = match.whiteId;

  // Empêcher la création d’une nouvelle partie
  // avec cet ancien liveMatch.
  tournamentMatch.liveMatchId = null;
  tournamentMatch.waitingPlayer = null;

  setTimeout(() => {
    if (tournaments.get(tournament.code) !== tournament || closingTournaments.has(tournament)) return;
    const finishedMatch =
      findMatchById(finishedMatchId);

    const closePayload = {
  board: finishedMatch
    ? [...finishedMatch.board]
    : Array(BOARD_CELLS).fill(null),

      winnerName:
        tournamentMatch.winner,

      player1:
        tournamentMatch.player1,

      player2:
        tournamentMatch.player2,

      player1Wins:
        tournamentMatch.player1Wins,

      player2Wins:
        tournamentMatch.player2Wins,

      matchId:
        finishedMatchId
    };

    if (finishedMatch) {
      finishedMatch.gameOver = true;
      finishedMatch.winnerName =
        tournamentMatch.winner;
    }

    /*
     * Envoyer directement à chacun des joueurs.
     * Cela fonctionne même si l’un des sockets
     * n’est plus correctement enregistré dans la room.
     */
    io.to(blackId).emit(
      "tournamentSeriesClosed",
      closePayload
    );

    io.to(whiteId).emit(
      "tournamentSeriesClosed",
      closePayload
    );

    // Informer aussi les éventuels spectateurs
    if (
      finishedMatch &&
      finishedMatch.spectators
    ) {
      for (
        const spectatorId
        of finishedMatch.spectators
      ) {
        io.to(spectatorId).emit(
          "tournamentSeriesClosed",
          closePayload
        );

        leaveMatchRoom(
          spectatorId,
          finishedMatchId
        );

        clearSocketMatchId(
          spectatorId
        );
      }
    }

    // Sortir les deux joueurs de l’ancienne room
    leaveMatchRoom(
      blackId,
      finishedMatchId
    );

    leaveMatchRoom(
      whiteId,
      finishedMatchId
    );

    // Libérer complètement les sockets
    clearTournamentSocketMatch(
      blackId
    );

    clearTournamentSocketMatch(
      whiteId
    );

    // Supprimer l’ancienne partie active
    removeMatchById(
      finishedMatchId
    );

    io.emit(
      "tournamentUpdated",
      tournament
    );

    broadcastMatches();

    console.log(
      `✅ Tournament series closed: ` +
      `${finishedMatchId}`
    );
  }, 8000);
}
return;
}

// ==================================
// DRAW - NO POSSIBLE FIVE LEFT
// Online Multiplayer + Tournament
// ==================================

if (boardHasNoPossibleFive(match.board)) {
  match.gameOver = true;
  match.winnerName = null;

  clearTournamentTurnTimer(match);

  console.log(
    `🤝 Draw: no possible line of 5 remains in match ${match.id}`
  );

  io.to(match.id).emit("gameDraw", {
    message:
      "🤝 Draw — neither player can still make a line of 5.",
    blackName: match.blackName,
    whiteName: match.whiteName,
    matchScore:
      match.matchScore || {
        black: 0,
        white: 0
      },
    isTournamentMatch:
      !!match.isTournamentMatch
  });

  emitMatchState(match);

  setTimeout(() => {
    const currentMatch =
      findMatchById(match.id);

    if (!currentMatch) {
      return;
    }

    // ==============================
    // TOURNAMENT DRAW RESET
    // ==============================

    if (currentMatch.isTournamentMatch) {
      const tournament =
        tournaments.get(
          currentMatch.tournamentCode
        );

      const tournamentMatch =
        tournament?.matches.find(
          (item) =>
            item.id ===
            currentMatch.tournamentMatchId
        );

      if (
        !tournament ||
        !tournamentMatch ||
        tournamentMatch.status === "finished"
      ) {
        return;
      }

      currentMatch.board =
        Array(BOARD_CELLS).fill(null);

      currentMatch.gameOver = false;
      currentMatch.winnerName = null;
      currentMatch.winningCells = [];
      currentMatch.lastMove = null;

      // Alterner les couleurs
      const oldBlackId =
        currentMatch.blackId;

      const oldBlackName =
        currentMatch.blackName;

      currentMatch.blackId =
        currentMatch.whiteId;

      currentMatch.whiteId =
        oldBlackId;

      currentMatch.blackName =
        currentMatch.whiteName;

      currentMatch.whiteName =
        oldBlackName;

      currentMatch.currentPlayer =
        "black";

      currentMatch.nextStarterId =
        currentMatch.whiteId;

      // Le score reste exactement le même
      syncTournamentSeriesScore(
        currentMatch,
        tournamentMatch
      );

      io.to(currentMatch.blackId).emit(
        "tournamentColorChanged",
        {
          color: "black",
          opponentName:
            currentMatch.whiteName
        }
      );

      io.to(currentMatch.whiteId).emit(
        "tournamentColorChanged",
        {
          color: "white",
          opponentName:
            currentMatch.blackName
        }
      );

      io.to(currentMatch.id).emit(
        "onlineGameReset",
        {
          board:
            currentMatch.board,

          currentPlayer:
            currentMatch.currentPlayer,

          blackName:
            currentMatch.blackName,

          whiteName:
            currentMatch.whiteName,

          gameOver: false,
          winnerName: null,

          spectatorCount:
            getSpectatorCount(
              currentMatch
            ),

          matchScore:
            currentMatch.matchScore,

          isTournamentMatch: true,

          drawRestart: true
        }
      );

      io.to(currentMatch.id).emit(
        "tournamentTurnTimerStopped"
      );

      emitMatchState(currentMatch);

      startTournamentTurnTimer(
        currentMatch
      );

      console.log(
        `🤝 Tournament draw reset: ` +
        `${currentMatch.blackName} is black, ` +
        `${currentMatch.whiteName} is white`
      );

      return;
    }

    // ==============================
    // NORMAL ONLINE DRAW RESET
    // ==============================

    currentMatch.board =
      Array(BOARD_CELLS).fill(null);

    currentMatch.gameOver = false;
    currentMatch.winnerName = null;

    currentMatch.moveHistory = [];
    currentMatch.undoAvailable = false;

    /*
     * Utiliser le système déjà présent
     * pour alterner le joueur qui commence.
     */
    const starterId =
      currentMatch.nextStarterId;

    if (
      starterId ===
      currentMatch.blackId
    ) {
      currentMatch.currentPlayer =
        "black";

      currentMatch.nextStarterId =
        currentMatch.whiteId;
    } else {
      currentMatch.currentPlayer =
        "white";

      currentMatch.nextStarterId =
        currentMatch.blackId;
    }

    io.to(currentMatch.id).emit(
      "onlineGameReset",
      {
        board:
          currentMatch.board,

        currentPlayer:
          currentMatch.currentPlayer,

        blackName:
          currentMatch.blackName,

        whiteName:
          currentMatch.whiteName,

        gameOver: false,
        winnerName: null,

        spectatorCount:
          getSpectatorCount(
            currentMatch
          ),

        matchScore:
          currentMatch.matchScore || {
            black: 0,
            white: 0
          },

        isTournamentMatch: false,

        drawRestart: true
      }
    );

    emitMatchState(currentMatch);

    console.log(
      "🤝 Online draw reset completed."
    );

  }, 3000);

  return;
}

    match.currentPlayer =
  player === "black"
    ? "white"
    : "black";

emitMatchState(match);

// ==========================
// Restart timer for next turn
// ==========================
if (
  match.isTournamentMatch &&
  !match.gameOver
) {
  startTournamentTurnTimer(match);
  const activeTournament = tournaments.get(
  match.tournamentCode
);

if (activeTournament) {
  saveTournamentToDatabase(activeTournament)
    .catch((error) => {
      console.error(
        "Tournament move save error:",
        error
      );
    });
}
}
  });

  socket.on("undoOnlineMove", () => {
  if (
    !canPerformAction(
      socket,
      "undoOnlineMove",
      500
    )
  ) {
    return;
  }

  const match =
    findMatchBySocketId(socket.id);

  if (!match) {
    socket.emit(
      "errorMessage",
      "No active match found."
    );
    return;
  }

  // Aucun Undo en Tournament
  if (match.isTournamentMatch) {
    return;
  }

  // Il faut avoir un historique de coups
  if (
    !Array.isArray(match.moveHistory) ||
    match.moveHistory.length === 0
  ) {
    return;
  }

  // Empêche plusieurs Undo consécutifs
  if (!match.undoAvailable) {
    return;
  }

  // Déterminer la couleur du joueur
  let myColor = null;

  if (socket.id === match.blackId) {
    myColor = "black";
  } else if (socket.id === match.whiteId) {
    myColor = "white";
  }

  if (!myColor) {
    return;
  }

  const removedMoves = [];

  const lastMove =
    match.moveHistory[
      match.moveHistory.length - 1
    ];

  if (!lastMove) {
    return;
  }

  /*
   * CAS 1
   * Mon propre pion est le dernier.
   * L'adversaire n'a pas encore répondu.
   * => enlever seulement 1 pion.
   */
  if (lastMove.player === myColor) {
    const move =
      match.moveHistory.pop();

    if (
      move &&
      isValidIndex(move.index)
    ) {
      match.board[move.index] = null;
      removedMoves.push(move);
    }
  }

  /*
   * CAS 2
   * Le dernier pion appartient
   * à l'adversaire.
   *
   * Il a donc déjà répondu après
   * mon dernier coup.
   * => enlever les 2 derniers coups.
   */
  else {
    for (
      let i = 0;
      i < 2 &&
      match.moveHistory.length > 0;
      i++
    ) {
      const move =
        match.moveHistory.pop();

      if (
        !move ||
        !isValidIndex(move.index)
      ) {
        continue;
      }

      match.board[move.index] = null;
      removedMoves.push(move);
    }
  }

  if (removedMoves.length === 0) {
    return;
  }

  /*
   * Le plus ancien des coups retirés
   * correspond au joueur qui doit
   * rejouer maintenant.
   */
  const firstRemovedMove =
    removedMoves[
      removedMoves.length - 1
    ];

  match.currentPlayer =
    firstRemovedMove.player;

  match.gameOver = false;
  match.winnerName = null;

  // Bloque un deuxième Undo immédiat
  match.undoAvailable = false;

  io.to(match.id).emit(
    "onlineUndoApplied",
    {
      board: match.board,
      currentPlayer:
        match.currentPlayer,

      blackName:
        match.blackName,

      whiteName:
        match.whiteName,

      matchScore:
        match.matchScore || {
          black: 0,
          white: 0
        }
    }
  );

  emitMatchState(match);

  console.log(
    `↩️ Online undo: ` +
    `${removedMoves.length} move(s) removed`
  );
});

  /* ===== RESET MATCH ===== */

  socket.on("resetOnlineGame", () => {
    if (!canPerformAction(socket, "resetOnlineGame", 1000)) {
      socket.emit("errorMessage", "Please wait before restarting again.");
      return;
    }

    const match = findMatchBySocketId(socket.id);

    if (!match) {
      socket.emit("errorMessage", "No active match found.");
      return;
    }

    if (match.isTournamentMatch) {
  socket.emit("errorMessage", "Tournament games cannot be reset manually.");
  return;
}

    match.board = Array(BOARD_CELLS).fill(null);
    match.gameOver = false;
    match.winnerName = null;

    const starterId = match.nextStarterId;

    if (starterId === match.blackId) {
      match.currentPlayer = "black";
      match.nextStarterId = match.whiteId;
    } else {
      match.currentPlayer = "white";
      match.nextStarterId = match.blackId;
    }

    io.to(match.id).emit("onlineGameReset", {
  board: match.board,
  currentPlayer: match.currentPlayer,
  blackName: match.blackName,
  whiteName: match.whiteName,
  gameOver: match.gameOver,
  winnerName: match.winnerName,
  spectatorCount: getSpectatorCount(match),
  matchScore: match.matchScore || { black: 0, white: 0 },
});

    emitMatchState(match);
  });

  /* ===== LEAVE MATCH ===== */

  socket.on("leaveMatch", () => {
    if (!canPerformAction(socket, "leaveMatch", 500)) {
      socket.emit("errorMessage", "Please wait a moment.");
      return;
    }

    const match = findMatchBySocketId(socket.id);

    if (!match) {
      socket.emit("errorMessage", "No active match to leave.");
      return;
    }

    if (match.isTournamentMatch) {
  socket.emit("errorMessage", "Tournament matches cannot be ended manually.");
  return;
}

    const black = onlinePlayers.get(match.blackId);
    const white = onlinePlayers.get(match.whiteId);

    if (black) black.status = "available";
    if (white) white.status = "available";

    io.to(match.id).emit("matchEnded", {
  message: "Match ended.",
  winnerName: match.winnerName,
  blackName: match.blackName,
  whiteName: match.whiteName,
  matchScore: match.matchScore || { black: 0, white: 0 },
});

    leaveMatchRoom(match.blackId, match.id);
    leaveMatchRoom(match.whiteId, match.id);
    clearSocketMatchId(match.blackId);
    clearSocketMatchId(match.whiteId);

    if (match.spectators) {
      for (const spectatorId of match.spectators) {
        leaveMatchRoom(spectatorId, match.id);
        clearSocketMatchId(spectatorId);
      }
    }

    removeMatchById(match.id);

    broadcastPlayers();
    broadcastMatches();
  });

  /* =========================
   CHALLENGE PLAYER
========================= */

socket.on("registerChallengePlayer", ({ playerId, name, level }) => {
  const cleanId = normalizePlayerId(playerId);
  const cleanName = normalizePlayerName(name);
  const cleanLevel = normalizeLevel(level);

  if (!cleanId || !cleanName || cleanName === "Player") {
    return;
  }

  // Si le joueur change de niveau, il devient Offline
  // dans l'ancien niveau.
  if (
    socket.challengePlayerId &&
    socket.challengeLevel &&
    socket.challengeLevel !== cleanLevel
  ) {
    setChallengePlayerOffline(
      socket.challengeLevel,
      socket.challengePlayerId
    );

    broadcastChallengeLeaderboard(
      socket.challengeLevel
    );
  }

  const presenceChanged = socket.challengePlayerId !== cleanId ||
    socket.challengeLevel !== cleanLevel ||
    Date.now() - (socket.rankedPresenceAt || 0) >= 60000;
  socket.rankedPresenceAt = Date.now();
  socket.challengePlayerId = cleanId;
  socket.challengePlayerName = cleanName;
  socket.challengeLevel = cleanLevel;

  upsertChallengePlayer(
    cleanLevel,
    cleanId,
    cleanName,
    {
      online: true
    }
  );

  if (presenceChanged) for (const level of VALID_LEVELS) broadcastChallengeLeaderboard(level);

  if (presenceChanged) console.log(
    `🏆 Challenge player registered: ${cleanName} • Level ${cleanLevel}`
  );
});

/* =========================
   CHALLENGE SOCKET SYNC
   POSTGRESQL
========================= */

socket.on("leaveRankedPresence", () => {
  if (!socket.challengePlayerId) return;
  setChallengePlayerOffline(socket.challengeLevel, socket.challengePlayerId);
  socket.challengePlayerId = null;
  socket.challengePlayerName = null;
  socket.challengeLevel = null;
  socket.rankedPresenceAt = 0;
  for (const level of VALID_LEVELS) broadcastChallengeLeaderboard(level);
});

socket.on(
  "updateChallengePoints",
  ({ level } = {}) => {

    if (
      !canPerformAction(
        socket,
        "challengeLeaderboardRefresh",
        1000
      )
    ) {
      return;
    }

    const cleanLevel = normalizeLevel(level);

    // Les points sont sauvegardés dans PostgreSQL
    // via /api/guest/challenge-stats.
    // Socket.IO diffuse uniquement le classement.

    broadcastChallengeLeaderboard(cleanLevel);
  }
);

  /* ===== DISCONNECT ===== */

  socket.on("disconnect", () => {
  console.log(
    "🔴 User disconnected:",
    socket.id
  );

  if (
    socket.challengePlayerName &&
    socket.challengeLevel
  ) {
    setChallengePlayerOffline(
      socket.challengeLevel,
      socket.challengePlayerId
    );

    socket.challengePlayerId = null;
    for (const level of VALID_LEVELS) broadcastChallengeLeaderboard(level);
  }

  /*
   * Règles spéciales Tournament.
   */
  const tournamentDisconnectHandled =
    handleTournamentDisconnect(
      socket
    );

  /*
   * Nettoyage normal Online.
   *
   * cleanupDisconnectedPlayer()
   * ignore maintenant les liveMatch Tournament,
   * donc le Online Multiplayer continue
   * de fonctionner normalement.
   */
  const disconnectedSocketId = socket.id;

setTimeout(() => {
  cleanupDisconnectedPlayer(
    disconnectedSocketId
  );
}, 4000);

  if (
    tournamentDisconnectHandled
  ) {
    console.log(
      "🏆 Tournament disconnect handled."
    );
  }

  console.log(
    "👥 Players online:",
    onlinePlayers.size
  );
});
});
/* =========================
   START SERVER
========================= */

app.post("/api/contact", async (req, res) => {
  const { name, email, message } = req.body;

  if (!name || !email || !message) {
    return res.status(400).json({
      error: "Please complete all fields."
    });
  }

  try {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.CONTACT_EMAIL,
        pass: process.env.CONTACT_EMAIL_PASSWORD
      }
    });

    await transporter.sendMail({
      from: `"Gomoku Online" <${process.env.CONTACT_EMAIL}>`,
      to: process.env.CONTACT_EMAIL,
      replyTo: email,
      subject: `New Gomoku Online message from ${name}`,
      text: `
Name: ${name}
Email: ${email}

Message:
${message}
      `
    });

    res.json({
      success: true
    });

  } catch (error) {
    console.error("Contact email error:", error);

    res.status(500).json({
      error: "Unable to send message."
    });
  }
});

const PORT = process.env.PORT || 3002;


const officialAdmin = require("./official-tournament-server")({pool});

async function startServer() {
  try {
    await initializeTournamentDatabase();
    await officialAdmin.initialize();
    await loadTournamentsFromDatabase();

    server.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });

  } catch (error) {
    console.error("Server startup error:", error);
    process.exit(1);
  }
}

startServer();


setInterval(logStats, 30000);