const board = document.getElementById("board");
const resetButton = document.getElementById("reset");
const status = document.getElementById("status");

const tournamentTurnTimer =
  document.getElementById(
    "tournamentTurnTimer"
  );

const tournamentTurnTimerValue =
  document.getElementById(
    "tournamentTurnTimerValue"
  );

let tournamentTimerInterval = null;
let tournamentTurnDeadline = null;
let currentFinishedTournamentCode = null;

if (tournamentTurnTimer) {
  tournamentTurnTimer.hidden = true;
}

if (tournamentTurnTimerValue) {
  tournamentTurnTimerValue.textContent = "02:00";
}

const modeSelect = document.getElementById("mode");
const aiSelect = document.getElementById("aiLevel");
const firstPlayerSelect = document.getElementById("firstPlayer");

const playerNameInput = document.getElementById("playerName");
const localMoveHistory = [];
let localUndoAvailable = false;
const undoLastMoveBtn =
  document.getElementById("undoLastMoveBtn");

const tournamentMatchesSection =
  document.getElementById("tournamentMatchesSection");

const tournamentMatchesHeader =
  document.getElementById("tournamentMatchesHeader");

const tournamentMatchesContent =
  document.getElementById("tournamentMatchesContent");

const tournamentMatchesToggle =
  document.getElementById("tournamentMatchesToggle");

const tournamentMatchesList =
  document.getElementById("tournamentMatchesList");

if (playerNameInput) {
  playerNameInput.value = "";

  playerNameInput.addEventListener("input", () => {
    const typedName = playerNameInput.value.trim();

    if (isChallengeModeActive()) {
      if (typedName) {
        localStorage.setItem("challengePlayerName", typedName);
      } else {
        localStorage.removeItem("challengePlayerName");
      }
    } else {
      if (typedName) {
        localStorage.setItem("playerName", typedName);
      } else {
        localStorage.removeItem("playerName");
      }
    }

    refreshPlayerNames();

    if (!gameOver && modeSelect.value !== "online") {
      if (modeSelect.value === "ai" && currentPlayer === AI_PLAYER) {
        status.textContent = "Turn : AI";
      } else {
        status.textContent = `Turn : ${getPlayerDisplayName(currentPlayer)}`;
      }
    }

    renderMatchScore();

    // Ranked AI First : commencer dès qu'un nom est renseigné.
    if (isChallengeModeActive() && typedName && !gameOver &&
        currentPlayer === AI_PLAYER && grid.every(value => value === null)) {
      maybePlayAI();
    }
  });
}

const goOnlineButton = document.getElementById("goOnline");
// Position originale des boutons
const resetButtonHome = {
  parent: resetButton?.parentElement || null,
  next: resetButton?.nextElementSibling || null
};

const goOnlineButtonHome = {
  parent: goOnlineButton?.parentElement || null,
  next: goOnlineButton?.nextElementSibling || null
};

function movePlayAgainToBoard(button) {
  const boardWrapper =
    document.getElementById("boardWrapper");

  if (!button || !boardWrapper) return;

  boardWrapper.appendChild(button);
  button.classList.add("play-again-center");
}

function restoreButtonPosition(button, home) {
  if (!button || !home?.parent) return;

  button.classList.remove("play-again-center");

  if (
    home.next &&
    home.next.parentElement === home.parent
  ) {
    home.parent.insertBefore(
      button,
      home.next
    );
  } else {
    home.parent.appendChild(button);
  }
}

function restorePlayAgainButtons() {
  restoreButtonPosition(
    resetButton,
    resetButtonHome
  );

  restoreButtonPosition(
    goOnlineButton,
    goOnlineButtonHome
  );
}
const onlineInfo = document.getElementById("onlineInfo");
const onlinePlayersBox = document.getElementById("onlinePlayers");
const publicMatchesBox = document.getElementById("publicMatches");
const scoreText = document.getElementById("scoreText");
const shareContainer =
  document.getElementById(
    "shareContainer"
  );

const leaveMatchButton = document.getElementById("leaveMatch");
if (leaveMatchButton) {
  if (modeSelect.value !== "online") {
    leaveMatchButton.style.display = "none";
  }

  modeSelect.addEventListener("change", () => {
    if (modeSelect.value === "online") {
      leaveMatchButton.style.display = "inline-block";
    } else {
      leaveMatchButton.style.display = "none";
    }
  });
}

const inviteBox = document.getElementById("inviteBox");
const inviteText = document.getElementById("inviteText");
const acceptInviteButton = document.getElementById("acceptInvite");
const declineInviteButton = document.getElementById("declineInvite");

const chatContainer =
  document.getElementById("chatContainer");

const chatBox =
  document.getElementById("chatBox");

const chatHeader =
  document.getElementById("chatHeader");

const chatContent =
  document.getElementById("chatContent");

const challengeBtn =
  document.getElementById("challengeBtn");

const tournamentTrophyOverlay =
  document.getElementById(
    "tournamentTrophyOverlay"
  );

const trophyChampion =
  document.getElementById(
    "trophyChampion"
  );

const trophyRunnerUp =
  document.getElementById(
    "trophyRunnerUp"
  );

const trophyThirdPlace =
  document.getElementById(
    "trophyThirdPlace"
  );

const trophyFinalScore =
  document.getElementById(
    "trophyFinalScore"
  );

const closeTournamentBtn =
  document.getElementById(
    "closeTournamentBtn"
  );

const isChallengeMode = localStorage.getItem("challengeMode");
// Préférence explicite du mode Challenge, indépendante du mode AI normal.
let lastResetMode = null;
let firstPlayerBeforeChallenge = null;

// Ranked : l'ordre est fixé par la manche, jamais par le sélecteur.
const RANKED_OPENING_KEY = "gomokuRankedNextGameV1";
let rankedOpeningRound = null;

function isRankedOpeningMode() {
  return modeSelect?.value === "challenge" &&
    document.getElementById("challengeType")?.value === "ranked";
}

function getRankedNextGameNumber() {
  const n = Number(localStorage.getItem(RANKED_OPENING_KEY));
  return Number.isSafeInteger(n) && n >= 1 && n < Number.MAX_SAFE_INTEGER ? n : 1;
}

function getExplicitChallengeFirstPlayer() {
  if (isRankedOpeningMode()) {
    return getRankedNextGameNumber() % 2 === 1 ? "ai" : "human";
  }
  return localStorage.getItem("challengeFirstPlayerExplicit") === "human"
    ? "human" : "ai";
}

function removeRankedOpeningNotice() {
  document.getElementById("rankedOpeningNotice")?.remove();
}

function syncRankedOpeningControl() {
  const ranked = isRankedOpeningMode();
  const group = firstPlayerSelect?.closest(".control-group") || firstPlayerSelect?.parentElement;
  if (group) {
    group.id ||= "rankedFirstPlayerGroup";
    const wasHidden = group.hasAttribute("data-ranked-opening-hidden");
    group.toggleAttribute("data-ranked-opening-hidden", ranked);
    if (ranked) {
      group.style.setProperty("display", "none", "important");
    } else if (wasHidden) {
      if (modeSelect.value === "ai" || modeSelect.value === "challenge") {
        group.style.removeProperty("display");
      } else {
        group.style.display = "none";
      }
    }
  }
  if (firstPlayerSelect) {
    if (ranked && !firstPlayerSelect.hasAttribute("data-ranked-opening-disabled")) {
      firstPlayerSelect.setAttribute("data-ranked-opening-disabled", String(firstPlayerSelect.disabled));
      firstPlayerSelect.disabled = true;
    } else if (!ranked && firstPlayerSelect.hasAttribute("data-ranked-opening-disabled")) {
      firstPlayerSelect.disabled = firstPlayerSelect.getAttribute("data-ranked-opening-disabled") === "true";
      firstPlayerSelect.removeAttribute("data-ranked-opening-disabled");
    }
  }
  if (!ranked) removeRankedOpeningNotice();
  if (!document.getElementById("rankedOpeningStyle")) {
    const css = document.createElement("style");
    css.id = "rankedOpeningStyle";
    css.textContent = `
      html body #rankedFirstPlayerGroup[data-ranked-opening-hidden],
      html body .control-group.ai-tool[data-ranked-opening-hidden],
      html body [data-ranked-opening-hidden] { display:none !important; }
      #rankedOpeningNotice { position:absolute; left:50%; top:50%;
        transform:translate(-50%,-50%); z-index:12; pointer-events:none;
        width:max-content; max-width:86%; box-sizing:border-box;
        text-align:center; padding:10px 18px; border-radius:13px;
        background:rgba(20,35,60,.84); color:#fff; border:1px solid rgba(147,197,253,.85);
        box-shadow:0 5px 18px rgba(0,0,0,.22); }
      #rankedOpeningNotice[data-first="human"] { background:rgba(20,83,45,.84); border-color:#86efac; }
      #rankedOpeningNotice .opening-game { font-size:11px; font-weight:700; letter-spacing:1px; }
      #rankedOpeningNotice .opening-title { font-size:clamp(15px,4vw,23px); font-weight:800; margin:4px 0; }
      #rankedOpeningNotice .opening-hint { font-size:12px; }
      @media(prefers-reduced-motion:no-preference) {
        #rankedOpeningNotice { animation:rankedOpeningGlow 2.4s ease-in-out infinite; }
        @keyframes rankedOpeningGlow { 50% { box-shadow:0 5px 22px rgba(96,165,250,.48); } }
      }`;
    document.head.appendChild(css);
  }
}

function showRankedOpeningNotice() {
  removeRankedOpeningNotice();
  if (!isRankedOpeningMode() || rankedOpeningRound?.first !== "human" || gameOver || grid.includes(HUMAN_PLAYER)) return;
  const wrapper = document.getElementById("boardWrapper");
  if (!wrapper) return;
  const notice = document.createElement("div");
  notice.id = "rankedOpeningNotice";
  notice.dataset.first = rankedOpeningRound.first;
  notice.setAttribute("role", "status");
  notice.innerHTML = `<div class="opening-game">GAME ${rankedOpeningRound.number}</div>
    <div class="opening-title">👤 YOU PLAY FIRST</div>
    <div class="opening-hint">Place your first stone!</div>`;
  wrapper.appendChild(notice);
}

function completeRankedOpeningRound() {
  if (!isRankedOpeningMode() || !rankedOpeningRound || rankedOpeningRound.finished) return;
  rankedOpeningRound.finished = true;
  // Une manche abandonnée ou un rafraîchissement ne change pas l'ordre.
  localStorage.setItem(RANKED_OPENING_KEY, String(Math.max(getRankedNextGameNumber(), rankedOpeningRound.number + 1)));
  removeRankedOpeningNotice();
}

let challengeSessionActive = false;
window.isChallengeSessionActive = () => challengeSessionActive;

function getTypedPlayerName() {
  return playerNameInput ? playerNameInput.value.trim() : "";
}

function isAndroidApp() {
  try {
    if (window.Capacitor?.isNativePlatform?.()) {
      return true;
    }

    if (window.webkit?.messageHandlers?.admobInterstitial) {
      return true;
    }
  } catch (e) {}

  const params = new URLSearchParams(window.location.search);

  return ["android", "ios"].includes(params.get("app"));
}

function loadAdSenseForWeb() {
  if (isAndroidApp()) {
    console.log("Native app detected: AdSense disabled.");
    return;
  }

  if (document.querySelector('script[src*="pagead/js/adsbygoogle.js"]')) {
    return;
  }

  const adsScript = document.createElement("script");
  adsScript.async = true;
  adsScript.crossOrigin = "anonymous";
  adsScript.dataset.gomokuAdsense = "true";

  adsScript.src =
    "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1324909808984599";

  document.head.appendChild(adsScript);
}

document.addEventListener("DOMContentLoaded", () => {
  loadAdSenseForWeb();
});

function isChallengeModeActive() {
  return modeSelect?.value === "challenge";
}

function refreshPlayerNames() {
  const typedName = playerNameInput ? playerNameInput.value.trim() : "";

  if (isChallengeModeActive()) {
    const challengeName = localStorage.getItem("challengePlayerName");

    if (challengeName && challengeName.trim()) {
      currentBlackName = challengeName.trim();
    } else {
      currentBlackName = "Black";
    }
  } else {
    if (typedName) {
      currentBlackName = typedName;
    } else {
      currentBlackName = "Black";
    }
  }

  currentWhiteName = "White";
}

function restoreRankedNameField() {
  if (!playerNameInput || !isRankedOpeningMode()) return;
  playerNameInput.value = localStorage.getItem("challengePlayerName")?.trim() || "";
}

function launchChallengeMode() {
  challengeSessionActive = true;
  localStorage.setItem("challengeModeActive", "true");

  modeSelect.value = "challenge";
  aiSelect.value = localStorage.getItem("challengeLevel") || "1";
  // resetGame() applique le choix Challenge lors de l’entrée dans ce mode.

  restoreRankedNameField();
  currentBlackName = localStorage.getItem("challengePlayerName")?.trim() || "Black";
  currentWhiteName = "White";

  resetGame();
  forceHomeToolsDisplay();
  if (!getTypedPlayerName()) {
    status.textContent = "🔥 Challenge Mode - Enter your name";
  }

  localStorage.removeItem("challengeMode");
  // Conserver le choix explicite du joueur pour les parties suivantes.
}

if (chatBox) {
  chatBox.innerHTML = "Aucun message...";
}

if (
  chatContainer &&
  chatHeader &&
  chatContent
) {
  /*
   * Le chat commence fermé :
   * seule la petite barre Chat apparaît.
   */
  chatContent.style.display = "none";

  chatContainer.classList.add(
    "chat-collapsed"
  );

  chatContainer.classList.remove(
    "chat-open"
  );

  chatHeader.addEventListener(
    "click",
    () => {
      const isClosed =
        getComputedStyle(
          chatContent
        ).display === "none";

      if (isClosed) {
        chatContent.style.display =
          "block";

        chatContainer.classList.remove(
          "chat-collapsed"
        );

        chatContainer.classList.add(
          "chat-open"
        );
      } else {
        chatContent.style.display =
          "none";

        chatContainer.classList.remove(
          "chat-open"
        );

        chatContainer.classList.add(
          "chat-collapsed"
        );
      }
    }
  );
}

const placeSound = new Audio("/click.mp3");
placeSound.preload = "auto";

function playPlaceSound() {
  placeSound.currentTime = 0;
  placeSound.play().catch(() => {});
}

const size = 15;
const N = size * size;
const grid = Array(N).fill(null);

const AI_PLAYER = "white";
const HUMAN_PLAYER = "black";

let currentPlayer = "black";
let myColor = null;
let gameOver = false;
let winningLine = [];
let cells = [];
let isWatching = false;
let watchingMatchId = null;
let isTournamentMatchActive = false;
let winnerAlreadyCounted = false;

let matchScore = {
  black: 0,
  white: 0
};

// Persistent tournament token
function getTournamentToken() {
  const key = "gomokuTournamentTokenV1";
  try {
    let token = localStorage.getItem(key);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) {
      const bytes = new Uint8Array(32);
      window.crypto.getRandomValues(bytes);
      token = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
      localStorage.setItem(key, token);
    }
    return token;
  } catch (error) {
    console.error("Tournament identity unavailable", error);
    return null;
  }
}

