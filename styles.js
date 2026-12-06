// GOMOKU AI LAB
// Phase 8 - Strategic Playing Styles
// Phase 12 - Persistent Multi-Style Games

const PLAYING_STYLES = Object.freeze({
    OFFENSIVE: Object.freeze({
        attack: 1.65,
        defense: 1.00,
        connections: 1.20,
        potential: 1.40,
        center: 0.80,
        traps: 1.30
    }),

    DEFENSIVE: Object.freeze({
        attack: 0.95,
        defense: 1.85,
        connections: 1.00,
        potential: 0.90,
        center: 1.00,
        traps: 1.10
    }),

    BALANCED: Object.freeze({
        attack: 1.25,
        defense: 1.25,
        connections: 1.20,
        potential: 1.20,
        center: 1.00,
        traps: 1.20
    }),

    TACTICAL: Object.freeze({
        attack: 1.35,
        defense: 1.30,
        connections: 1.00,
        potential: 1.20,
        center: 0.70,
        traps: 2.00
    }),

    POSITIONAL: Object.freeze({
        attack: 1.10,
        defense: 1.25,
        connections: 2.00,
        potential: 1.80,
        center: 1.60,
        traps: 1.20
    }),

    COUNTER_ATTACK: Object.freeze({
        attack: 1.50,
        defense: 1.55,
        connections: 1.20,
        potential: 1.30,
        center: 0.80,
        traps: 1.50
    }),

    ADAPTIVE: Object.freeze({
        attack: 1.25,
        defense: 1.25,
        connections: 1.30,
        potential: 1.30,
        center: 1.00,
        traps: 1.40
    })
});


// ============================================================
// STYLES AUTORISES PAR NIVEAU
// ============================================================

const LEVEL_STYLE_POOLS = Object.freeze({

    // Niveau 1 :
    // simple mais pas totalement répétitif
    1: Object.freeze([
        "BALANCED",
        "DEFENSIVE",
        "POSITIONAL"
    ]),

    // Niveau 2 :
    // commence à utiliser plusieurs approches
    2: Object.freeze([
        "BALANCED",
        "OFFENSIVE",
        "DEFENSIVE",
        "POSITIONAL"
    ]),

    // Niveau 3 :
    // ajoute tactiques et contre-attaques
    3: Object.freeze([
        "BALANCED",
        "OFFENSIVE",
        "DEFENSIVE",
        "TACTICAL",
        "POSITIONAL",
        "COUNTER_ATTACK"
    ]),

    // Niveau 4 :
    // presque tous les styles
    4: Object.freeze([
        "OFFENSIVE",
        "DEFENSIVE",
        "BALANCED",
        "TACTICAL",
        "POSITIONAL",
        "COUNTER_ATTACK",
        "ADAPTIVE"
    ]),

    // Niveau 5 :
    // maîtrise complète
    5: Object.freeze([
        "OFFENSIVE",
        "DEFENSIVE",
        "BALANCED",
        "TACTICAL",
        "POSITIONAL",
        "COUNTER_ATTACK",
        "ADAPTIVE"
    ])
});


// ============================================================
// MEMOIRE DU STYLE PENDANT UNE PARTIE
// ============================================================

const LEVEL_STYLE_STATE = new Map();


// Compter les pierres du plateau
function styleOccupiedCount(board) {
    let occupied = 0;

    for (const value of board) {
        if (value !== EMPTY) {
            occupied++;
        }
    }

    return occupied;
}


// Cle differente pour chaque niveau et joueur
function styleStateKey(level, player) {
    return `${level}:${player}`;
}


// Recuperer les styles autorises
function getLevelStylePool(level) {
    return LEVEL_STYLE_POOLS[level] ||
        LEVEL_STYLE_POOLS[1];
}


