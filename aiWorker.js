
"use strict";

// Gomoku Online - connexion au moteur Gomoku AI Lab.
let WORKER_SIZE = 15;
let WORKER_AI = "white";
let WORKER_HUMAN = "black";

let AI_LAB_READY = false;
let AI_LAB_ERROR = null;

let activeStyle = null;
let lastStoneCount = -1;
let lastLevel = null;
let lastColor = null;

const previousStyles = new Map();

// ============================================================
// CHARGEMENT DU MOTEUR IA
// ============================================================

try {
  importScripts(
    "./ai/engine.js",
    "./ai/tactics.js",
    "./ai/patterns.js",
    "./ai/threats.js",
    "./ai/evaluation.js",
    "./ai/search.js",
    "./ai/threatSearch.js",
    "./ai/styles.js",
    "./ai/levels.js"
  );

  if (
    BOARD_SIZE !== 15 ||
    EMPTY !== 0 ||
    BLACK !== 1 ||
    WHITE !== 2 ||
    typeof findBestLevelMove !== "function" ||
    typeof getAILevelConfig !== "function" ||
    typeof chooseLevelStyle !== "function" ||
    typeof isValidPlayingStyle !== "function"
  ) {
    throw new Error("Incompatible AI Lab API");
  }

  AI_LAB_READY = true;

  console.log("Gomoku AI Lab loaded successfully");

} catch (error) {
  AI_LAB_ERROR = error;

  console.error("AI Lab loading error:", error);
}

// ============================================================
// COMPATIBILITE ET VALIDATION
// ============================================================

function workerColor(value) {
  if (value === 1) return "black";
  if (value === 2) return "white";

  return typeof value === "string"
    ? value.trim().toLowerCase()
    : null;
}

function workerEmpty(value) {
  return (
    value == null ||
    value === "" ||
    value === 0
  );
}

function workerLegal(grid, index) {
  return (
    Number.isInteger(index) &&
    index >= 0 &&
    index < grid.length &&
    workerEmpty(grid[index])
  );
}

// ============================================================
// GESTION DES STYLES DE JEU
// ============================================================

function workerResetStyle() {
  activeStyle = null;
  lastStoneCount = -1;
  lastLevel = null;
  lastColor = null;
}

function workerGameStyle(board, level, player) {
  const stones = board.reduce(
    (n, v) => n + Number(v !== EMPTY),
    0
  );

  const key = `${level}:${player}`;

  if (
    activeStyle === null ||
    stones <= lastStoneCount ||
    lastLevel !== level ||
    lastColor !== player
  ) {
    const style = chooseLevelStyle(
      level,
      previousStyles.get(key),
      Math.random
    );

    activeStyle = isValidPlayingStyle(style)
      ? style
      : "BALANCED";

    previousStyles.set(key, activeStyle);

    console.log(
      "[AI] New game - Level:",
      level,
      "- Style:",
      activeStyle
    );
  }

  lastStoneCount = stones;
  lastLevel = level;
  lastColor = player;

  return activeStyle;
}

// ============================================================
// SECOURS TACTIQUE AUTONOME
// Ne depend d'aucun fichier du Lab.
// ============================================================

const WORKER_DIRS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1]
];

function workerInside(r, c) {
  return (
    r >= 0 &&
    r < 15 &&
    c >= 0 &&
    c < 15
  );
}

// ============================================================
// DETECTION DES VICTOIRES IMMEDIATES
// ============================================================

function workerWouldWin(grid, index, color) {
  const row = Math.floor(index / 15);
  const col = index % 15;

  for (const [dr, dc] of WORKER_DIRS) {
    let count = 1;

    for (const sign of [-1, 1]) {
      let r = row + sign * dr;
      let c = col + sign * dc;

      while (
        workerInside(r, c) &&
        grid[r * 15 + c] === color
      ) {
        count++;

        r += sign * dr;
        c += sign * dc;
      }
    }

    if (count >= 5) {
      return true;
    }
  }

  return false;
}

// ============================================================
// EVALUATION STRATEGIQUE DE SECOURS
// ============================================================

// Evalue les segments de cinq
// passant par la case candidate.