let socket = null;
let isOnlineRegistered = false;
let myPlayerName = "";
let currentInviteFrom = null;

let pendingInviteTargetId = null;
let pendingInviteTargetName = "";

let onlinePlayers = [];
let publicMatches = [];

let currentBlackName = "Black";
let currentWhiteName = "White";
let lastMoveIndex = null;

const DIRS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

// ----------------- HELPERS -----------------
function inBounds(r, c) {
  return r >= 0 && r < size && c >= 0 && c < size;
}

function idxOf(r, c) {
  return r * size + c;
}

function rcOf(i) {
  return [Math.floor(i / size), i % size];
}

function getPlayerDisplayName(color) {
  if (color === "black") return currentBlackName || "Black";
  if (color === "white") return currentWhiteName || "White";
  return color;
}

function renderMatchScore() {
  if (!scoreText) return;

  scoreText.textContent =
    `${currentBlackName} ${matchScore.black} - ${matchScore.white} ${currentWhiteName}`;
}

function resetMatchScore() {
  matchScore.black = 0;
  matchScore.white = 0;
  winnerAlreadyCounted = false;

  renderMatchScore();
}

// Remember only registrations acknowledged by the server.
const tournamentMembershipKey = "gomokuTournamentMembershipsV1";
let activeTournamentCode = null;
let availableTournamentCache = [];
let tournamentMemberships = Object.create(null);
try {
  Object.assign(tournamentMemberships, JSON.parse(localStorage.getItem(tournamentMembershipKey) || "{}"));
} catch (_) {}
function persistTournamentMemberships() {
  try { localStorage.setItem(tournamentMembershipKey, JSON.stringify(tournamentMemberships)); } catch (_) {}
}
function resumeTournament(code) {
  const member = tournamentMemberships[code];
  if (!member || !socket?.connected) return;
  tournamentCodeInput.value = code;
  tournamentPlayerNameInput.value = member.name;
  socket.emit("joinTournament", {code, playerName: member.name});
}
let endTournamentBtn;
function updateEndTournamentButton() {
  if (!endTournamentBtn) return;
  endTournamentBtn.hidden = modeSelect.value !== "tournament" || tournamentMemberships[activeTournamentCode]?.role !== "organizer";
  endTournamentBtn.style.display = endTournamentBtn.hidden ? "none" : "inline-block";
}
function acceptTournamentMembership(tournament, role, confirmedName) {
  const code = tournament.code;
  const name = role === "organizer" ? tournament.organizer : confirmedName || tournamentMemberships[code]?.name || tournamentPlayerNameInput.value.trim();
  if (activeTournamentCode !== code) { hideTournamentTrophy(); currentFinishedTournamentCode = null; }
  tournamentMemberships[code] = {name, role, title: tournament.name};
  persistTournamentMemberships();
  activeTournamentCode = code;
  updateEndTournamentButton();
  tournamentCodeInput.value = code;
  tournamentPlayerNameInput.value = name;
  renderAvailableTournaments(availableTournamentCache);
  if (startTournamentBtn) startTournamentBtn.style.display = role === "organizer" && !tournament.started ? "inline-block" : "none";
  renderTournamentPlayers(tournament);
  renderTournamentMatches(tournament);
  renderTournamentStandings(tournament.standings || []);
}
function renderAvailableTournaments(tournaments) {
  const list = document.getElementById("availableTournamentsList");
  if (!list) return;

  availableTournamentCache = Array.isArray(tournaments) ? tournaments : [];
  tournaments = availableTournamentCache;
  list.innerHTML = "";
  for (const [code, member] of Object.entries(tournamentMemberships)) {
    const resume = document.createElement("button");
    resume.type = "button";
    resume.textContent = `Open ${member.title || code} (${code})`;
    resume.style.margin = "4px";
    resume.addEventListener("click", () => resumeTournament(code));
    list.appendChild(resume);
  }

  if (!Array.isArray(tournaments) || tournaments.length === 0) {
    if (!list.childElementCount) list.textContent = "No tournament available.";
    return;
  }

  tournaments.forEach((tournament) => {
    const item = document.createElement("div");

    item.style.marginTop = "8px";
    item.style.padding = "8px";
    item.style.border = "1px solid #ccc";
    item.style.borderRadius = "8px";

    const name = document.createElement("div");
    name.textContent = `🏆 ${tournament.name}`;

    const organizer = document.createElement("div");
    organizer.textContent = `Organizer: ${tournament.organizer}`;

    const players = document.createElement("div");
    players.textContent =
      `Players: ${tournament.playersCount}/${tournament.maxPlayers}`;

    const code = document.createElement("div");
    code.textContent = `Code: ${tournament.code}`;

    const joinBtn = document.createElement("button");

const isFull =
  tournament.playersCount >= tournament.maxPlayers;

joinBtn.type = "button";
const membership = tournamentMemberships[tournament.code];
joinBtn.textContent = membership ? (membership.role === "organizer" ? "Organizer" : "Joined") : isFull ? "Full" : "Join";
joinBtn.disabled = Boolean(membership) || isFull;
if (membership) { joinBtn.style.background = "#777"; joinBtn.style.color = "white"; joinBtn.style.opacity = "1"; }
joinBtn.style.marginTop = "6px";

joinBtn.addEventListener("click", () => {
  if (isFull) return;

  if (tournamentCodeInput) {
    tournamentCodeInput.value = tournament.code;
  }

  if (tournamentFormFields) {
    tournamentFormFields.style.display = "block";
    tournamentFormFields.dataset.mode = "join";
  }

  if (tournamentNameField) {
    tournamentNameField.style.display = "none";
  }

  tournamentPlayerNameInput?.focus();
});

    item.appendChild(name);
    item.appendChild(organizer);
    item.appendChild(players);
    if (Array.isArray(tournament.players)) {
      const roster = document.createElement("div");
      roster.textContent = tournament.players.map((name, i) => `${i + 1}. ${name}`).join(" · ");
      item.appendChild(roster);
    }
    item.appendChild(code);
    item.appendChild(joinBtn);

    list.appendChild(item);
  });
}

function updateModeSpecificUI() {
  updateEndTournamentButton();
  const mode = modeSelect?.value || "pvp";

  const restartBtn = document.getElementById("reset");
const challengeType = document.getElementById("challengeType")?.value;

if (restartBtn) {
  restartBtn.style.display =
    mode === "challenge" && challengeType === "ranked"
      ? "none"
      : "";
}

  const isChallengeModeSelected = mode === "challenge";
  const isAiGameMode = mode === "ai" || mode === "challenge";

  if (isChallengeModeSelected) {
  challengeSessionActive =
  document.getElementById("challengeType")?.value === "ranked";

  const unlockedLevel =
    localStorage.getItem("challengeLevel") || "1";

  aiSelect.value = unlockedLevel;
} else {
  challengeSessionActive = false;
}

  const isTournamentMode =
    mode === "tournament";

  if (
    !isTournamentMode ||
    !isTournamentMatchActive ||
    gameOver
  ) {
    stopTournamentCountdown(true);

    if (tournamentTurnTimerValue) {
      tournamentTurnTimerValue.textContent =
        "02:00";
    }
  }

  if (challengeBtn) {
  challengeBtn.style.display = "none";
}
}

if (closeTournamentBtn) {
  closeTournamentBtn.addEventListener(
    "click",
    () => {
      if (!socket) {
        alert(
          "The server is not connected."
        );
        return;
      }

      const tournamentCode =
        currentFinishedTournamentCode ||
        tournamentCodeInput?.value
          .trim()
          .toUpperCase();

      if (!tournamentCode) {
        alert(
          "Tournament code not found."
        );
        return;
      }

      const confirmed =
        window.confirm(
          "Close this tournament for all players?"
        );

      if (!confirmed) return;

      closeTournamentBtn.disabled = true;
      closeTournamentBtn.textContent =
        "Closing...";

      socket.emit(
        "closeTournament",
        {
          code: tournamentCode
        }
      );
    }
  );
}

function hideTournamentTrophy() {
  stopTournamentConfetti();
  
  if (tournamentTrophyOverlay) {
    tournamentTrophyOverlay.hidden = true;
  }

  if (closeTournamentBtn) {
    closeTournamentBtn.hidden = true;
  }

  if (trophyChampion) {
    trophyChampion.textContent = "—";
  }

  if (trophyRunnerUp) {
    trophyRunnerUp.textContent = "—";
  }

  if (trophyThirdPlace) {
    trophyThirdPlace.textContent = "—";
  }

  if (trophyFinalScore) {
    trophyFinalScore.textContent = "—";
  }
}

  let tournamentConfettiInterval = null;

function stopTournamentConfetti() {
  if (tournamentConfettiInterval) {
    clearInterval(tournamentConfettiInterval);
    tournamentConfettiInterval = null;
  }

  const confettiContainer =
    document.getElementById("tournamentConfetti");

  if (confettiContainer) {
    confettiContainer.remove();
  }
}

function launchTournamentConfetti() {
  stopTournamentConfetti();

  const confettiContainer =
    document.createElement("div");

  confettiContainer.id = "tournamentConfetti";
  document.body.appendChild(confettiContainer);

  const symbols = [
    "🎉",
    "🎊",
    "✨",
    "⭐"
  ];

  function createConfettiPiece() {
    const confetti =
      document.createElement("span");

    confetti.className =
      "tournament-confetti-piece";

    confetti.textContent =
      symbols[
        Math.floor(
          Math.random() * symbols.length
        )
      ];

    confetti.style.left =
      `${Math.random() * 100}%`;

    confetti.style.animationDuration =
      `${4 + Math.random() * 3}s`;

    confetti.style.fontSize =
      `${14 + Math.random() * 16}px`;

    confettiContainer.appendChild(confetti);

    setTimeout(() => {
      confetti.remove();
    }, 7500);
  }

  // Première vague immédiate
  for (let i = 0; i < 40; i++) {
    setTimeout(
      createConfettiPiece,
      Math.random() * 1500
    );
  }

  // Continuer jusqu'à Close Tournament
  tournamentConfettiInterval =
    setInterval(() => {
      for (let i = 0; i < 8; i++) {
        setTimeout(
          createConfettiPiece,
          Math.random() * 1000
        );
      }
    }, 1000);
}

function showTournamentTrophy({
  champion,
  runnerUp,
  thirdPlace,
  finalMatch,
  organizer
}) {
  if (!tournamentTrophyOverlay) {
    return;
  }

  stopTournamentCountdown(true);

  gameOver = true;
  isTournamentMatchActive = false;

  lockBoard();

  if (challengeBtn) {
    challengeBtn.style.display = "none";
  }

  if (resetButton) {
    resetButton.style.display = "none";
  }

  if (shareContainer) {
    shareContainer.style.display = "none";
  }

  if (trophyChampion) {
    trophyChampion.textContent =
      champion || "—";
  }

  if (trophyRunnerUp) {
    trophyRunnerUp.textContent =
      runnerUp || "—";
  }

  if (trophyThirdPlace) {
    trophyThirdPlace.textContent =
      thirdPlace || "—";
  }

  if (trophyFinalScore) {
    if (finalMatch) {
      trophyFinalScore.textContent =
        `${finalMatch.player1} ` +
        `${finalMatch.player1Wins} - ` +
        `${finalMatch.player2Wins} ` +
        `${finalMatch.player2}`;
    } else {
      trophyFinalScore.textContent = "—";
    }
  }

  const currentTournamentPlayerName =
    tournamentPlayerNameInput?.value
      .trim() || "";

  const isOrganizer =
    tournamentMemberships[activeTournamentCode]?.role === "organizer";

  if (closeTournamentBtn) {
    closeTournamentBtn.hidden =
      !isOrganizer;
  }

  tournamentTrophyOverlay.hidden = false;

launchTournamentConfetti();

if (status) {
  status.textContent =
    `🏆 Tournament Finished — ` +
    `Champion: ${champion}`;
}
}

function clearWinnerClasses() {
  document.querySelectorAll(".cell.winner").forEach((cell) => {
    cell.classList.remove("winner");
  });
}

function lockBoard() {
  board.classList.add("game-locked");
}

function unlockBoard() {
  board.classList.remove("game-locked");
}

function applyBoardFromServer(serverBoard) {
  if (!cells.length || cells.length !== N) {
    buildBoard();
  }

  clearWinnerClasses();

  document.querySelectorAll(".cell.last-move").forEach((c) => {
    c.classList.remove("last-move");
  });

  for (let i = 0; i < N; i++) {
    const nextValue = serverBoard[i] ?? null;
    grid[i] = nextValue;

    const cell = cells[i];
    if (!cell) continue;

    cell.classList.remove("black", "white", "placing", "winner");

    if (nextValue) {
      cell.classList.add(nextValue);
    }
  }

  if (
    lastMoveIndex !== null &&
    lastMoveIndex >= 0 &&
    lastMoveIndex < N &&
    grid[lastMoveIndex]
  ) {
    if (cells[lastMoveIndex]) {
      cells[lastMoveIndex].classList.add("last-move");
    }
  }
}

function highlightWinningLineFromBoard() {
  clearWinnerClasses();

  for (let i = 0; i < N; i++) {
    if (!grid[i]) continue;

    const line = getWinningLine(i);
    if (line && line.length >= 5) {
      line.forEach((idx) => {
        if (cells[idx]) cells[idx].classList.add("winner");
      });
      return true;
    }
  }

  return false;
}