// Choisir un style tout en evitant de reprendre
// exactement le style de la partie precedente.
function chooseLevelStyle(
    level,
    previousStyle = null,
    random = Math.random
) {
    const pool = getLevelStylePool(level);

    if (pool.length === 0) {
        return "BALANCED";
    }

    let candidates = pool;

    if (
        previousStyle &&
        pool.length > 1
    ) {
        const filtered = pool.filter(
            style => style !== previousStyle
        );

        if (filtered.length > 0) {
            candidates = filtered;
        }
    }

    let value = random();

    if (!Number.isFinite(value)) {
        value = 0;
    }

    value = Math.max(
        0,
        Math.min(
            0.999999999,
            value
        )
    );

    const index = Math.floor(
        value * candidates.length
    );

    return candidates[index] ||
        candidates[0] ||
        "BALANCED";
}


// ============================================================
// SELECTION DU STYLE POUR UNE PARTIE
// ============================================================

function selectLevelPlayingStyle(
    board,
    player,
    level,
    requestedStyle = "AUTO",
    random = Math.random
) {
    // Si un style précis est demandé manuellement,
    // on respecte ce choix.
    if (
        requestedStyle !== "AUTO" &&
        isValidPlayingStyle(requestedStyle)
    ) {
        return requestedStyle;
    }

    const key =
        styleStateKey(
            level,
            player
        );

    const occupied =
        styleOccupiedCount(
            board
        );

    const state =
        LEVEL_STYLE_STATE.get(
            key
        );


    // Première utilisation :
    // choisir le style de la partie.
    if (!state) {
        const style =
            chooseLevelStyle(
                level,
                null,
                random
            );

        LEVEL_STYLE_STATE.set(
            key,
            {
                style,
                previousStyle: null,
                lastOccupied: occupied
            }
        );

        return style;
    }


    // Si le nombre de pierres diminue,
    // cela signifie normalement qu'une
    // nouvelle partie vient de commencer.
    const newGame =
        occupied <
        state.lastOccupied;


    if (newGame) {
        const oldStyle =
            state.style;

        const newStyle =
            chooseLevelStyle(
                level,
                oldStyle,
                random
            );

        state.previousStyle =
            oldStyle;

        state.style =
            newStyle;
    }


    state.lastOccupied =
        occupied;


    return state.style;
}


// Forcer l'oubli des styles.
// Utile pour tests ou nouvelle session.
function resetLevelPlayingStyles() {
    LEVEL_STYLE_STATE.clear();
}


// Lire le style actif.
// Utile dans la console pour vérifier.
function getCurrentLevelPlayingStyle(
    level,
    player
) {
    const state =
        LEVEL_STYLE_STATE.get(
            styleStateKey(
                level,
                player
            )
        );

    return state
        ? state.style
        : null;
}


// ============================================================
// FONCTIONS DE BASE
// ============================================================

// Obtenir les styles disponibles
function getAvailableStyles() {
    return Object.keys(
        PLAYING_STYLES
    );
}


// Verifier un style
function isValidPlayingStyle(style) {
    return Object.prototype.hasOwnProperty.call(
        PLAYING_STYLES,
        style
    );
}


// Selectionner un style aleatoire
function randomPlayingStyle(
    random = Math.random
) {
    const styles =
        getAvailableStyles();

    return styles[
        Math.floor(
            random() *
            styles.length
        )
    ];
}


// ============================================================
// ANALYSE DE LA PARTIE
// ============================================================

// Analyser la progression de la partie
function analyzeGameStage(board) {
    let occupied = 0;

    for (const value of board) {
        if (value !== EMPTY) {
            occupied++;
        }
    }

    if (occupied <= 8) {
        return "OPENING";
    }

    if (occupied <= 30) {
        return "MIDDLE_GAME";
    }

    return "LATE_GAME";
}


// Identifier une menace importante
function styleIsStrongThreat(type) {
    return (
        type === THREAT_TYPES.WIN ||
        type === THREAT_TYPES.DOUBLE_FOUR ||
        type === THREAT_TYPES.FOUR_THREE ||
        type === THREAT_TYPES.DOUBLE_THREE ||
        type === THREAT_TYPES.FOUR
    );
}