function workerPotential(grid, index, color) {
  const row = Math.floor(index / 15);
  const col = index % 15;

  const weights = [
    0,
    2,
    12,
    100,
    3000,
    1000000
  ];

  let score = 0;

  for (const [dr, dc] of WORKER_DIRS) {
    for (let offset = -4; offset <= 0; offset++) {
      let count = 0;
      let blocked = false;

      for (let k = 0; k < 5; k++) {
        const r = row + (offset + k) * dr;
        const c = col + (offset + k) * dc;

        if (!workerInside(r, c)) {
          blocked = true;
          break;
        }

        const i = r * 15 + c;

        const value =
          i === index
            ? color
            : grid[i];

        if (value === color) {
          count++;
        } else if (value !== null) {
          blocked = true;
          break;
        }
      }

      if (!blocked) {
        score += weights[count];
      }
    }
  }

  return score;
}

// ============================================================
// CHOISIR UN COUP DE SECOURS INTELLIGENT
// ============================================================

function workerFallback(grid, ai, human) {
  const empty = [];

  for (let i = 0; i < grid.length; i++) {
    if (workerLegal(grid, i)) {
      empty.push(i);
    }
  }

  if (!empty.length) {
    return null;
  }

  // Priorite 1 : gagner immediatement.

  for (const i of empty) {
    if (workerWouldWin(grid, i, ai)) {
      return i;
    }
  }

  // Priorite 2 : bloquer une victoire adverse.

  for (const i of empty) {
    if (workerWouldWin(grid, i, human)) {
      return i;
    }
  }

  // Priorite 3 : attaque, defense et position.

  let best = null;
  let bestScore = -Infinity;

  for (const i of empty) {
    const row = Math.floor(i / 15);
    const col = i % 15;

    const center =
      14 -
      Math.abs(row - 7) -
      Math.abs(col - 7);

    const score =
      workerPotential(grid, i, ai) +
      1.35 * workerPotential(grid, i, human) +
      0.1 * center;

    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }

  return best;
}

// ============================================================
// MOTEUR PRINCIPAL
// ============================================================