function showWinner(winnerName, winnerColor = null) {
  gameOver = true;
  lockBoard();

  highlightWinningLineFromBoard();

  const isOnlineOrWatching = modeSelect.value === "online" || isWatching;

  if (!winnerAlreadyCounted && !isOnlineOrWatching) {
    if (winnerColor === "black" || winnerColor === "white") {
      matchScore[winnerColor]++;
    } else {
      if (winnerName === currentBlackName) matchScore.black++;
      if (winnerName === currentWhiteName) matchScore.white++;
    }
  }

  // Compter les parties terminées pour AdMob Android et iOS
if (
  !winnerAlreadyCounted &&
  !isWatching &&
  (
    window.Capacitor?.getPlatform?.() === "android" ||
    Boolean(
      window.webkit?.messageHandlers?.admobInterstitial
    )
  )
) {
  const key = "gomokuFinishedGamesForAds";
  const total = (Number(localStorage.getItem(key)) || 0) + 1;

  localStorage.setItem(key, String(total));

  console.log(
    `[AdMob] Partie ${total} terminée. ` +
    (total % 3 === 0 ? "Annonce prévue" : "Pas d'annonce")
  );

  // Afficher une annonce après trois parties
if (total % 3 === 0) {
  if (window.GomokuAds?.available) {

    const adPromise = (async () => {
      try {
        if (!window.GomokuAds.interstitialReady) {
          console.log(
            "[AdMob] Chargement de l'annonce..."
          );

          const loaded =
            await window.GomokuAds
              .prepareTestInterstitial();

          if (!loaded) {
            console.log(
              "[AdMob] Chargement impossible"
            );

            return;
          }
        }

        console.log(
          "[AdMob] Affichage de l'annonce"
        );

        await window.GomokuAds
          .showTestInterstitial();

        console.log(
          "[AdMob] Annonce terminée"
        );

      } catch (error) {
        console.error(
          "[AdMob] Erreur :",
          error
        );
      }
    })();

    /*
     * Challenge.js pourra attendre
     * que cette annonce soit terminée.
     */
    window.__gomokuInterstitialPromise =
      adPromise;

    adPromise.finally(() => {
      if (
        window.__gomokuInterstitialPromise ===
        adPromise
      ) {
        window.__gomokuInterstitialPromise =
          null;
      }
    });

  } else {
    console.log(
      "[AdMob] Plugin AdMob indisponible"
    );
  }
}
}

  winnerAlreadyCounted = true;
  renderMatchScore();

  status.textContent =
    `🎉 ${winnerName} wins the game! Score: ${currentBlackName} ${matchScore.black} - ${matchScore.white} ${currentWhiteName}`;

  // Ranked : la couleur du dernier coup gagnant est la source de vérité.
  // First Player change uniquement l'ordre de jeu, jamais les couleurs.
  if (
    modeSelect.value === "challenge" &&
    document.getElementById("challengeType")?.value === "ranked"
  ) {
    window.__rankedChallengeActive = true;
    window.__rankedChallengeRoundFinished = true;

    if (window.__challengeRoundApplied !== true) {
      const humanWon = winnerColor === HUMAN_PLAYER;
      const aiWon = winnerColor === AI_PLAYER;
      const applyResult = humanWon ? window.handleWin :
        aiWon ? window.handleLoss : null;

      if (typeof applyResult === "function") {
        window.__challengeRoundApplied = true;
        const result = {
          aiStarted: rankedOpeningRound ? rankedOpeningRound.first === "ai" : firstPlayerSelect.value === "ai",
          onlineGame: false,
          fastWin: false,
          aiLevel: aiSelect.value
        };
        console.log("[Ranked] Result:", humanWon ? "WIN" : "LOSS", winnerColor, result.aiLevel);
        applyResult(result);
        completeRankedOpeningRound();
      } else {
        console.warn("[Ranked] Result not applied: invalid color or missing handler", winnerColor);
      }
    }
  }

  resetButton.textContent = "Play Again";
resetButton.classList.add("play-again");

  if (
  modeSelect.value === "ai" ||
  modeSelect.value === "challenge"
) {
  resetButton.style.display = "inline-flex";
  movePlayAgainToBoard(resetButton);
}

  const shareBtn = document.getElementById("shareMatchBtn");

  if (shareContainer) {
    shareContainer.style.display = "block";
  }

  if (shareBtn) {
    shareBtn.onclick = async () => {
      await generateShareImage(winnerName);
    };
  }

  if (challengeBtn) {
  challengeBtn.style.display = "none";
  challengeBtn.onclick = null;
}
}

function finishRankedDrawIfFull() {
  if (!isRankedOpeningMode() || gameOver || !grid.every(Boolean)) return false;
  gameOver = true;
  lockBoard();
  winnerAlreadyCounted = true;
  window.__challengeRoundApplied = true;
  window.__rankedChallengeRoundFinished = true;
  completeRankedOpeningRound();
  status.textContent = "🤝 Draw — no points gained or lost.";
  resetButton.textContent = "Play Again";
  resetButton.classList.add("play-again");
  resetButton.style.display = "inline-flex";
  movePlayAgainToBoard(resetButton);
  return true;
}

function updateTurnStatus() {
  if (gameOver) return;

  if (isWatching) {
    status.textContent = `👀 Watching ${currentBlackName} vs ${currentWhiteName}`;
    resetButton.style.display = "none";
    return;
  }

  if (modeSelect.value === "online" && myColor) {
    status.textContent =
      myColor === currentPlayer ? "Your turn" : "Opponent's turn";
    return;
  }

  if (modeSelect.value === "ai" && currentPlayer === AI_PLAYER) {
    status.textContent = "Turn : AI";
    return;
  }

  status.textContent = `Turn : ${getPlayerDisplayName(currentPlayer)}`;
}

// ----------------- WORKER -----------------
let worker = null;
let jobId = 0;
let aiOpeningRequested = false;

function initWorker() {
  try {
    if (worker) worker.terminate();

    worker = new Worker("/aiWorker.js");

    worker.onerror = (e) => {
      console.error("❌ Worker error message:", e.message);
      console.error("📄 file:", e.filename, "line:", e.lineno, "col:", e.colno);
      console.error("🔎 full event:", e);
      console.warn("Le worker IA a échoué. Voir la console.");
    };

    worker.onmessage = (e) => {
      const msg = e.data;

      if (msg.type === "inited") {
  if (
    (modeSelect.value === "ai" || modeSelect.value === "challenge") &&
    firstPlayerSelect.value === "ai"
  ) {
    maybePlayAI();
  }
}

      if (msg.type === "move") {
        if (msg.jobId !== jobId) return;
        handleAIMove(msg.move);
      }
    };

    worker.postMessage({
      type: "init",
      size,
      ai: AI_PLAYER,
      human: HUMAN_PLAYER
    });
  } catch (e) {
    console.error("❌ Worker blocked (file://). Use Live Server.", e);
    worker = null;
    status.textContent = "⚠️ IA bloquée : ouvre avec Live Server";
  }
}

// ----------------- BOARD UI -----------------
function buildBoard() {
  board.innerHTML = "";
  cells = [];

  for (let i = 0; i < N; i++) {
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.dataset.index = i;
    board.appendChild(cell);
    cells.push(cell);
    cell.addEventListener("click", () => handleMove(i));
  }
}

// ----------------- VISUALS -----------------
function placeStoneVisual(i, player) {
  const cell = cells[i];
  if (!cell) return;

  document.querySelectorAll(".cell.last-move").forEach((c) => {
    c.classList.remove("last-move");
  });

  lastMoveIndex = i;

  cell.classList.add("placing");
  cell.classList.remove("black", "white");
  cell.classList.add(player);
  cell.classList.add("last-move");

  setTimeout(() => {
    if (cell) cell.classList.remove("placing");
  }, 200);
}

// ----------------- WIN DETECTION -----------------
function collectLine(row, col, dr, dc, player) {
  const indices = [];
  let r = row;
  let c = col;

  while (inBounds(r - dr, c - dc) && grid[idxOf(r - dr, c - dc)] === player) {
    r -= dr;
    c -= dc;
  }

  while (inBounds(r, c) && grid[idxOf(r, c)] === player) {
    indices.push(idxOf(r, c));
    r += dr;
    c += dc;
  }

  return indices;
}

function getWinningLine(index) {
  const player = grid[index];
  if (!player) return null;

  const [row, col] = rcOf(index);

  for (const [dr, dc] of DIRS) {
    const line = collectLine(row, col, dr, dc, player);
    if (line.length >= 5) return line.slice(0, 5);
  }

  return null;
}

function checkWinWithLine(player) {
  const directions = [
    { dr: 0, dc: 1 },
    { dr: 1, dc: 0 },
    { dr: 1, dc: 1 },
    { dr: 1, dc: -1 }
  ];

  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const startIndex = row * size + col;
      if (grid[startIndex] !== player) continue;

      for (const { dr, dc } of directions) {
        const line = [{ row, col, index: startIndex }];

        for (let step = 1; step < 5; step++) {
          const r = row + dr * step;
          const c = col + dc * step;

          if (r < 0 || r >= size || c < 0 || c >= size) break;

          const idx = r * size + c;
          if (grid[idx] !== player) break;

          line.push({ row: r, col: c, index: idx });
        }

        if (line.length === 5) {
          winningLine = line;
          return line;
        }
      }
    }
  }

  return null;
}

// ----------------- CHAT -----------------
let unreadCount = 0;

function sendMessage() {
  const input =
    document.getElementById(
      "chatInput"
    );

  if (!input || !socket) {
    return;
  }

  const message =
    input.value.trim();

  if (!message) {
    return;
  }

  /*
   * Même interface, mais événement
   * différent selon le mode.
   */
  if (
    modeSelect.value ===
    "tournament"
  ) {
    socket.emit(
      "sendTournamentMessage",
      {
        message
      }
    );
  } else if (
    modeSelect.value ===
    "online"
  ) {
    /*
     * Conserver le format attendu
     * par ton ancien serveur.
     */
    socket.emit(
      "sendMessage",
      message
    );
  } else {
    return;
  }

  input.value = "";
}

function updateChatMode() {
  const chatHeader =
    document.getElementById(
      "chatHeader"
    );

  const chatBox =
    document.getElementById(
      "chatBox"
    );

  if (!chatHeader) {
    return;
  }

  chatHeader.innerHTML =
  '💬 Chat <span id="chatBadge"></span>';

  unreadCount = 0;

  if (chatBox) {
    chatBox.innerHTML =
      "Aucun message...";
  }
}

function addChatMessage(name, message) {
  const box = document.getElementById("chatBox");
  const chatContentLocal = document.getElementById("chatContent");

  if (!box) return;

  if (box.textContent.trim() === "Aucun message...") {
    box.innerHTML = "";
  }

  const div = document.createElement("div");
  div.textContent = `${name}: ${message}`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

// ----------------- SHARE -----------------
async function shareMatch(winnerName) {
  const shareUrl = window.location.origin;

  const shareText = `${winnerName} just won on Gomoku 🔥
Match score: ${currentBlackName} ${matchScore.black} - ${matchScore.white} ${currentWhiteName}

Play Gomoku online with real players 🔥
Train your brain and strategy 🧠

Can you beat me? 😏

${shareUrl}`;

  try {
    const imageBlob = await createShareImage(winnerName);

    if (imageBlob) {
      const imageFile = new File([imageBlob], "gomoku-match.png", {
        type: "image/png"
      });

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [imageFile] })) {
        await navigator.share({
          title: "Gomoku Online",
          text: shareText,
          url: shareUrl,
          files: [imageFile]
        });
        return;
      }
    }

    if (navigator.share) {
      await navigator.share({
        title: "Gomoku Online",
        text: shareText,
        url: shareUrl
      });
    } else {
      await navigator.clipboard.writeText(shareText);
      alert("Share text copied!");
    }
  } catch (err) {
    console.log("Share cancelled or failed:", err);
  }
}

async function shareMatchImage(winnerName) {
  try {
    const imageBlob = await createShareImage(winnerName);

    if (!imageBlob) return;

    const imageFile = new File([imageBlob], "gomoku-match.png", {
      type: "image/png"
    });

    if (navigator.share && navigator.canShare && navigator.canShare({ files: [imageFile] })) {
      await navigator.share({
        title: "Gomoku Match",
        files: [imageFile]
      });
    } else {
      const link = document.createElement("a");
      link.download = "gomoku-match.png";
      link.href = URL.createObjectURL(imageBlob);
      link.click();
      URL.revokeObjectURL(link.href);
    }
  } catch (error) {
    console.error("Share image error:", error);
  }
}

function forceHomeToolsDisplay() {
  const modeSelect =
    document.getElementById("mode");

  if (!modeSelect) return;

  const mode = modeSelect.value;

  const aiTools =
    document.querySelectorAll(".ai-tool");

    const challengeTools =
  document.querySelectorAll(".challenge-tool");

  const onlineTools =
    document.querySelectorAll(".online-tool");

  const pvpTools =
    document.querySelectorAll(".pvp-tool");

  const tournamentTools =
    document.querySelectorAll(
      ".tournament-tool"
    );

  aiTools.forEach((el) => {
    el.style.display = "none";
  });

  challengeTools.forEach((el) => {
  el.style.display = "none";
});

  onlineTools.forEach((el) => {
    el.style.display = "none";
  });

  pvpTools.forEach((el) => {
    el.style.display = "none";
  });

  tournamentTools.forEach((el) => {
    el.style.display = "none";
  });

  if (mode === "ai") {
    aiTools.forEach((el) => {
      el.style.display = "";
    });

    pvpTools.forEach((el) => {
      el.style.display = "";
    });
  }

  if (mode === "challenge") {
  const challengeTypeSelect =
    document.getElementById("challengeType");

    if (!challengeTypeSelect.value) {
  challengeTypeSelect.value = "ranked";
}

  const isRanked =
    challengeTypeSelect?.value === "ranked";

  challengeTools.forEach((el) => {
    if (el.id === "challengeTypeGroup") {
      el.style.display = "";
    } else {
      el.style.display = isRanked ? "" : "none";
    }
  });

  aiTools.forEach((el) => {
    el.style.display = "";
  });

  const restartBtn = document.getElementById("reset");
const isRankedChallenge =
  mode === "challenge" &&
  document.getElementById("challengeType")?.value === "ranked";

if (restartBtn && isRankedChallenge) {
  restartBtn.style.display = "none";
}

  const aiLevelGroup =
  document.getElementById("aiLevel")
    ?.closest(".control-group");

const firstPlayerGroup =
  document.getElementById("firstPlayer")
    ?.closest(".control-group");

if (aiLevelGroup) {
  aiLevelGroup.style.display = "";
}

if (firstPlayerGroup) {
  if (isRankedChallenge) firstPlayerGroup.style.setProperty("display", "none", "important");
  else firstPlayerGroup.style.display = "";
}
}

const playerNameGroup =
  document.getElementById("playerNameGroup");

const isRankedChallenge =
  mode === "challenge" &&
  document.getElementById("challengeType")?.value === "ranked";

if (playerNameGroup) {
  playerNameGroup.style.display =
    mode === "online" || isRankedChallenge
      ? ""
      : "none";
}

const resetBtn = document.getElementById("reset");

if (resetBtn) {
  resetBtn.style.display = isRankedChallenge ? "none" : "";
}

  if (mode === "online") {
    onlineTools.forEach((el) => {
      el.style.display = "";
    });

    if (mode === "online" && resetButton) {
  resetButton.style.display = "inline-block";
}
  }

  if (mode === "pvp") {
    pvpTools.forEach((el) => {
      el.style.display = "";
    });
  }

  if (mode === "tournament") {
    tournamentTools.forEach((el) => {
      el.style.display = "";
    });
  }

  if (chatContainer) {
    const showChat =
      mode === "online" ||
      mode === "tournament";

    chatContainer.style.display =
      showChat ? "block" : "none";
  }

  if (inviteBox && mode !== "online") {
    inviteBox.style.display = "none";
  }

  syncRankedOpeningControl();
  const onlinePanel =
    document.querySelector(".online-panel");

  if (onlinePanel) {
    onlinePanel.style.display =
      mode === "online" ? "" : "none";
  }
}