// Identifier une double menace
function styleIsDoubleThreat(type) {
    return (
        type === THREAT_TYPES.DOUBLE_FOUR ||
        type === THREAT_TYPES.FOUR_THREE ||
        type === THREAT_TYPES.DOUBLE_THREE
    );
}


// ============================================================
// STYLE ADAPTATIF
// ============================================================

// Adapter le style selon la situation
function resolveAdaptiveStyle(
    board,
    player
) {
    const situation =
        analyzeThreatSituation(
            board,
            player
        );

    if (!situation) {
        return "BALANCED";
    }

    const attack =
        situation.bestAttack;

    const defense =
        situation.strongestEnemyThreat;


    if (
        attack &&
        attack.winning
    ) {
        return "OFFENSIVE";
    }


    if (
        defense &&
        styleIsStrongThreat(
            defense.type
        )
    ) {
        return "DEFENSIVE";
    }


    if (
        attack &&
        styleIsDoubleThreat(
            attack.type
        )
    ) {
        return "TACTICAL";
    }


    if (
        attack &&
        defense &&
        attack.type ===
            THREAT_TYPES.OPEN_THREE &&
        defense.type ===
            THREAT_TYPES.OPEN_THREE
    ) {
        return "COUNTER_ATTACK";
    }


    const stage =
        analyzeGameStage(
            board
        );


    if (
        stage === "OPENING"
    ) {
        return "POSITIONAL";
    }


    if (
        attack &&
        attack.type ===
            THREAT_TYPES.OPEN_THREE
    ) {
        return "OFFENSIVE";
    }


    return "BALANCED";
}


// ============================================================
// SCORE SELON LE STYLE
// ============================================================

function scoreMoveByStyle(
    move,
    style
) {
    if (!move) {
        return -Infinity;
    }

    const profile =
        isValidPlayingStyle(
            style
        )
            ? PLAYING_STYLES[
                style
            ]
            : PLAYING_STYLES
                .BALANCED;


    let score =
        move.attackScore *
            profile.attack +

        move.defenseScore *
            profile.defense +

        move.connections *
            profile.connections +

        move.potential *
            profile.potential +

        move.defensivePotential *
            profile.defense +

        move.center *
            profile.center *
            3;


    if (
        styleIsDoubleThreat(
            move.attackType
        )
    ) {
        score +=
            move.attackScore *
            (
                profile.traps -
                1
            );
    }


    if (
        style ===
        "COUNTER_ATTACK"
    ) {
        if (
            move.attackScore > 0 &&
            move.defenseScore > 0
        ) {
            score +=
                Math.min(
                    move.attackScore,
                    move.defenseScore
                ) *
                0.75;
        }
    }

    return score;
}


// ============================================================
// VICTOIRES IMMEDIATES POUR LES STYLES
// ============================================================

function styleImmediateWins(
    board,
    player
) {
    const wins = [];

    for (
        let row = 0;
        row < BOARD_SIZE;
        row++
    ) {
        for (
            let col = 0;
            col < BOARD_SIZE;
            col++
        ) {
            const index =
                getIndex(
                    row,
                    col
                );

            if (
                board[index] !==
                EMPTY
            ) {
                continue;
            }

            board[index] =
                player;

            try {
                if (
                    checkWin(
                        board,
                        row,
                        col
                    )
                ) {
                    wins.push(
                        index
                    );
                }

            } finally {
                board[index] =
                    EMPTY;
            }
        }
    }

    return wins;
}


// ============================================================
// DANGER APRES UN COUP
// ============================================================

function styleRemainingDanger(
    board,
    move,
    player
) {
    const opponent =
        evaluationOpponent(
            player
        );

    board[move.index] =
        player;

    try {
        if (
            checkWin(
                board,
                move.row,
                move.col
            )
        ) {
            return 0;
        }

        return styleImmediateWins(
            board,
            opponent
        ).length;

    } finally {
        board[move.index] =
            EMPTY;
    }
}


// ============================================================
// CLASSER LES COUPS SELON LE STYLE
// ============================================================