function workerDecision(msg) {
  const started = performance.now();

  // ----------------------------------------------------------
  // VERIFICATION DU NIVEAU
  // ----------------------------------------------------------

  let level = Number(msg.level);

  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > 5
  ) {
    level = 1;
  }

  // ----------------------------------------------------------
  // VERIFICATION DES COULEURS
  // ----------------------------------------------------------

  const ai = workerColor(
    msg.ai ?? WORKER_AI
  );

  const human = workerColor(
    msg.human ?? WORKER_HUMAN
  );

  const validColor = c =>
    c === "black" || c === "white";

  // ----------------------------------------------------------
  // VALIDATION DU PLATEAU
  // ----------------------------------------------------------

  if (
    !Array.isArray(msg.grid) ||
    msg.grid.length !== 225 ||
    WORKER_SIZE !== 15 ||
    !validColor(ai) ||
    !validColor(human) ||
    ai === human ||
    !msg.grid.every(
      v =>
        workerEmpty(v) ||
        validColor(workerColor(v))
    )
  ) {
    console.error(
      "[AI] Invalid grid or player configuration"
    );

    return {
      move: null,
      reason: "INVALID_INPUT",
      style: null,
      fallback: false,
      level
    };
  }

  const grid = msg.grid.map(
    v =>
      workerEmpty(v)
        ? null
        : workerColor(v)
  );

  // Plateau plein.

  if (grid.every(v => v !== null)) {
    return {
      move: null,
      reason: "BOARD_FULL",
      style: null,
      fallback: false,
      level
    };
  }

  let style = null;
  let budgetMs = null;
  let errorReason = "LAB_NOT_READY";

  // ==========================================================
  // UTILISATION DU MOTEUR GOMOKU AI LAB
  // ==========================================================

  if (AI_LAB_READY) {
    try {

      // Conversion du plateau vers le format du Lab.

      const board = grid.map(
        v =>
          v === null
            ? EMPTY
            : v === "black"
              ? BLACK
              : WHITE
      );

      const player =
        ai === "black"
          ? BLACK
          : WHITE;

      // Recuperation de la configuration officielle.

      const config = getAILevelConfig(level);

      if (
        !config ||
        !Number.isFinite(config.timeMs)
      ) {
        throw new Error("Missing level config");
      }

      // ------------------------------------------------------
      // STYLE PERSISTANT
      // ------------------------------------------------------

      style = workerGameStyle(
        board,
        level,
        player
      );

      // ------------------------------------------------------
      // BUDGET DE REFLEXION
      //
      // Niveau 1 : 120 ms
      // Niveau 2 : 400 ms
      // Niveau 3 : 850 ms
      // Niveau 4 : 1800 ms
      // Niveau 5 : 3000 ms
      //
      // Les anciens budgets de script.js
      // ne peuvent pas diminuer ceux du Lab.
      // ------------------------------------------------------

      const requested = Number(msg.thinkMs);

      budgetMs = Math.max(
        config.timeMs,
        Number.isFinite(requested)
          ? requested
          : 0
      );

      // ------------------------------------------------------
      // CALCUL DU MEILLEUR COUP
      // ------------------------------------------------------

      const result = findBestLevelMove(
        board,
        player,
        level,
        {
          style,
          random: Math.random,
          timeMs: budgetMs
        }
      );

      // ------------------------------------------------------
      // CONVERSION DU RESULTAT
      // ------------------------------------------------------

      let move =
        Number.isInteger(result?.index)
          ? result.index
          : null;

      if (
        move === null &&
        Number.isInteger(result?.row) &&
        Number.isInteger(result?.col) &&
        workerInside(result.row, result.col)
      ) {
        move =
          result.row * 15 +
          result.col;
      }

      // ------------------------------------------------------
      // VALIDATION FINALE DU COUP
      // ------------------------------------------------------

      if (workerLegal(grid, move)) {
        return {
          move,
          level,
          style,
          budgetMs,

          reason:
            typeof result.reason === "string"
              ? result.reason
              : "LAB_MOVE",

          depth:
            Number.isInteger(result.depth)
              ? result.depth
              : null,

          elapsedMs:
            Math.round(
              performance.now() - started
            ),

          fallback: false
        };
      }

      errorReason = "INVALID_LAB_MOVE";

    } catch (error) {
      errorReason = "AI_ERROR";

      console.error(
        "[AI] Calculation error:",
        error
      );
    }

  } else {
    console.error(
      "[AI] Lab unavailable:",
      AI_LAB_ERROR
    );
  }

  // ==========================================================
  // SECOURS EN CAS D'ERREUR
  // ==========================================================

  const move = workerFallback(
    grid,
    ai,
    human
  );

  return {
    move,
    level,
    style,
    budgetMs,

    reason: errorReason,

    elapsedMs:
      Math.round(
        performance.now() - started
      ),

    fallback: true
  };
}

// ============================================================
// COMMUNICATION AVEC SCRIPT.JS
// ============================================================

self.onmessage = function(event) {
  const msg = event.data || {};

  // ----------------------------------------------------------
  // INITIALISATION
  // ----------------------------------------------------------

  if (msg.type === "init") {
    WORKER_SIZE = msg.size ?? 15;
    WORKER_AI = msg.ai ?? "white";
    WORKER_HUMAN = msg.human ?? "black";

    workerResetStyle();
    previousStyles.clear();

    self.postMessage({
      type: "inited",

      ready:
        AI_LAB_READY &&
        WORKER_SIZE === 15
    });

    return;
  }

  // Ignorer les messages inconnus.

  if (msg.type !== "think") {
    return;
  }

  // ----------------------------------------------------------
  // CALCUL DU COUP
  // ----------------------------------------------------------

  const result = workerDecision(msg);

  // ----------------------------------------------------------
  // DIAGNOSTIC DANS LA CONSOLE
  // ----------------------------------------------------------

  const log =
    result.fallback ||
    result.reason === "INVALID_INPUT"
      ? console.warn
      : console.log;

  log("[AI]", result);

  // ----------------------------------------------------------
  // ENVOI DU COUP A SCRIPT.JS
  // ----------------------------------------------------------

  self.postMessage({
    type: "move",
    jobId: msg.jobId,
    ...result
  });
};