async function createShareImage(winnerName) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  canvas.width = 1080;
  canvas.height = 1350;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.textAlign = "center";

  ctx.fillStyle = "#111827";
  ctx.font = "bold 64px Arial";
  ctx.fillText("GOMOKU ONLINE", canvas.width / 2, 100);

  ctx.fillStyle = "#2563eb";
  ctx.font = "bold 34px Arial";
  ctx.fillText("Can you beat me? 😈", canvas.width / 2, 160);

  ctx.fillStyle = "#111827";
  ctx.font = "48px Arial";
  ctx.fillText(`Winner: ${winnerName}`, canvas.width / 2, 235);

  ctx.fillStyle = "#f3f4f6";
  ctx.fillRect(210, 290, 660, 95);

  ctx.fillStyle = "#6b7280";
  ctx.font = "bold 22px Arial";
  ctx.fillText("MATCH SCORE", canvas.width / 2, 325);

  ctx.fillStyle = "#111827";
  ctx.font = "bold 30px Arial";
  ctx.fillText(
    `${currentBlackName} ${matchScore.black} - ${matchScore.white} ${currentWhiteName}`,
    canvas.width / 2,
    365
  );

  const boardCanvas = await html2canvas(board, {
    backgroundColor: null,
    scale: 2
  });

  ctx.drawImage(boardCanvas, 160, 430, 760, 760);

  ctx.fillStyle = "#6b7280";
  ctx.font = "28px Arial";
  ctx.fillText("Play free online with other players", canvas.width / 2, 1260);

  const link = document.createElement("a");
  link.download = "gomoku-match.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function getShareData(limit = 10) {
  const stones = [];

  for (let i = 0; i < grid.length; i++) {
    if (!grid[i]) continue;

    const row = Math.floor(i / size);
    const col = i % size;

    stones.push({
      row,
      col,
      player: grid[i],
      isWinning: winningLine.some((w) => w.index === i)
    });
  }

  const recent = stones.slice(-limit);

  if (recent.length === 0) {
    return {
      stones: [
        { x: 4, y: 3, color: "black", isWinning: false },
        { x: 5, y: 4, color: "white", isWinning: false },
        { x: 5, y: 5, color: "black", isWinning: false },
        { x: 6, y: 6, color: "white", isWinning: false },
        { x: 6, y: 7, color: "black", isWinning: false }
      ],
      winningOverlay: []
    };
  }

  let source = recent;

  if (winningLine.length > 0) {
    const winningIndexes = winningLine.map((w) => w.index);
    const winningStones = stones.filter((s) => winningIndexes.includes(s.row * size + s.col));

    const merged = [...recent];

    winningStones.forEach((ws) => {
      const exists = merged.some((m) => m.row === ws.row && m.col === ws.col);
      if (!exists) merged.push(ws);
    });

    source = merged;
  }

  const minRow = Math.min(...source.map((s) => s.row));
  const maxRow = Math.max(...source.map((s) => s.row));
  const minCol = Math.min(...source.map((s) => s.col));
  const maxCol = Math.max(...source.map((s) => s.col));

  const rowSpan = Math.max(1, maxRow - minRow);
  const colSpan = Math.max(1, maxCol - minCol);
  const span = Math.max(rowSpan, colSpan, 4);

  const mapped = source.map((s) => {
    const x = ((s.col - minCol) / span) * 6 + 2;
    const y = ((s.row - minRow) / span) * 6 + 2;

    return {
      x,
      y,
      color: s.player === "black" ? "black" : "white",
      isWinning: s.isWinning,
      row: s.row,
      col: s.col
    };
  });

  const winningOverlay = mapped.filter((s) => s.isWinning);

  return {
    stones: mapped,
    winningOverlay
  };
}

// ----------------- GAME FLOW -----------------
function handleMove(i) {
  if (
  modeSelect.value === "challenge" &&
  document.getElementById("challengeType")?.value === "ranked"
) {
  const nameInput = document.getElementById("playerName");
  const playerName = String(nameInput?.value || "").trim();

  if (!playerName) {
    status.textContent = "⚠️ Please enter your name first.";

    if (nameInput) {
      nameInput.focus();
    }

    return;
  }
}

  if (gameOver) return;
  if (grid[i]) return;
  if (isWatching) return;

  if (
  modeSelect.value === "tournament" &&
  !isTournamentMatchActive
) {
  status.textContent =
    "⏳ Wait until both players have joined the match.";
  lockBoard();
  return;
}

if (
  modeSelect.value === "online" &&
  !myColor
) {
  status.textContent =
    "⏳ Wait until your opponent accepts the match.";
  lockBoard();
  return;
}

  if (
  modeSelect.value === "online" ||
  isTournamentMatchActive
) {
    if (!socket?.connected) return;
    if (!myColor) return;

    if (currentPlayer !== myColor) {
      alert("Not your turn");
      status.textContent = "Not your turn";

      setTimeout(() => {
        if (modeSelect.value === "online" && myColor && !gameOver) {
          status.textContent =
            myColor === currentPlayer ? "Your turn" : "Opponent's turn";
        }
      }, 2000);

      return;
    }

    socket.emit("playMove", { index: i });
    return;
  }

  if (
  (modeSelect.value === "ai" ||
   modeSelect.value === "challenge") &&
  currentPlayer === AI_PLAYER
) {
  return;
}

  grid[i] = currentPlayer;
  if (isRankedOpeningMode() && currentPlayer === HUMAN_PLAYER) removeRankedOpeningNotice();
  localMoveHistory.push(i);
  localUndoAvailable = true;
  placeStoneVisual(i, currentPlayer);
  playPlaceSound();

  const line = getWinningLine(i);
  if (line) {
    gameOver = true;
    winningLine = line.map((idx) => {
      const [row, col] = rcOf(idx);
      return { row, col, index: idx };
    });

    lockBoard();
    line.forEach((idx) => cells[idx].classList.add("winner"));

    if (modeSelect.value === "online" && socket) {
  socket.emit("onlineGameWon", { winnerColor: currentPlayer });
} else {
  showWinner(getPlayerDisplayName(currentPlayer), currentPlayer);
}

    return;
  }

  if (finishRankedDrawIfFull()) return;
  currentPlayer = currentPlayer === "black" ? "white" : "black";
  document.body.classList.toggle("white-turn", currentPlayer === "white");
  updateTurnStatus();
  maybePlayAI();
}

function handleAIMove(i) {
  if (gameOver) return;

  if (
  modeSelect.value !== "ai" &&
  modeSelect.value !== "challenge"
) return;

  if (currentPlayer !== AI_PLAYER) return;
  if (i == null || grid[i]) return;

  grid[i] = currentPlayer;
  localMoveHistory.push(i);
  localUndoAvailable = true;

  placeStoneVisual(i, currentPlayer);
  playPlaceSound();

  const line = getWinningLine(i);
  if (line) {
    gameOver = true;
    winningLine = line.map((idx) => {
      const [row, col] = rcOf(idx);
      return { row, col, index: idx };
    });

    lockBoard();
    line.forEach((idx) => cells[idx].classList.add("winner"));
    showWinner(getPlayerDisplayName(currentPlayer), currentPlayer);
    return;
  }

  if (finishRankedDrawIfFull()) return;
  currentPlayer = HUMAN_PLAYER;
  document.body.classList.toggle("white-turn", false);
  status.textContent = `Turn : ${currentBlackName}`;
}

function maybePlayAI() {
  if (
  modeSelect.value === "challenge" &&
  document.getElementById("challengeType")?.value === "ranked"
) {
    const nameInput = document.getElementById("playerName");
    const playerName = String(nameInput?.value || "").trim();

    if (!playerName) {
      status.textContent = "⚠️ Please enter your name first.";
      return;
    }
  }
  if (!worker) return;
  if (gameOver) return;
  if (
  modeSelect.value !== "ai" &&
  modeSelect.value !== "challenge"
) return;
  if (currentPlayer !== AI_PLAYER) return;

  const opening = grid.every(value => value === null);
  if (opening && aiOpeningRequested) return;
  if (opening) aiOpeningRequested = true;

  jobId++;
  const level = Number(aiSelect.value || 3);

  const thinkMs =
    ({
      1: 120,
      2: 200,
      3: 320,
      4: 450,
      5: 650
    })[level] || 320;

  worker.postMessage({
    type: "think",
    jobId,
    grid,
    ai: AI_PLAYER,
    human: HUMAN_PLAYER,
    level,
    thinkMs
  });
}

// ----------------- ONLINE UI -----------------
function initOnlineUI() {

  if (onlinePlayersBox) onlinePlayersBox.innerHTML = "No players online";
  if (publicMatchesBox) publicMatchesBox.innerHTML = "No public matches";

  const playersStatus = document.getElementById("playersStatus");
  const matchesStatus = document.getElementById("matchesStatus");

  if (onlineInfo) {
    if (modeSelect && modeSelect.value === "online") {
      onlineInfo.textContent = 'Enter your name and click "Find a player" to appear online.';
      if (playersStatus) {
        playersStatus.textContent = 'Enter your name and click "Find a player" to appear online.';
      }
    } else {
      onlineInfo.textContent = 'Select "Online Multiplayer" mode to find players.';
      if (playersStatus) {
        playersStatus.textContent = 'Select "Online Multiplayer" mode to find players.';
      }
    }
  }

  if (matchesStatus) {
    matchesStatus.textContent = "No public matches";
  }
}

function renderOnlinePlayers(players) {
  onlinePlayers = Array.isArray(players) ? players : [];

  const playersStatus = document.getElementById("playersStatus");
if (playersStatus) {
  playersStatus.textContent = onlinePlayers.length
    ? `${onlinePlayers.length} player(s) online`
    : "No players online";
}

  if (!onlinePlayersBox) return;

  if (!onlinePlayers.length) {
    onlinePlayersBox.innerHTML = "No players online";
    return;
  }

  onlinePlayersBox.innerHTML = "";

  for (const player of onlinePlayers) {
    const row = document.createElement("div");
    row.className = "player-row";

    const label = document.createElement("span");
    let text = (player.name || "Unknown") + (player.code ? "#" + player.code : "");

    if (player.status === "playing") text += " — In Game";
    else text += " — Available";

    label.textContent = text;

    const btn = document.createElement("button");
    btn.className = "online-btn";

    if (player.status === "playing" || player.isMe) {
      btn.textContent = "Play";
      btn.disabled = true;
    } else if (player.id === pendingInviteTargetId) {
      btn.textContent = "Sent";
      btn.disabled = true;
      btn.style.opacity = "0.7";
    } else {
      btn.textContent = "Play";
      btn.disabled = false;
    }

    btn.addEventListener("click", () => {
      if (!socket) return;
      if (player.status === "playing" || player.isMe) return;
      if (pendingInviteTargetId) return;

      pendingInviteTargetId = player.id;
      pendingInviteTargetName = player.name || "player";
      if (onlineInfo) {
        onlineInfo.textContent = `Invitation sent to ${pendingInviteTargetName}.`;
      }

      renderOnlinePlayers(onlinePlayers);

      socket.emit("invitePlayer", { targetId: player.id });
    });

    row.appendChild(label);
    row.appendChild(btn);
    onlinePlayersBox.appendChild(row);
  }
}

function renderPublicMatches(matches) {
  const rawMatches = Array.isArray(matches) ? matches : [];

  const uniqueMatches = [];
  const seen = new Set();

  for (const match of rawMatches) {
    if (!match) continue;

    const key = match.id || `${match.blackName || ""}-${match.whiteName || ""}`;
    if (seen.has(key)) continue;

    seen.add(key);
    uniqueMatches.push(match);
  }

  publicMatches = uniqueMatches;

  const matchesStatus = document.getElementById("matchesStatus");
if (matchesStatus) {
  matchesStatus.textContent = publicMatches.length
    ? `${publicMatches.length} public match(es)`
    : "No public matches";
}

  if (!publicMatchesBox) return;

  if (!publicMatches.length) {
    publicMatchesBox.innerHTML = "No public matches";
    return;
  }

  publicMatchesBox.innerHTML = "";

  for (const match of publicMatches) {
    const row = document.createElement("div");
    row.className = "public-match-row";

    const label = document.createElement("span");
    label.textContent =
      `${match.blackName || "Black"} vs ${match.whiteName || "White"} — 👀 ${match.spectatorCount ?? 0} watching`;

    row.appendChild(label);

    if (match.canWatch) {
      const watchBtn = document.createElement("button");
      watchBtn.className = "watch-btn online-btn";

      const thisMatchIsWatched = isWatching && watchingMatchId === match.id;

      if (thisMatchIsWatched) {
        watchBtn.textContent = "Watching";
        watchBtn.disabled = true;
        watchBtn.classList.add("watching");
      } else {
        watchBtn.textContent = "Watch";
        watchBtn.disabled = false;
      }

      watchBtn.addEventListener("click", () => {
        if (!socket) return;

        watchingMatchId = match.id;
        isWatching = true;
        if (leaveMatchButton) leaveMatchButton.textContent = "Leave Watch";

        socket.emit("watchMatch", { matchId: match.id });
        renderPublicMatches(publicMatches);
      });

      row.appendChild(watchBtn);
    }

    publicMatchesBox.appendChild(row);
  }
}

// ----------------- SOCKET -----------------

function formatTournamentTime(
  milliseconds
) {
  const totalSeconds = Math.max(
    0,
    Math.ceil(milliseconds / 1000)
  );

  const minutes = Math.floor(
    totalSeconds / 60
  );

  const seconds =
    totalSeconds % 60;

  return (
    String(minutes).padStart(2, "0") +
    ":" +
    String(seconds).padStart(2, "0")
  );
}

function stopTournamentCountdown(hideTimer = false) {
  if (tournamentTimerInterval) {
    clearInterval(tournamentTimerInterval);
    tournamentTimerInterval = null;
  }

  tournamentTurnDeadline = null;

  if (tournamentTurnTimer && hideTimer) {
    tournamentTurnTimer.hidden = true;
    tournamentTurnTimer.style.display = "none";
  }
}

function updateTournamentCountdown() {
  if (
    !tournamentTurnDeadline ||
    !tournamentTurnTimerValue
  ) {
    return;
  }

  const remainingTime =
    tournamentTurnDeadline -
    Date.now();

  tournamentTurnTimerValue.textContent =
    formatTournamentTime(
      remainingTime
    );

  if (remainingTime <= 0) {
    tournamentTurnTimerValue.textContent =
      "00:00";

    stopTournamentCountdown(false);
  }
}

function startTournamentCountdown(deadline) {
  stopTournamentCountdown(false);

  /*
   * Ne jamais afficher le timer en dehors
   * d’une partie active du tournoi.
   */
  if (
    modeSelect.value !== "tournament" ||
    !isTournamentMatchActive ||
    gameOver
  ) {
    stopTournamentCountdown(true);
    return;
  }

  tournamentTurnDeadline = Number(deadline);

  if (!Number.isFinite(tournamentTurnDeadline)) {
    stopTournamentCountdown(true);
    return;
  }

  if (tournamentTurnTimer) {
  tournamentTurnTimer.hidden = false;
  tournamentTurnTimer.style.display = "";
}

  updateTournamentCountdown();

  tournamentTimerInterval = setInterval(
    updateTournamentCountdown,
    250
  );
}