function rankStyledMoves(
    board,
    player,
    style = "BALANCED",
    limit = 20
) {
    if (
        player !== BLACK &&
        player !== WHITE
    ) {
        return [];
    }


    if (
        !isValidPlayingStyle(
            style
        )
    ) {
        style =
            "BALANCED";
    }


    const activeStyle =
        style === "ADAPTIVE"
            ? resolveAdaptiveStyle(
                board,
                player
            )
            : style;


    const candidates =
        evaluationCandidates(
            board
        );


    const moves = [];


    for (
        const candidate
        of candidates
    ) {
        const move =
            evaluateStrategicMove(
                board,
                candidate.row,
                candidate.col,
                player
            );

        if (!move) {
            continue;
        }


        moves.push({
            ...move,

            style:
                activeStyle,

            styleScore:
                scoreMoveByStyle(
                    move,
                    activeStyle
                ),

            remainingDanger:
                styleRemainingDanger(
                    board,
                    move,
                    player
                )
        });
    }


    // Une victoire immédiate
    // reste prioritaire.
    const winningMoves =
        moves.filter(
            move =>
                move.priority ===
                2
        );


    if (
        winningMoves.length > 0
    ) {
        winningMoves.sort(
            (a, b) =>
                b.styleScore -
                a.styleScore
        );

        return winningMoves.slice(
            0,
            Math.max(
                0,
                limit
            )
        );
    }


    // Éliminer les coups permettant
    // une victoire immédiate adverse.
    if (
        moves.length > 0
    ) {
        const minimumDanger =
            Math.min(
                ...moves.map(
                    move =>
                        move
                            .remainingDanger
                )
            );


        const safeMoves =
            moves.filter(
                move =>
                    move
                        .remainingDanger ===
                    minimumDanger
            );


        safeMoves.sort(
            (a, b) =>
                b.priority -
                    a.priority ||

                b.styleScore -
                    a.styleScore ||

                a.index -
                    b.index
        );


        return safeMoves.slice(
            0,
            Math.max(
                0,
                limit
            )
        );
    }


    return [];
}


// ============================================================
// MEILLEUR COUP SELON LE STYLE
// ============================================================

function bestStyledMove(
    board,
    player,
    style = "BALANCED"
) {
    const moves =
        rankStyledMoves(
            board,
            player,
            style,
            1
        );

    return moves[0] ||
        null;
}


// ============================================================
// VARIATION DE COUPS
// ============================================================

function selectVariedStyledMove(
    board,
    player,
    style = "BALANCED",
    variation = 0.08,
    random = Math.random
) {
    const moves =
        rankStyledMoves(
            board,
            player,
            style,
            5
        );


    if (
        moves.length === 0
    ) {
        return null;
    }


    const best =
        moves[0];


    // Ne jamais randomiser
    // une urgence tactique.
    if (
        best.priority > 0 ||

        best.remainingDanger > 0 ||

        styleIsStrongThreat(
            best.attackType
        ) ||

        styleIsStrongThreat(
            best.defenseType
        )
    ) {
        return best;
    }


    const tolerance =
        Math.max(
            0,
            Math.min(
                0.15,
                variation
            )
        );


    const minimumScore =
        best.styleScore -
        Math.abs(
            best.styleScore
        ) *
        tolerance;


    const comparable =
        moves.filter(
            move =>
                move.priority ===
                    best.priority &&

                move.remainingDanger ===
                    best.remainingDanger &&

                move.attackType ===
                    best.attackType &&

                move.defenseType ===
                    best.defenseType &&

                move.styleScore >=
                    minimumScore
        );


    let value =
        random();

    if (
        !Number.isFinite(
            value
        )
    ) {
        value = 0;
    }

    value =
        Math.max(
            0,
            Math.min(
                0.999999999,
                value
            )
        );


    return comparable[
        Math.floor(
            value *
            comparable.length
        )
    ] || best;
}


console.log(
    "Strategic playing styles engine initialized"
);