function initSocket() {
  if (typeof io === "undefined") {
    console.warn("Socket.IO not loaded yet.");
    return;
  }

  socket = io({ auth: { tournamentToken: getTournamentToken() } });

  socket.on("connect", () => {
  const onlineSessionActive =
    localStorage.getItem("onlineSessionActive") === "true";

  const playerId =
    localStorage.getItem("onlinePlayerId");

  const name =
    localStorage.getItem("onlinePlayerName");

  if (
  modeSelect &&
  modeSelect.value === "online" &&
  onlineSessionActive &&
  playerId &&
  name
) {
    socket.emit("registerOnlinePlayer", {
      playerId,
      name
    });

    isOnlineRegistered = true;

    console.log(
      "✅ Online player automatically reconnected:",
      name
    );
  }
});

  socket.on("tournamentCreated", ({ tournament }) => {
  acceptTournamentMembership(tournament, "organizer");
  tournamentInfo.innerHTML = `
🏆 ${tournament.name}<br>
👑  Organizer: ${tournament.organizer || tournament.creator}<br>
Code: ${tournament.code}
`;
playersContent.style.display = "block";
playersToggle.textContent = "▼";

const startTournamentBtn = document.getElementById("startTournamentBtn");

if (startTournamentBtn) {
  startTournamentBtn.style.display = "inline-block";
}

  renderTournamentPlayers(tournament);
  closeTournamentForm();
});

socket.on(
  "tournamentColorChanged",
  ({ color }) => {
    myColor = color;
  }
);

socket.on(
  "tournamentTurnTimerStopped",
  () => {
    stopTournamentCountdown(true);

    if (tournamentTurnTimerValue) {
      tournamentTurnTimerValue.textContent =
        "02:00";
    }
  }
);

socket.on(
  "tournamentTurnTimerStarted",
  ({
    deadline,
    currentPlayerName
  }) => {
    if (
      modeSelect.value !== "tournament" ||
      !isTournamentMatchActive ||
      gameOver
    ) {
      stopTournamentCountdown(true);
      return;
    }

    startTournamentCountdown(deadline);

    if (status) {
      status.textContent =
        `⏱️ ${currentPlayerName}'s turn`;
    }
  }
);

socket.on(
  "tournamentTurnExpired",
  ({
    loserName,
    winnerName,
    message
  }) => {
    if (modeSelect.value !== "tournament" || !activeTournamentCode) return;
    stopTournamentCountdown(false);

    if (tournamentTurnTimerValue) {
      tournamentTurnTimerValue.textContent =
        "00:00";
    }

    if (status) {
      status.textContent =
        message ||
        `⏱️ ${loserName} a dépassé le temps. ` +
        `${winnerName} gagne la partie.`;
    }
  }
);

socket.on(
  "tournamentSeriesFinished",
  ({
    winnerName,
    player1,
    player2,
    player1Wins,
    player2Wins,
    standings
  }) => {
    if (modeSelect.value !== "tournament" || !activeTournamentCode) return;

    stopTournamentCountdown(true);

    gameOver = true;

    status.textContent =
      `🏆 ${winnerName} wins the series! ` +
      `${player1} ${player1Wins} - ` +
      `${player2Wins} ${player2}`;

    renderTournamentStandings(
      standings
    );
  }
);

socket.on(
  "tournamentFinished",
  ({
    tournamentCode,
    tournamentName,
    organizer,
    champion,
    runnerUp,
    thirdPlace,
    standings,
    finalMatch
  }) => {
    if (modeSelect.value !== "tournament" || tournamentCode !== activeTournamentCode) return;
    currentFinishedTournamentCode =
  tournamentCode;
    console.log(
      "🏆 Tournament completely finished:",
      {
        tournamentCode,
        tournamentName,
        organizer,
        champion,
        runnerUp,
        thirdPlace,
        finalMatch
      }
    );

    showTournamentTrophy({
      champion,
      runnerUp,
      thirdPlace,
      finalMatch,
      organizer
    });

    /*
     * Afficher le classement final
     * après quelques secondes.
     */
    setTimeout(() => {
      if (activeTournamentCode !== tournamentCode || modeSelect.value !== "tournament") return;
      renderTournamentStandings(
        standings || []
      );

      if (
        tournamentStandingsContent
      ) {
        tournamentStandingsContent
          .scrollIntoView({
            behavior: "smooth",
            block: "center"
          });
      }
    }, 5000);
  }
);

function clearClosedTournament(tournamentCode, message) {
    console.log(
      "🏁 Tournament closed:",
      tournamentCode
    );

    delete tournamentMemberships[tournamentCode];
    persistTournamentMemberships();
    renderAvailableTournaments(availableTournamentCache.filter(t => t.code !== tournamentCode));
    if (tournamentCode !== activeTournamentCode) return;
    activeTournamentCode = null;
    updateEndTournamentButton();
    if (startTournamentBtn) startTournamentBtn.style.display = "none";
    if (modeSelect.value !== "tournament") return;
    stopTournamentConfetti();
    hideTournamentTrophy();
    stopTournamentCountdown(true);

    currentFinishedTournamentCode =
      null;

    isTournamentMatchActive =
      false;

    myColor = null;
    gameOver = false;
    isWatching = false;
    watchingMatchId = null;

    if (closeTournamentBtn) {
      closeTournamentBtn.disabled =
        false;

      closeTournamentBtn.textContent =
        "🏁 Close Tournament";

      closeTournamentBtn.hidden =
        true;
    }

    if (tournamentPlayerNameInput) {
      tournamentPlayerNameInput.value =
        "";
    }

    if (tournamentNameInput) {
      tournamentNameInput.value =
        "";
    }

    if (tournamentCodeInput) {
      tournamentCodeInput.value =
        "";
    }

    if (tournamentInfo) {
      tournamentInfo.textContent =
        "Organizer creates a tournament. " +
        "Players join with the code.";
    }

    const tournamentPlayersList =
      document.getElementById(
        "tournamentPlayersList"
      );

    if (tournamentPlayersList) {
      tournamentPlayersList.innerHTML =
        "";
    }

    if (tournamentMatchesList) {
      tournamentMatchesList.innerHTML =
        "";
    }

    if (tournamentMatchesSection) {
      tournamentMatchesSection.style
        .display = "none";
    }

    if (tournamentStandingsContent) {
      tournamentStandingsContent
        .textContent =
        "Standings will appear after a series.";
    }

    /*
     * Retourner automatiquement tout le
     * monde au mode 2 Players.
     */
    modeSelect.value = "pvp";

    modeSelect.dispatchEvent(
      new Event("change")
    );

    if (status) {
      status.textContent =
        message ||
        "🏁 Tournament closed.";
    }
}
socket.on("tournamentClosed", ({tournamentCode, message}) => clearClosedTournament(tournamentCode, message));

socket.on(
  "tournamentSeriesClosed",
  ({
    board: emptyBoard,
    winnerName,
    player1,
    player2,
    player1Wins,
    player2Wins
  }) => {
    if (modeSelect.value !== "tournament" || !activeTournamentCode) return;
    /*
 * Ne pas vider la grille.
 * On conserve le dernier match qui a donné la victoire.
 */
gameOver = true;
isTournamentMatchActive = false;
winnerAlreadyCounted = true;

highlightWinningLineFromBoard();
lockBoard();

    gameOver = true;
    currentPlayer = "black";
    myColor = null;
    isTournamentMatchActive = false;
    winnerAlreadyCounted = true;

    lockBoard();

    document.body.classList.remove(
      "white-turn"
    );

    const shareContainer =
  document.getElementById(
    "shareContainer"
  );

if (shareContainer) {
  shareContainer.style.display = "none";
}

    status.textContent =
      `🏆 ${winnerName} wins the series! ` +
      `${player1} ${player1Wins} - ` +
      `${player2Wins} ${player2}`;

    console.log(
      "✅ Tournament grid cleared"
    );
  }
);

socket.on("tournamentMemberships", (memberships) => {
  const previousCode = activeTournamentCode;
  tournamentMemberships = Object.create(null);
  for (const {code, ...member} of memberships || []) tournamentMemberships[code] = member;
  persistTournamentMemberships();
  renderAvailableTournaments(availableTournamentCache);
  if (previousCode && !tournamentMemberships[previousCode]) {
    // A tournament may have been closed while this device was offline.
    clearClosedTournament(previousCode, "🏁 Tournament no longer available.");
  }
  updateEndTournamentButton();
});
socket.on("tournamentAvailableUpdated", (tournaments) => {
  console.log("🏆 Available tournaments:", tournaments);
  renderAvailableTournaments(tournaments);
});

socket.on("tournamentJoined", ({ tournament, role, playerName }) => {
  acceptTournamentMembership(tournament, role === "organizer" ? "organizer" : "player", playerName);
  tournamentInfo.innerHTML = `
🏆 ${tournament.name}<br>
👑  Organizer: ${tournament.organizer || tournament.creator}<br>
Code: ${tournament.code}
`;
playersContent.style.display = "block";
playersToggle.textContent = "▼";

  renderTournamentPlayers(tournament);
  closeTournamentForm();
});

socket.on("tournamentUpdated", (tournament) => {
  if (modeSelect.value !== "tournament" || tournament.code !== activeTournamentCode) return;

  playersContent.style.display = "block";
playersToggle.textContent = "▼";

renderTournamentPlayers(tournament);
renderTournamentMatches(tournament);

renderTournamentStandings(
  tournament.standings || []
);

});

socket.on("tournamentStarted", (tournament) => {
  if (modeSelect.value !== "tournament" || tournament.code !== activeTournamentCode) return;
hideTournamentTrophy();
  console.log("Tournament started:", tournament);

  if (startTournamentBtn) {
    startTournamentBtn.style.display = "none";
  }

  tournamentInfo.innerHTML = `
    🏆 ${tournament.name}<br>
    👑 Organizer: ${tournament.organizer || tournament.creator}<br>
    Code: ${tournament.code}<br>
    ✅ Tournament started<br>
    Matches generated: ${tournament.matches?.length || 0}
  `;

  renderTournamentPlayers(tournament);
  renderTournamentMatches(tournament);
});

socket.on("tournamentMatchRoomUpdated", ({
  tournamentCode,
  roomId,
  match
}) => {
  console.log("Tournament match room updated:", {
    tournamentCode,
    roomId,
    match
  });

  if (!match || tournamentCode !== activeTournamentCode || modeSelect.value !== "tournament") return;

  const myName =
    tournamentPlayerNameInput?.value.trim() || "";

  const opponentName =
    myName === match.player1
      ? match.player2
      : match.player1;

  if (match.joinedPlayers?.length >= 2) {
    status.textContent =
      `✅ ${match.player1} vs ${match.player2} — Match ready`;

    alert(
      `${match.player1} and ${match.player2} are ready to play.`
    );
  } else {
    status.textContent =
      `⏳ Waiting for ${opponentName} to click Play`;

    alert(
      `You joined the match room. Waiting for ${opponentName}.`
    );
  }
});

socket.on(
  "tournamentWaitingForOpponent",
  ({
    matchId,
    playerName,
    opponentName
  }) => {
    lockBoard();
    status.textContent =
      `⏳ Waiting for ${opponentName} to join`;

    const button = document.querySelector(
      `.playTournamentMatchBtn[data-match-id="${matchId}"]`
    );

    if (button) {
      button.textContent =
        `⏳ Waiting for ${opponentName}`;

      button.disabled = true;
    }

    console.log(
      `${playerName} is waiting for ${opponentName}`
    );
  }
);

socket.on(
  "tournamentOpponentWaiting",
  ({
    tournamentCode,
    matchId,
    waitingPlayer
  }) => {
    if (tournamentCode !== activeTournamentCode || modeSelect.value !== "tournament") return;
    lockBoard();

gameOver = false;
myColor = null;
isTournamentMatchActive = false;
    const myName =
      tournamentPlayerNameInput?.value
        .trim() || "";

    status.textContent =
      `🎮 ${waitingPlayer} is ready to play against you`;

    const button = document.querySelector(
      `.playTournamentMatchBtn[data-match-id="${matchId}"]`
    );

    if (button) {
      button.textContent =
        `▶️ Join ${waitingPlayer}`;

      button.disabled = false;
    }

    alert(
      `${waitingPlayer} is ready to play against you.`
    );

    console.log(
      `${waitingPlayer} is waiting for ${myName} ` +
      `in tournament ${tournamentCode}`
    );
  }
);

socket.on("tournamentError", ({ message }) => {
  if (closeTournamentBtn) { closeTournamentBtn.disabled = false; closeTournamentBtn.textContent = "🏁 Close Tournament"; }
  if (endTournamentBtn) endTournamentBtn.disabled = false;
  alert(message);
});

  socket.on("connect", () => {
    socket.emit("getAvailableTournaments");
    if (modeSelect.value === "tournament" && activeTournamentCode) resumeTournament(activeTournamentCode);
    console.log("✅ Connected to server:", socket.id);
  });

  socket.on("disconnect", () => {
    if (modeSelect.value === "tournament") {
      isTournamentMatchActive = false;
      stopTournamentCountdown(true);
      lockBoard();
    }
  });
  socket.on("receiveMessage", ({ name, message }) => {
    addChatMessage(name, message);

    const myName = document.getElementById("playerName")?.value?.trim();

    if (name !== myName) {
      unreadCount++;

      const badge = document.getElementById("chatBadge");
      if (badge) {
        badge.style.display = "inline-block";
        badge.textContent = unreadCount;
      }
    }
  });

  socket.on(
  "receiveTournamentMessage",
  ({
    tournamentCode,
    name,
    message,
    role
  }) => {
    if (
      modeSelect.value !==
      "tournament"
    ) {
      return;
    }

    const currentCode = activeTournamentCode;

    /*
     * Sécurité supplémentaire côté client :
     * ne pas afficher le message si le code
     * ne correspond pas au tournoi ouvert.
     */
    if (
      tournamentCode !== currentCode
    ) {
      return;
    }

    const displayName =
      role === "organizer"
        ? `👑 ${name}`
        : name;

    addChatMessage(
      displayName,
      message
    );

    const myName =
      tournamentPlayerNameInput?.value
        .trim() || "";

    if (name !== myName) {
      unreadCount++;

      const badge =
        document.getElementById(
          "chatBadge"
        );

      if (badge) {
        badge.style.display =
          "inline-block";

        badge.textContent =
          unreadCount;
      }
    }
  }
);

socket.on(
  "tournamentChatError",
  ({ message }) => {
    alert(
      message ||
      "Tournament chat error."
    );
  }
);

  socket.on("onlinePlayers", (players) => {
    renderOnlinePlayers(players);
  });

  socket.on("publicMatches", (matches) => {
    renderPublicMatches(matches);
  });

  socket.on("inviteSent", () => {
    if (pendingInviteTargetName && onlineInfo) {
      onlineInfo.textContent = `Invitation sent to ${pendingInviteTargetName}.`;
    }
  });

  socket.on("matchInvite", ({ fromId, fromName }) => {
    currentInviteFrom = fromId;
    if (inviteText) inviteText.textContent = `${fromName} wants to play with you`;
    if (inviteBox) inviteBox.style.display = "block";
  });

  socket.on("errorMessage", (message) => {
    if (
      message === "Invitation declined." ||
      message === "This player is no longer online." ||
      message === "One of the players is already in a game."
    ) {
      pendingInviteTargetId = null;
      pendingInviteTargetName = "";
      renderOnlinePlayers(onlinePlayers);
      if (onlineInfo) onlineInfo.textContent = message;
      return;
    }

    if (message === "Not your turn") {
      alert("Not your turn");
      status.textContent = "Not your turn";

      setTimeout(() => {
        if (modeSelect.value === "online" && myColor && !gameOver) {
          status.textContent =
            myColor === currentPlayer ? "Your turn" : "Opponent's turn";
        }
      }, 2000);

      return;
    }

    status.textContent = message;
  });

  socket.on("watchStart", ({
  matchId,
  board: matchBoard,
  blackName,
  whiteName,
  currentPlayer: watchedCurrentPlayer,
  gameOver: watchedGameOver,
  winnerName,
  matchScore: serverMatchScore,
  isTournamentMatch,
  organizerWatching,
  turnDeadline
}) => {
  isWatching = true;
  watchingMatchId = matchId;
  myColor = null;
  isTournamentMatchActive =
  isTournamentMatch === true;

const isOrganizerWatching =
  organizerWatching === true;
  gameOver = !!watchedGameOver;
  winnerAlreadyCounted = true;
  lastMoveIndex = null;
  winningLine = [];

  currentBlackName = blackName || "Black";
  currentWhiteName = whiteName || "White";
  matchScore = {
  black: Number(serverMatchScore?.black || 0),
  white: Number(serverMatchScore?.white || 0)
};
  currentPlayer = watchedCurrentPlayer || "black";

  if (Array.isArray(matchBoard) && matchBoard.length === N) {
    applyBoardFromServer(matchBoard);
  } else {
    applyBoardFromServer(Array(N).fill(null));
  }

  renderMatchScore();

  if (
  isTournamentMatchActive &&
  turnDeadline &&
  !gameOver
) {
  startTournamentCountdown(
    turnDeadline
  );
} else {
  stopTournamentCountdown(true);
}

  document.body.classList.add("watching-mode");
  board.classList.add("spectator-board");
  document.body.classList.toggle("white-turn", currentPlayer === "white");

  if (leaveMatchButton) {
    leaveMatchButton.textContent = "Leave Watch";
  }

  lockBoard();

if (gameOver) {
  if (winnerName) {
    highlightWinningLineFromBoard();
  }
} else {
  status.textContent =
    isOrganizerWatching
      ? `👑 Referee watching ${currentBlackName} vs ${currentWhiteName}`
      : `👀 Watching ${currentBlackName} vs ${currentWhiteName}`;
}

  renderPublicMatches(publicMatches);
});

  socket.on("gameStart", ({
  color,
  opponentName,
  blackName,
  whiteName,
  board: matchBoard,
  currentPlayer: serverCurrentPlayer,
  winnerName,
  matchScore: serverMatchScore,
  isTournamentMatch
}) => {
stopTournamentCountdown(true);

if (
  modeSelect.value === "online" &&
  resetButton
) {
  resetButton.style.display = "none";
  resetButton.textContent = "Restart";
}

if (tournamentTurnTimerValue) {
  tournamentTurnTimerValue.textContent = "02:00";
}

isTournamentMatchActive =
  modeSelect.value === "tournament" &&
  isTournamentMatch === true;

updateModeSpecificUI();
    document.body.classList.remove("watching-mode");
    board.classList.remove("spectator-board");
    isWatching = false;
    watchingMatchId = null;
    unlockBoard();

    pendingInviteTargetId = null;
    pendingInviteTargetName = "";

    myColor = color;
    matchScore = {
  black: Number(serverMatchScore?.black || 0),
  white: Number(serverMatchScore?.white || 0)
};
    winnerAlreadyCounted = false;

    currentBlackName = blackName || (color === "black" ? myPlayerName : opponentName || "Black");
    currentWhiteName = whiteName || (color === "white" ? myPlayerName : opponentName || "White");

    renderMatchScore();

    currentPlayer = serverCurrentPlayer || "black";
    gameOver = false;
    winningLine = [];
    applyBoardFromServer(matchBoard || Array(N).fill(null));

    document.body.classList.toggle("white-turn", currentPlayer === "white");

    if (winnerName) {
      showWinner(winnerName);
      return;
    }

    if (myColor === currentPlayer) {
      status.textContent = `Your turn vs ${opponentName || "Opponent"}`;
    } else {
      status.textContent = `Opponent's turn vs ${opponentName || "Opponent"}`;
    }
  });

  socket.on("onlineUndoApplied", ({
  board: serverBoard,
  currentPlayer: serverCurrentPlayer,
  blackName,
  whiteName,
  matchScore: serverMatchScore
}) => {
  grid = [...serverBoard];

  currentPlayer = serverCurrentPlayer;

  currentBlackName =
    blackName || currentBlackName;

  currentWhiteName =
    whiteName || currentWhiteName;

  matchScore =
    serverMatchScore || matchScore;

  gameOver = false;
  winnerAlreadyCounted = false;
  winningLine = [];
  lastMoveIndex = null;

  buildBoard();
  renderMatchScore();

  document.body.classList.toggle(
    "white-turn",
    currentPlayer === "white"
  );

  unlockBoard();
  updateTurnStatus();
});

  socket.on("movePlayed", ({ index, player }) => {
    if (gameOver) return;
    if (typeof index !== "number") return;
    if (index < 0 || index >= N) return;
    if (grid[index]) return;

    grid[index] = player;

    const cell = cells[index];
    if (cell) {
      document.querySelectorAll(".cell.last-move").forEach((c) => {
        c.classList.remove("last-move");
      });

      lastMoveIndex = index;

      cell.classList.remove("black", "white", "placing", "winner");
      cell.classList.add(player, "last-move", "placing");

      setTimeout(() => {
        if (cell) cell.classList.remove("placing");
      }, 200);
    }

    playPlaceSound();

    const line = getWinningLine(index);
    if (line) {
      gameOver = true;
      winningLine = line.map((idx) => {
        const [row, col] = rcOf(idx);
        return { row, col, index: idx };
      });

      lockBoard();
      line.forEach((idx) => {
        if (cells[idx]) cells[idx].classList.add("winner");
      });
      return;
    }

    currentPlayer = player === "black" ? "white" : "black";
    document.body.classList.toggle("white-turn", currentPlayer === "white");

    if (isWatching) {
      status.textContent = `👀 Watching ${currentBlackName} vs ${currentWhiteName}`;
      return;
    }

    status.textContent =
      currentPlayer === myColor ? "Your turn" : "Opponent's turn";
  });

  socket.on("matchState", ({
  matchId,
  board: serverBoard,
  blackName,
  whiteName,
  currentPlayer: serverCurrentPlayer,
  gameOver: serverGameOver,
  winnerName,
  matchScore: serverMatchScore
}) => {
    currentBlackName = blackName || "Black";
    currentWhiteName = whiteName || "White";
    matchScore = {
  black: Number(serverMatchScore?.black || 0),
  white: Number(serverMatchScore?.white || 0)
};
    renderMatchScore();
    currentPlayer = serverCurrentPlayer || "black";
    gameOver = !!serverGameOver;

    if (Array.isArray(serverBoard) && serverBoard.length === N) {
      applyBoardFromServer(serverBoard);
    }

    if (isWatching) {
      watchingMatchId = matchId || watchingMatchId;
      document.body.classList.add("watching-mode");
      board.classList.add("spectator-board");
    }

    document.body.classList.toggle("white-turn", currentPlayer === "white");

    if (gameOver) {
      lockBoard();
      if (winnerName) showWinner(winnerName);
      return;
    }

    unlockBoard();
    updateTurnStatus();
  });

  socket.on("gameDraw", (data) => {
  console.log("🤝 Game draw:", data);

  if (status) {
    status.textContent =
      "🤝 Draw — no line of 5 is still possible. New game starting...";
  }
});

  socket.on("gameWon", ({ winnerName, blackName, whiteName, matchScore: serverMatchScore }) => {
  currentBlackName = blackName || currentBlackName;
  currentWhiteName = whiteName || currentWhiteName;
  matchScore = {
  black: Number(serverMatchScore?.black || 0),
  white: Number(serverMatchScore?.white || 0)
};

  gameOver = true;
  lockBoard();
  renderMatchScore();
  showWinner(winnerName);

  console.log("🔥 GAME WON RECEIVED", {
  winnerName,
  mode: modeSelect.value,
  goOnlineButton
});

if (
  modeSelect.value === "online" &&
  goOnlineButton
) {
  console.log("✅ SETTING PLAY AGAIN");

  goOnlineButton.textContent = "▶️ Play Again";
  goOnlineButton.dataset.action = "playAgain";
  goOnlineButton.classList.add("play-again");
  movePlayAgainToBoard(goOnlineButton);
}
});

  socket.on("onlineGameReset", ({
  board: serverBoard,
  currentPlayer: serverCurrentPlayer,
  blackName,
  whiteName,
  gameOver: serverGameOver,
  winnerName,
  matchScore: serverMatchScore,
  isTournamentMatch
}) => {

  restorePlayAgainButtons();

  if (isTournamentMatch) {
    stopTournamentCountdown(true);
  }

  unlockBoard();

  resetButton.textContent = "Restart";
  resetButton.style.background = "";

  if (goOnlineButton) {
  goOnlineButton.textContent = "🔎 Find a player";
  delete goOnlineButton.dataset.action;
  goOnlineButton.classList.remove("play-again");
}

    currentBlackName = blackName || currentBlackName;
    currentWhiteName = whiteName || currentWhiteName;
    matchScore = {
  black: Number(serverMatchScore?.black || 0),
  white: Number(serverMatchScore?.white || 0)
};
    winnerAlreadyCounted = false;
    renderMatchScore();

    applyBoardFromServer(serverBoard || Array(N).fill(null));

    gameOver = !!serverGameOver;
    currentPlayer = serverCurrentPlayer || "black";
    winningLine = [];

    document.body.classList.toggle("white-turn", currentPlayer === "white");

    if (gameOver) {
      lockBoard();
      if (winnerName) showWinner(winnerName);
      return;
    }

    const shareContainer = document.getElementById("shareContainer");
    if (shareContainer) {
      shareContainer.style.display = "none";
    }

    if (isWatching) {
      status.textContent = `👀 Watching ${currentBlackName} vs ${currentWhiteName}`;
    } else {
      status.textContent =
        myColor === currentPlayer ? "Your turn" : "Opponent's turn";
    }
  });

  socket.on("watchEnded", () => {
  isWatching = false;
  watchingMatchId = null;

  document.body.classList.remove("watching-mode");
  board.classList.remove("spectator-board");
  unlockBoard();

  if (leaveMatchButton) {
    leaveMatchButton.textContent = "End Match";
  }

  renderPublicMatches(publicMatches);
  updateTurnStatus();
});

  socket.on("matchEnded", ({ message, blackName, whiteName, matchScore: serverMatchScore }) => {
    document.body.classList.remove("watching-mode");
    board.classList.remove("spectator-board");
    isWatching = false;
    watchingMatchId = null;
    unlockBoard();

    const shareContainer = document.getElementById("shareContainer");
    if (shareContainer) {
      shareContainer.style.display = "none";
    }

    myColor = null;
    gameOver = true;
    currentPlayer = "black";
    currentBlackName = blackName || "Black";
    currentWhiteName = whiteName || "White";
    matchScore = serverMatchScore || { black: 0, white: 0 };
    winnerAlreadyCounted = false;
    renderMatchScore();

    grid.fill(null);
    localMoveHistory.length = 0;
    lastMoveIndex = null;
    winnerAlreadyCounted = false;
    winningLine = [];
    buildBoard();

    pendingInviteTargetId = null;
    pendingInviteTargetName = "";
    renderOnlinePlayers(onlinePlayers);

    status.textContent = message || "🎉 Match finished!";
    resetButton.textContent = "Play Again";
    resetButton.style.display = "inline-block";
    resetButton.style.background = "#28a745";
  });
}

function undoLastLocalMove(numberOfMoves = 1) {
  if (modeSelect.value === "tournament") {
    return;
  }

  if (!localUndoAvailable) {
  return;
}

  if (localMoveHistory.length === 0) {
    return;
  }

  gameOver = false;
  winnerAlreadyCounted = false;
  winningLine = [];

  let removed = 0;

  while (
    localMoveHistory.length > 0 &&
    removed < numberOfMoves
  ) {
    const index = localMoveHistory.pop();

    if (
      typeof index !== "number" ||
      index < 0 ||
      index >= grid.length
    ) {
      continue;
    }

    grid[index] = null;

    const cell = cells[index];

    if (cell) {
      cell.classList.remove(
        "black",
        "white",
        "winner",
        "last-move",
        "placing"
      );
    }

    removed++;
  }
  localUndoAvailable = false;

  lastMoveIndex =
    localMoveHistory.length > 0
      ? localMoveHistory[
          localMoveHistory.length - 1
        ]
      : null;

  document
    .querySelectorAll(".cell.last-move")
    .forEach((cell) => {
      cell.classList.remove("last-move");
    });

  if (
    lastMoveIndex !== null &&
    cells[lastMoveIndex]
  ) {
    cells[lastMoveIndex].classList.add(
      "last-move"
    );
  }

  const stonesPlayed =
    localMoveHistory.length;

  currentPlayer =
    stonesPlayed % 2 === 0
      ? "black"
      : "white";

  document.body.classList.toggle(
    "white-turn",
    currentPlayer === "white"
  );

  unlockBoard();

  if (modeSelect.value === "ai") {
    status.textContent =
      currentPlayer === HUMAN_PLAYER
        ? "Your turn"
        : "AI turn";
  } else {
    status.textContent =
      currentPlayer === "black"
        ? `Turn : ${currentBlackName}`
        : `Turn : ${currentWhiteName}`;
  }
}

// ----------------- RESET -----------------
function resetGame() {

  const nextMode = modeSelect.value;
  if (isRankedOpeningMode() && lastResetMode !== "challenge") {
    restoreRankedNameField();
  }
  if (nextMode === "challenge" && lastResetMode !== "challenge") {
    firstPlayerBeforeChallenge = firstPlayerSelect.value;
    firstPlayerSelect.value = getExplicitChallengeFirstPlayer();
  } else if (lastResetMode === "challenge" && nextMode !== "challenge") {
    if (firstPlayerBeforeChallenge !== null) {
      firstPlayerSelect.value = firstPlayerBeforeChallenge;
    }
    firstPlayerBeforeChallenge = null;
  }
  lastResetMode = nextMode;
  removeRankedOpeningNotice();
  if (isRankedOpeningMode()) {
    const number = getRankedNextGameNumber();
    rankedOpeningRound = { number, first: number % 2 === 1 ? "ai" : "human", finished: false };
    firstPlayerSelect.value = rankedOpeningRound.first;
  } else {
    rankedOpeningRound = null;
  }
  syncRankedOpeningControl();

  // Invalider une réponse du Worker issue de la manche précédente.
  jobId++;
  aiOpeningRequested = false;

  restorePlayAgainButtons();

  /*
   * Resynchroniser l'état Ranked
   * à chaque nouvelle partie.
   */
  const rankedChallengeNow =
    modeSelect.value === "challenge" &&
    document.getElementById(
      "challengeType"
    )?.value === "ranked";

  window.__rankedChallengeActive =
    rankedChallengeNow;

  if (rankedChallengeNow) {
    window.__challengeRoundApplied =
      false;

    window.__rankedChallengeRoundFinished =
      false;
  }

  stopTournamentCountdown(true);

if (tournamentTurnTimerValue) {
  tournamentTurnTimerValue.textContent =
    "02:00";
}
if (modeSelect.value !== "tournament") {
  isTournamentMatchActive = false;
}

updateModeSpecificUI();
  resetButton.textContent = "Restart";
  resetButton.style.background = "";

  if (leaveMatchButton) {
    leaveMatchButton.textContent = "End Match";
  }

  if (isWatching && socket) {
    socket.emit("leaveWatch");
  }

  document.body.classList.remove("watching-mode");
  board.classList.remove("spectator-board");
  unlockBoard();
  isWatching = false;
  watchingMatchId = null;
  const isRankedChallenge =
  modeSelect.value === "challenge" &&
  document.getElementById("challengeType")?.value === "ranked";

resetButton.style.display = isRankedChallenge ? "none" : "inline-block";

  if (modeSelect.value !== "online") {
  refreshPlayerNames();
}

  if (modeSelect.value !== "online") {
  if (onlineInfo) {
    onlineInfo.textContent = 'Select "Online Multiplayer" mode to find players.';
  }

  if (onlinePlayersBox) {
    onlinePlayersBox.innerHTML = "No players online";
  }

  if (publicMatchesBox) {
    publicMatchesBox.innerHTML = "No public matches";
  }

  isOnlineRegistered = false;
  myColor = null;
}

  grid.fill(null);
  
  localMoveHistory.length = 0;
localUndoAvailable = false;

  lastMoveIndex = null;
  winnerAlreadyCounted = false;
  gameOver = false;
  winningLine = [];
  document.body.classList.remove("white-turn");
  buildBoard();
  showRankedOpeningNotice();

  const shareContainer = document.getElementById("shareContainer");
  if (shareContainer) {
    shareContainer.style.display = "none";
  }

  renderMatchScore();

  if (modeSelect.value === "online") {
    if (socket && myColor) {
      socket.emit("resetOnlineGame");
    } else {
      currentPlayer = "black";
      status.textContent = "Online mode ready";
    }
    return;
  }

  if (
  (modeSelect.value === "ai" || modeSelect.value === "challenge") &&
  (isRankedOpeningMode() ? rankedOpeningRound?.first === "ai" : firstPlayerSelect.value === "ai")
) {
  currentPlayer = AI_PLAYER;
  status.textContent = "Turn : AI";
  maybePlayAI();
} else {
  currentPlayer = "black";
  status.textContent = `Turn : ${currentBlackName}`;
}
}

// ----------------- BUTTONS -----------------
if (undoLastMoveBtn) {
  undoLastMoveBtn.addEventListener("click", () => {
    const mode = modeSelect.value;

    // Aucun Undo en tournoi
    if (mode === "tournament") {
      return;
    }

    // =========================
    // ONLINE MULTIPLAYER
    // =========================
    if (mode === "online") {
      if (!socket || !socket.connected) {
        return;
      }

      socket.emit("undoOnlineMove");
      return;
    }

    // =========================
    // TWO PLAYERS
    // =========================
    if (mode === "pvp") {
      undoLastLocalMove(1);
      return;
    }

    // =========================
    // AI
    // =========================
    if (mode === "ai") {
      undoLastLocalMove(2);
    }
  });
}
resetButton.addEventListener("click", resetGame);
modeSelect.addEventListener("change", () => {
  if (modeSelect.value === "challenge") {
  const challengeTypeSelect = document.getElementById("challengeType");

  if (challengeTypeSelect) {
    challengeTypeSelect.value = "ranked";
  }

  challengeSessionActive = false;

  const playerNameGroup = document.getElementById("playerNameGroup");
  if (playerNameGroup) {
    playerNameGroup.style.display = "none";
  }

  document.getElementById("challengeFreeBtn")?.classList.add("active");
  document.getElementById("challengeRankedBtn")?.classList.remove("active");
}
  const challengeTypeSelect = document.getElementById("challengeType");
const isRankedChallenge =
  modeSelect.value === "challenge" &&
  challengeTypeSelect?.value === "ranked";

  challengeSessionActive = isRankedChallenge;
  localStorage.removeItem("challengeModeActive");

  updateChatMode();
  forceHomeToolsDisplay();
hideTournamentTrophy();
  const selectedMode = modeSelect.value;

  stopTournamentCountdown(true);

  if (tournamentTurnTimerValue) {
    tournamentTurnTimerValue.textContent = "02:00";
  }

  /*
   * Lorsque nous quittons le mode tournoi,
   * supprimer toutes les anciennes données du tournoi.
   */
  if (selectedMode !== "tournament") {
    isTournamentMatchActive = false;

    matchScore = {
      black: 0,
      white: 0
    };

    currentBlackName = "Black";
    currentWhiteName = "White";

    myColor = null;
    winnerAlreadyCounted = false;

    renderMatchScore();
  }

  resetGame();
  updateModeSpecificUI();

  if (
  modeSelect.value === "online" ||
  modeSelect.value === "tournament"
) {
  myColor = null;
  isTournamentMatchActive = false;
  lockBoard();
} else {
  unlockBoard();
}

  if (onlineInfo) {
    if (selectedMode === "online") {
      onlineInfo.textContent =
        'Enter your name and click "Find a player" to appear online.';
    } else {
      onlineInfo.textContent =
        'Select "Online Multiplayer" mode to find players.';
    }
  }
});

const challengeTypeSelect = document.getElementById("challengeType");

if (challengeTypeSelect) {
  challengeTypeSelect.addEventListener("change", () => {
    if (modeSelect.value !== "challenge") return;

    challengeSessionActive =
      challengeTypeSelect.value === "ranked";

    resetGame();
    forceHomeToolsDisplay();
  });
}

const challengeFreeBtn = document.getElementById("challengeFreeBtn");
const challengeRankedBtn = document.getElementById("challengeRankedBtn");

function selectChallengeType(type) {
  if (!challengeTypeSelect || !modeSelect) return;

  challengeTypeSelect.value = type;
  modeSelect.value = "challenge";

  challengeSessionActive =
  type === "ranked";

/*
 * IMPORTANT :
 * script.js et challenge.js doivent
 * utiliser exactement le même état Ranked.
 */
window.__rankedChallengeActive =
  type === "ranked";

if (type === "ranked") {
  window.__challengeRoundApplied =
    false;

  window.__rankedChallengeRoundFinished =
    false;
}

const playerNameGroup =
  document.getElementById(
    "playerNameGroup"
  );

if (playerNameGroup) {
  playerNameGroup.style.display =
    type === "ranked" ? "" : "none";
}

  challengeFreeBtn?.classList.toggle("active", type === "free");
  challengeRankedBtn?.classList.toggle("active", type === "ranked");

  challengeTypeSelect.dispatchEvent(
    new Event("change", { bubbles: true })
  );

  forceHomeToolsDisplay();
}

if (modeSelect?.value === "challenge") {
  selectChallengeType("ranked");
}

challengeFreeBtn?.addEventListener("click", () => {
  selectChallengeType("ranked");
});

challengeRankedBtn?.addEventListener("click", () => {
  selectChallengeType("ranked");
});

firstPlayerSelect.addEventListener("change", () => {
  if (isRankedOpeningMode()) {
    firstPlayerSelect.value = rankedOpeningRound?.first || getExplicitChallengeFirstPlayer();
    return;
  }
  if (modeSelect.value === "challenge") {
    const first = firstPlayerSelect.value === "human" ? "human" : "ai";
    localStorage.setItem("challengeFirstPlayerExplicit", first);
    localStorage.setItem("challengeFirstPlayer", first);
  }
  resetGame();
});

if (leaveMatchButton) {
  leaveMatchButton.addEventListener("click", () => {
    if (!socket) return;

    if (isWatching) {
      socket.emit("leaveWatch");

      isWatching = false;
      watchingMatchId = null;

      document.body.classList.remove("watching-mode");
      board.classList.remove("spectator-board");
      unlockBoard();

      leaveMatchButton.textContent = "End Match";
      renderPublicMatches(publicMatches);
      updateTurnStatus();
      return;
    }

    socket.emit("leaveMatch");
  });
}

if (acceptInviteButton) {
  acceptInviteButton.addEventListener("click", () => {
    if (!socket || !currentInviteFrom) return;

    socket.emit("acceptInvite", { fromId: currentInviteFrom });

    if (inviteBox) {
      inviteBox.style.display = "none";
    }

    currentInviteFrom = null;
  });
}

if (declineInviteButton) {
  declineInviteButton.addEventListener("click", () => {
    if (!socket || !currentInviteFrom) return;

    socket.emit("declineInvite", { fromId: currentInviteFrom });

    if (inviteBox) {
      inviteBox.style.display = "none";
    }

    currentInviteFrom = null;
  });
}

function getOnlinePlayerId() {
  let id = localStorage.getItem("onlinePlayerId");

  if (!id) {
    id =
      "online_" +
      Date.now() +
      "_" +
      Math.random().toString(36).slice(2, 10);

    localStorage.setItem("onlinePlayerId", id);
  }

  return id;
}

if (goOnlineButton) {
  goOnlineButton.addEventListener("click", () => {

    if (
  modeSelect.value === "online" &&
  goOnlineButton.dataset.action === "playAgain"
) {
  if (!socket || !socket.connected) {
    alert("Socket not connected.");
    return;
  }

  socket.emit("resetOnlineGame");
  return;
}

    console.log("✅ FIND A PLAYER CLICKED");

    const mode = modeSelect.value;
    const name = playerNameInput ? playerNameInput.value.trim() : "";

    if (mode !== "online") {
      alert('Please select "Online Multiplayer" mode first.');
      return;
    }

    if (!name) {
      alert("Please enter your name before going online.");
      return;
    }

    if (!socket) {
      alert("Online server is not ready yet.");
      return;
    }

    myPlayerName = name;
    myColor = null;

    if (!isOnlineRegistered) {
      localStorage.setItem("onlineSessionActive", "true");
localStorage.setItem("onlinePlayerName", name);

      socket.emit("registerOnlinePlayer", {
  playerId: getOnlinePlayerId(),
  name
});
      isOnlineRegistered = true;
    }

    if (onlineInfo) {
      onlineInfo.textContent = `You are online as ${name}. Choose a player or watch a public match.`;
    }

    if (onlinePlayersBox) {
      onlinePlayersBox.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
}

// ----------------- START -----------------
document.addEventListener("DOMContentLoaded", () => {
  initWorker();
  initSocket();
  initOnlineUI();
  initCollapsiblePanels();

  initTournamentControls();

  hideTournamentTrophy();
  if (modeSelect.value === "challenge") {
  const challengeTypeSelect =
    document.getElementById("challengeType");

  if (challengeTypeSelect) {
    challengeTypeSelect.value = "ranked";
  }

  challengeSessionActive = false;
}

resetGame();
updateModeSpecificUI();
forceHomeToolsDisplay();
  if (
  modeSelect.value === "online" ||
  modeSelect.value === "tournament"
) {
  lockBoard();
}

  if (chatContent) {
    chatContent.style.display = "none";
  }

  if (isChallengeMode === "true") {
    launchChallengeMode();
  }
});

document.addEventListener("DOMContentLoaded", () => {
  updateChatMode();
  document.getElementById("chatHeader")?.addEventListener("click", () => {
    unreadCount = 0;

    const badge = document.getElementById("chatBadge");
    if (badge) {
      badge.style.display = "none";
      badge.textContent = "0";
    }
  });
});

const shareSiteBtn = document.getElementById("shareSiteBtn");

if (shareSiteBtn) {
  shareSiteBtn.addEventListener("click", async () => {
    const shareData = {
  title: "Gomoku Online - Five in a Row",
  text: "Play Gomoku Online 🎮 Challenge players and train your brain!",
  url: "https://gomoku-morpion-5-online.onrender.com/download.html"
};

    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else {
        await navigator.clipboard.writeText(shareData.url);
        alert("Link copied!");
      }
    } catch (error) {
      console.log(error);
    }
  });
}
function initCollapsiblePanels() {
  const toggles = document.querySelectorAll(".collapse-toggle");

  toggles.forEach((toggle) => {
    toggle.addEventListener("click", () => {
      const box = toggle.closest(".collapsible-box");
      if (!box) return;

      box.classList.toggle("open");
    });
  });
}

async function generateShareImage(winnerName) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  canvas.width = 1080;
  canvas.height = 1400;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#111827";
  ctx.font = "bold 60px Arial";
  ctx.textAlign = "center";
  ctx.fillText("GOMOKU ONLINE", 540, 100);

  ctx.fillStyle = "#2563eb";
  ctx.font = "bold 34px Arial";
  ctx.fillText("Can you beat me? 😈", 540, 155);

  ctx.fillStyle = "#111827";
  ctx.font = "36px Arial";
  ctx.fillText(`Winner: ${winnerName}`, 540, 220);

  ctx.fillStyle = "#f3f4f6";
  ctx.fillRect(180, 260, 720, 90);

  ctx.fillStyle = "#6b7280";
  ctx.font = "bold 24px Arial";
  ctx.fillText("MATCH SCORE", 540, 295);

  ctx.fillStyle = "#111827";
  ctx.font = "bold 34px Arial";
  ctx.fillText(
    `${currentBlackName} ${matchScore.black} - ${matchScore.white} ${currentWhiteName}`,
    540,
    335
  );

  const boardCanvas = await html2canvas(board, {
    backgroundColor: null,
    scale: 2
  });

  ctx.drawImage(boardCanvas, 140, 400, 800, 800);

  ctx.fillStyle = "#6b7280";
  ctx.font = "28px Arial";
  ctx.textAlign = "center";
  ctx.fillText("Play free online with other players", 540, 1220);

  ctx.fillStyle = "#111827";
  ctx.font = "26px Arial";
  ctx.fillText("Play now:", 540, 1280);

  ctx.fillStyle = "#2563eb";
  ctx.font = "bold 28px Arial";
  ctx.fillText("gomoku-morpion-5-online.onrender.com/download.html", 540, 1335);

  const link = document.createElement("a");
  link.download = "gomoku-match.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}

let deferredPrompt = null;

const installBtn = document.getElementById("installBtn");

if (installBtn) {
  installBtn.style.display = "none";
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  console.log("Install prompt ready");

  if (installBtn) {
  installBtn.style.display = "none";
}
});

if (installBtn) {
  installBtn.addEventListener("click", async () => {
    if (!deferredPrompt) {
      console.log("No install prompt available yet");
      return;
    }

    try {
      await deferredPrompt.prompt();
      const choiceResult = await deferredPrompt.userChoice;

      if (choiceResult.outcome === "accepted") {
        console.log("PWA install accepted");
      } else {
        console.log("PWA install dismissed");
      }
    } catch (error) {
      console.error("PWA install failed:", error);
    }

    deferredPrompt = null;
    installBtn.style.display = "none";
  });
}

window.addEventListener("appinstalled", () => {
  console.log("PWA was installed");
  deferredPrompt = null;

  if (installBtn) {
    installBtn.style.display = "none";
  }
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register("/service-worker.js");
      console.log("Service worker registered", registration);
    } catch (error) {
      console.error("Service worker registration failed:", error);
    }
  });
}

// ===============================
// TOURNAMENT BASIC ACTIONS
// ===============================

let createTournamentBtn;
let joinTournamentBtn;
let tournamentPlayerNameInput;
let tournamentNameInput;
let tournamentCodeInput;
let tournamentFormFields;
let tournamentNameField;
let tournamentInfo;
let tournamentPlayers;
let startTournamentBtn;

function initTournamentControls() {
  createTournamentBtn =
    document.getElementById("createTournamentBtn");

  joinTournamentBtn =
    document.getElementById("joinTournamentBtn");

  tournamentPlayerNameInput =
    document.getElementById("tournamentPlayerName");

  tournamentNameInput =
    document.getElementById("tournamentName");

  tournamentCodeInput =
    document.getElementById("tournamentCode");

  tournamentInfo =
    document.getElementById("tournamentInfo");

  tournamentPlayers =
    document.getElementById("tournamentPlayers");

  startTournamentBtn =
    document.getElementById("startTournamentBtn");
  if (startTournamentBtn && !endTournamentBtn) {
    endTournamentBtn = document.createElement("button");
    endTournamentBtn.type = "button";
    endTournamentBtn.textContent = "🏁 End Tournament";
    endTournamentBtn.style.cssText = "background:#b91c1c;color:white;margin:6px;";
    startTournamentBtn.insertAdjacentElement("afterend", endTournamentBtn);
    endTournamentBtn.addEventListener("click", () => {
      const code = activeTournamentCode;
      if (!socket?.connected || !code || tournamentMemberships[code]?.role !== "organizer") return;
      if (!confirm(`End tournament ${code} for everyone? All tournament progress will be deleted.`)) return;
      socket.emit("closeTournament", {code});
    });
    updateEndTournamentButton();
  }

    tournamentFormFields =
  document.getElementById("tournamentFormFields");

tournamentNameField =
  document.getElementById("tournamentNameField");

  console.log("Tournament buttons:", {
    createTournamentBtn,
    joinTournamentBtn,
    startTournamentBtn
  });

  if (createTournamentBtn) {
    createTournamentBtn.addEventListener("click", () => {

      if (tournamentFormFields?.dataset.mode !== "create") {
  tournamentFormFields.style.display = "block";
  tournamentNameField.style.display = "block";
  tournamentFormFields.dataset.mode = "create";

  tournamentPlayerNameInput?.focus();
  return;
}
      console.log("✅ CREATE TOURNAMENT CLICKED");

      const playerName =
        tournamentPlayerNameInput?.value.trim() ||
        document.getElementById("playerName")?.value.trim();

      const name =
        tournamentNameInput?.value.trim();

      const code =
        tournamentCodeInput?.value
          .trim()
          .toUpperCase();

      if (!playerName) {
        alert("Please enter your player name.");
        return;
      }

      if (!name) {
        alert("Please enter a tournament name.");
        return;
      }

      if (!code) {
        alert("Please enter a tournament code.");
        return;
      }

      if (!socket || !socket.connected) {
        alert("Socket not connected.");
        console.log("Socket:", socket);
        return;
      }

      console.log(
        "📤 Sending createTournament:",
        {
          name,
          code,
          playerName
        }
      );

      socket.emit(
        "createTournament",
        {
          name,
          code,
          playerName
        }
      );
    });
  }

  if (joinTournamentBtn) {
    joinTournamentBtn.addEventListener("click", () => {

      if (tournamentFormFields?.dataset.mode !== "join") {
  tournamentFormFields.style.display = "block";
  tournamentNameField.style.display = "none";
  tournamentFormFields.dataset.mode = "join";

  tournamentPlayerNameInput?.focus();
  return;
}
      console.log("✅ JOIN TOURNAMENT CLICKED");

      const playerName =
        tournamentPlayerNameInput?.value.trim() ||
        document.getElementById("playerName")?.value.trim();

      const code =
        tournamentCodeInput?.value
          .trim()
          .toUpperCase();

      if (!playerName) {
        alert("Please enter your player name.");
        return;
      }

      if (!code) {
        alert("Please enter a tournament code.");
        return;
      }

      if (!socket || !socket.connected) {
        alert("Socket not connected.");
        console.log("Socket:", socket);
        return;
      }

      if (tournamentMemberships[code]) {
        resumeTournament(code);
        return;
      }
      if (!getTournamentToken()) { alert("Tournament identity unavailable."); return; }
      console.log(
        "📤 Sending joinTournament:",
        {
          code,
          playerName
        }
      );

      socket.emit(
        "joinTournament",
        {
          code,
          playerName
        }
      );
    });
  }

  if (startTournamentBtn) {
    startTournamentBtn.addEventListener("click", () => {
      console.log("✅ START TOURNAMENT CLICKED");

      const playerName =
        tournamentPlayerNameInput?.value.trim() ||
        document.getElementById("playerName")?.value.trim();

      const code = activeTournamentCode;

      if (!playerName) {
        alert("Please enter the organizer name.");
        return;
      }

      if (!code) {
        alert("Please enter the tournament code.");
        return;
      }

      if (!socket || !socket.connected) {
        alert("Socket not connected.");
        return;
      }

      socket.emit(
        "startTournament",
        {
          code,
          playerName
        }
      );
    });
  }
}

function closeTournamentForm() {
  if (tournamentFormFields) {
    tournamentFormFields.style.display = "none";
    tournamentFormFields.dataset.mode = "";
  }
}

function renderTournamentPlayers(tournament) {
  const tournamentPlayersList = document.getElementById("tournamentPlayersList");

  if (!tournamentPlayersList || !tournament || !Array.isArray(tournament.players)) return;

  if (tournament.code !== activeTournamentCode) return;
  tournamentPlayersList.replaceChildren();
  const heading = document.createElement("div");
  heading.textContent = `${tournament.name} (${tournament.code}) — Players: ${tournament.players.length}/10`;
  tournamentPlayersList.appendChild(heading);
  tournament.players.forEach((name, index) => {
    const row = document.createElement("div");
    row.textContent = `${index + 1}. ${name}`;
    tournamentPlayersList.appendChild(row);
  });
}

function renderTournamentStandings(
  standings = []
) {
  if (!tournamentStandingsContent) {
    return;
  }

  if (!standings.length) {
    tournamentStandingsContent.innerHTML =
      "No standings yet.";
    return;
  }

  tournamentStandingsContent.innerHTML =
    standings
      .map(
        (player, index) => `
          <div class="tournament-standing-row">
            <strong>
              ${index + 1}. ${player.name}
            </strong>
            — ${player.points} pts
            — ${player.seriesWins} wins
            — ${player.seriesLosses} losses
            — Games:
            ${player.gamesWon}-${player.gamesLost}
          </div>
        `
      )
      .join("");
}

function renderTournamentMatches(tournament) {
  if (
    !tournamentMatchesSection ||
    !tournamentMatchesContent ||
    !tournamentMatchesToggle ||
    !tournamentMatchesList ||
    !tournament ||
    !Array.isArray(tournament.matches)
  ) {
    return;
  }

  tournamentMatchesSection.style.display = "block";
  tournamentMatchesContent.style.display = "block";
  tournamentMatchesToggle.textContent = "▼";

  const currentPlayerName =
    tournamentMemberships[tournament.code]?.name || "";

  const organizerName =
    tournament.organizer ||
    tournament.creator ||
    "";

  const isOrganizer =
    tournamentMemberships[tournament.code]?.role === "organizer";

  tournamentMatchesList.innerHTML = tournament.matches
    .map((match, index) => {
      const seriesFinished =
        match.status === "finished" ||
        Boolean(match.winner);

      const waitingPlayer =
        match.waitingPlayer || null;

      const isCurrentPlayerWaiting =
        waitingPlayer === currentPlayerName;

      const opponentIsWaiting =
        Boolean(waitingPlayer) &&
        waitingPlayer !== currentPlayerName &&
        (
          currentPlayerName === match.player1 ||
          currentPlayerName === match.player2
        );

      const isPlayerInMatch =
        currentPlayerName === match.player1 ||
        currentPlayerName === match.player2;

      const canPlay =
        !isOrganizer &&
        !seriesFinished &&
        isPlayerInMatch;

      /*
       * L’organisateur peut regarder seulement
       * lorsque la partie est réellement active.
       */
      const canOrganizerWatch =
        isOrganizer &&
        !seriesFinished &&
        match.status === "playing" &&
        Boolean(match.liveMatchId);

      const organizerAlreadyWatching =
        canOrganizerWatch &&
        isWatching &&
        watchingMatchId === match.liveMatchId;

      return `
        <div
          class="tournament-match"
          style="margin:10px 0;"
        >
          <strong>
            Match ${index + 1}:
          </strong>

          ${match.player1}
          vs
          ${match.player2}

          <br>

          <small>
            Best of ${match.maxGames || 7} —
            first to ${match.winsRequired || 4} victories
          </small>

          <br>

          ${
            seriesFinished
              ? `
                <div class="tournament-series-finished">
                  ✅ Series finished<br>
                  🏆 Winner: ${match.winner}<br>
                  Final score:
                  ${match.player1}
                  ${match.player1Wins || 0}
                  -
                  ${match.player2Wins || 0}
                  ${match.player2}
                </div>
              `

              : canOrganizerWatch
                ? `
                  <button
                    type="button"
                    class="watchTournamentMatchBtn"
                    data-match-id="${match.id}"
                    data-live-match-id="${match.liveMatchId}"
                    ${organizerAlreadyWatching ? "disabled" : ""}
                  >
                    ${
                      organizerAlreadyWatching
                        ? "👑 Watching Match"
                        : "👀 Watch Match"
                    }
                  </button>
                `

              : isOrganizer
                ? `
                  <span style="font-size:13px;">
                    ⏳ Waiting for both players to start
                  </span>
                `

              : isCurrentPlayerWaiting
                ? `
                  <button
                    type="button"
                    class="playTournamentMatchBtn"
                    data-match-id="${match.id}"
                    disabled
                  >
                    ⏳ Waiting for opponent
                  </button>
                `

              : opponentIsWaiting
                ? `
                  <button
                    type="button"
                    class="playTournamentMatchBtn"
                    data-match-id="${match.id}"
                    data-player1="${match.player1}"
                    data-player2="${match.player2}"
                  >
                    ▶️ Join ${waitingPlayer}
                  </button>
                `

              : canPlay
                ? `
                  <button
                    type="button"
                    class="playTournamentMatchBtn"
                    data-match-id="${match.id}"
                    data-player1="${match.player1}"
                    data-player2="${match.player2}"
                  >
                    ▶️ Play
                  </button>
                `

              : `
                <span style="font-size:13px;">
                  Waiting for players
                </span>
              `
          }
        </div>
      `;
    })
    .join("");

  /*
   * Boutons Play et Join pour les joueurs.
   */
  document
    .querySelectorAll(
      ".playTournamentMatchBtn"
    )
    .forEach((button) => {
      button.addEventListener(
        "click",
        () => {
          const matchId =
            button.dataset.matchId;

          if (!socket) {
            alert(
              "Socket not connected."
            );
            return;
          }

          const tournamentCode = tournament.code;
          if (tournamentCode !== activeTournamentCode) return;

          const playerName = tournamentMemberships[tournamentCode]?.name || "";

          if (!playerName) {
            alert(
              "Please enter your player name."
            );
            return;
          }

          button.disabled = true;
          button.textContent =
            "Joining match...";

          lockBoard();

          socket.emit(
            "joinTournamentMatch",
            {
              tournamentCode,
              matchId,
              playerName
            }
          );
        }
      );
    });

  /*
   * Boutons Watch réservés à l’organisateur.
   */
  document
    .querySelectorAll(
      ".watchTournamentMatchBtn"
    )
    .forEach((button) => {
      button.addEventListener(
        "click",
        () => {
          if (!socket) {
            alert(
              "Socket not connected."
            );
            return;
          }

          const tournamentMatchId =
            button.dataset.matchId;

          const tournamentCode = tournament.code;
          if (tournamentCode !== activeTournamentCode) return;

          if (!tournamentCode) {
            alert(
              "Tournament code not found."
            );
            return;
          }

          if (!tournamentMatchId) {
            alert(
              "Tournament match not found."
            );
            return;
          }

          button.disabled = true;
          button.textContent =
            "Loading match...";

          /*
           * L’organisateur reste spectateur :
           * aucune couleur et grille verrouillée.
           */
          myColor = null;
          isWatching = true;
          isTournamentMatchActive = true;

          lockBoard();

          if (status) {
            status.textContent =
              "👑 Organizer is joining the match as referee...";
          }

          socket.emit(
            "watchTournamentMatch",
            {
              tournamentCode,
              tournamentMatchId
            }
          );
        }
      );
    });
}

function makeTournamentCode(name) {
  const cleanName = name.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 6);
  return (cleanName || "CUP") + Math.floor(1000 + Math.random() * 9000);
}


const playersHeader = document.getElementById("playersHeader");
const playersContent = document.getElementById("playersContent");
const playersToggle = document.getElementById("playersToggle");

const tournamentStandingsContent =
  document.getElementById(
    "tournamentStandingsContent"
  );

playersHeader?.addEventListener("click", () => {
  if (playersContent.style.display === "none") {
    playersContent.style.display = "block";
    playersToggle.textContent = "▼";
  } else {
    playersContent.style.display = "none";
    playersToggle.textContent = "▶️";
  }
});

tournamentMatchesHeader?.addEventListener("click", () => {
  const isClosed =
    tournamentMatchesContent.style.display === "none";

  tournamentMatchesContent.style.display =
    isClosed ? "block" : "none";

  tournamentMatchesToggle.textContent =
    isClosed ? "▼" : "▶️";
});


// ----------------- PUSH NOTIFICATION NAVIGATION -----------------
window.openRankedChallengeFromNotification = function () {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      window.openRankedChallengeFromNotification();
    }, { once: true });
    return true;
  }
  if (!modeSelect || !challengeTypeSelect) return false;
  // Ne pas réinitialiser une partie Ranked déjà ouverte.
  if (!isRankedOpeningMode()) {
    if (modeSelect.value !== "challenge") {
      modeSelect.value = "challenge";
      modeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    }
    selectChallengeType("ranked");
  } else {
    challengeRankedBtn?.classList.add("active");
    challengeFreeBtn?.classList.remove("active");
  }
  document.getElementById("boardWrapper")?.scrollIntoView({
    behavior: "smooth", block: "start"
  });
  return true;
};
