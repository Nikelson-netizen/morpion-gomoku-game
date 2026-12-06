// GOMOKU AI LAB
// Phase 11 - Progressive Intelligence Engine

const AI_LEVELS = Object.freeze({
    1: Object.freeze({
        name: "Intelligent Beginner",
        depth: 1,
        width: 6,
        timeMs: 120,
        variation: 0.15,
        useSearch: false,
        useVCF: false,
        useVCT: false,
        threatDepth: 0,
        extensionDepth: 0
    }),

    2: Object.freeze({
        name: "Intermediate",
        depth: 3,
        width: 8,
        timeMs: 400,
        variation: 0.08,
        useSearch: true,
        useVCF: false,
        useVCT: false,
        threatDepth: 0,
        extensionDepth: 0
    }),

    3: Object.freeze({
        name: "Advanced",
        depth: 4,
        width: 10,
        timeMs: 850,
        variation: 0.05,
        useSearch: true,
        useVCF: false,
        useVCT: false,
        threatDepth: 0,
        extensionDepth: 0
    }),

    4: Object.freeze({
        name: "Expert",
        depth: 6,
        width: 12,
        timeMs: 1800,
        variation: 0.03,
        useSearch: true,
        useVCF: true,
        useVCT: false,
        threatDepth: 9,
        extensionDepth: 0
    }),

    5: Object.freeze({
        name: "Ultra Intelligent",
        depth: 8,
        width: 16,
        timeMs: 3000,
        variation: 0.01,
        useSearch: true,
        useVCF: true,
        useVCT: true,
        threatDepth: 13,
        extensionDepth: 0
    })
});


// ============================================================
// CONFIGURATION DES NIVEAUX
// ============================================================

function isValidAILevel(level) {
    return (
        Number.isInteger(level) &&
        level >= 1 &&
        level <= 5
    );
}


function getAILevelConfig(level) {
    return isValidAILevel(level)
        ? AI_LEVELS[level]
        : null;
}


function getAvailableAILevels() {
    return Object.keys(
        AI_LEVELS
    ).map(Number);
}


console.log(
    "Progressive intelligence configuration initialized"
);


// ============================================================
// VALIDATION DES COUPS
// ============================================================

function levelMoveIsValid(
    board,
    move
) {
    if (!move) {
        return false;
    }

    return (
        Number.isInteger(move.row) &&
        Number.isInteger(move.col) &&
        isInside(
            move.row,
            move.col
        ) &&
        board[
            getIndex(
                move.row,
                move.col
            )
        ] === EMPTY
    );
}


// Construire le résultat final
function createLevelResult(
    move,
    level,
    reason
) {
    if (!move) {
        return null;
    }

    return {
        ...move,

        index:
            getIndex(
                move.row,
                move.col
            ),

        level,

        reason
    };
}


// ============================================================
// VICTOIRES IMMÉDIATES
// ============================================================

function levelWinningMoves(
    board,
    player
) {
    const moves = [];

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
                board[index] !== EMPTY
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
                    moves.push({
                        row,
                        col,
                        index
                    });
                }

            } finally {
                board[index] =
                    EMPTY;
            }
        }
    }

    return moves;
}


// ============================================================
// DOUBLE MENACE GAGNANTE
// ============================================================

// Niveau 2+ : chercher un coup
// créant deux victoires distinctes.

function levelFindDoubleWin(
    board,
    player,
    deadline
) {
    let stones = 0;

    for (
        const value
        of board
    ) {
        if (
            value === player
        ) {
            stones++;
        }
    }

    if (
        stones < 3
    ) {
        return null;
    }

    const candidates =
        evaluationCandidates(
            board
        );

    for (
        const move
        of candidates
    ) {
        if (
            performance.now() >=
            deadline
        ) {
            break;
        }

        if (
            !levelMoveIsValid(
                board,
                move
            )
        ) {
            continue;
        }

        const index =
            getIndex(
                move.row,
                move.col
            );

        board[index] =
            player;

        try {
            const ends =
                new Set();

            for (
                const [dr, dc]
                of DIRECTIONS
            ) {
                for (
                    let offset = -4;
                    offset <= 4;
                    offset++
                ) {
                    if (
                        offset === 0
                    ) {
                        continue;
                    }

                    const row =
                        move.row +
                        offset * dr;

                    const col =
                        move.col +
                        offset * dc;

                    if (
                        !isInside(
                            row,
                            col
                        )
                    ) {
                        continue;
                    }

                    const next =
                        getIndex(
                            row,
                            col
                        );

                    if (
                        board[next] !== EMPTY ||
                        ends.has(next)
                    ) {
                        continue;
                    }

                    board[next] =
                        player;

                    try {
                        if (
                            checkWin(
                                board,
                                row,
                                col
                            )
                        ) {
                            ends.add(
                                next
                            );
                        }

                    } finally {
                        board[next] =
                            EMPTY;
                    }

                    if (
                        ends.size >= 2
                    ) {
                        return {
                            ...move,
                            index
                        };
                    }
                }
            }

        } finally {
            board[index] =
                EMPTY;
        }
    }

    return null;
}


// ============================================================
// DÉFENSE TACTIQUE
// ============================================================

function levelRemainingDanger(
    board,
    move,
    player
) {
    const opponent =
        evaluationOpponent(
            player
        );

    const index =
        getIndex(
            move.row,
            move.col
        );

    const previous =
        board[index];

    board[index] =
        player;

    try {
        const wins =
            levelWinningMoves(
                board,
                opponent
            );

        if (
            wins.length > 0
        ) {
            return (
                100000000 +
                wins.length
            );
        }

        const threats =
            rankStrategicMoves(
                board,
                opponent,
                20
            );

        let danger = 0;

        for (
            const threat
            of threats
        ) {
            danger =
                Math.max(
                    danger,
                    threat.attackScore ||
                    0
                );
        }

        return danger;

    } finally {
        board[index] =
            previous;
    }
}


function levelFindDefense(
    board,
    player
) {
    const opponent =
        evaluationOpponent(
            player
        );

    const enemyMoves =
        rankStrategicMoves(
            board,
            opponent,
            BOARD_SIZE *
            BOARD_SIZE
        );

    const dangerous =
        enemyMoves.filter(
            move =>
                move.attackScore >=
                EVALUATION_WEIGHTS.FOUR
        );

    if (
        dangerous.length === 0
    ) {
        return null;
    }

    const candidates =
        rankStrategicMoves(
            board,
            player,
            BOARD_SIZE *
            BOARD_SIZE
        );

    let best = null;

    let minimumDanger =
        Infinity;

    for (
        const move
        of candidates
    ) {
        const danger =
            levelRemainingDanger(
                board,
                move,
                player
            );

        if (
            danger <
                minimumDanger ||

            (
                danger ===
                    minimumDanger &&

                (
                    !best ||
                    move.score >
                        best.score
                )
            )
        ) {
            minimumDanger =
                danger;

            best =
                move;
        }
    }

    return best;
}


// ============================================================
// CHOIX DU STYLE DE LA PARTIE
// ============================================================

function levelResolvePlayingStyle(
    board,
    player,
    level,
    options,
    random
) {
    const requestedStyle =
        typeof options.style ===
            "string"
            ? options.style
            : "AUTO";


    // Utiliser le nouveau système
    // de styles persistants si disponible.
    if (
        typeof selectLevelPlayingStyle ===
        "function"
    ) {
        return selectLevelPlayingStyle(
            board,
            player,
            level,
            requestedStyle,
            random
        );
    }


    // Compatibilité de secours.
    if (
        requestedStyle !== "AUTO" &&
        typeof isValidPlayingStyle ===
            "function" &&
        isValidPlayingStyle(
            requestedStyle
        )
    ) {
        return requestedStyle;
    }

    return "BALANCED";
}


// ============================================================
// MOTEUR PRINCIPAL DES CINQ NIVEAUX
// ============================================================

function findBestLevelMove(
    board,
    player,
    level = 1,
    options = {}
) {
    const config =
        getAILevelConfig(
            level
        );

    if (
        !config ||
        (
            player !== BLACK &&
            player !== WHITE
        )
    ) {
        return null;
    }

    if (
        !board ||
        board.length !==
            BOARD_SIZE *
            BOARD_SIZE
    ) {
        return null;
    }

    if (
        board.every(
            value =>
                value !== EMPTY
        )
    ) {
        return null;
    }


    const opponent =
        evaluationOpponent(
            player
        );


    const random =
        typeof options.random ===
            "function"
            ? options.random
            : Math.random;


    // --------------------------------------------------------
    // STYLE DE CETTE PARTIE
    // --------------------------------------------------------

    const activeStyle =
        levelResolvePlayingStyle(
            board,
            player,
            level,
            options,
            random
        );


    const started =
        performance.now();


    const budget =
        Number.isFinite(
            options.timeMs
        )
            ? Math.max(
                1,
                options.timeMs
            )
            : config.timeMs;


    const remainingTime =
        () =>
            Math.max(
                0,
                budget -
                (
                    performance.now() -
                    started
                )
            );


    // ========================================================
    // PRIORITÉ 1
    // Gagner immédiatement
    // ========================================================

    const ownWins =
        levelWinningMoves(
            board,
            player
        );

    if (
        ownWins.length
    ) {
        return createLevelResult(
            ownWins[0],
            level,
            "IMMEDIATE_WIN"
        );
    }


    // ========================================================
    // PRIORITÉ 2
    // Bloquer une victoire adverse
    // ========================================================

    const enemyWins =
        levelWinningMoves(
            board,
            opponent
        );

    if (
        enemyWins.length
    ) {
        return createLevelResult(
            enemyWins[0],
            level,
            "IMMEDIATE_DEFENSE"
        );
    }


    // ========================================================
    // PRIORITÉ 3
    // Double menace gagnante
    // ========================================================

    if (
        config.useSearch &&
        remainingTime() > 20
    ) {
        const deadline =
            performance.now() +
            Math.min(
                25,
                remainingTime() *
                0.15
            );

        const fork =
            levelFindDoubleWin(
                board,
                player,
                deadline
            );

        if (
            levelMoveIsValid(
                board,
                fork
            )
        ) {
            return createLevelResult(
                fork,
                level,
                "DOUBLE_WIN_THREAT"
            );
        }
    }


    // ========================================================
    // PRIORITÉ 4
    // VCF — niveaux 4 et 5
    // ========================================================

    if (
        config.useVCF &&
        remainingTime() > 20
    ) {
        const result =
            findVCF(
                board,
                player,
                {
                    maxDepth:
                        config
                            .threatDepth,

                    timeLimit:
                        Math.max(
                            1,
                            remainingTime() *
                            0.20
                        ),

                    maxNodes:
                        level === 5
                            ? 30000
                            : 10000
                }
            );

        if (
            result &&
            result.found &&
            levelMoveIsValid(
                board,
                result.move
            )
        ) {
            return createLevelResult(
                result.move,
                level,
                "VCF_FORCED_WIN"
            );
        }
    }


    // ========================================================
    // PRIORITÉ 5
    // VCT — niveau 5
    // ========================================================

    if (
        config.useVCT &&
        remainingTime() > 20
    ) {
        const result =
            findVCT(
                board,
                player,
                {
                    maxDepth:
                        config
                            .threatDepth,

                    timeLimit:
                        Math.max(
                            1,
                            remainingTime() *
                            0.30
                        ),

                    maxNodes:
                        50000
                }
            );

        if (
            result &&
            result.found &&
            levelMoveIsValid(
                board,
                result.move
            )
        ) {
            return createLevelResult(
                result.move,
                level,
                "VCT_FORCED_WIN"
            );
        }
    }


    // ========================================================
    // PRIORITÉ 6
    // RECHERCHE STRATÉGIQUE + STYLE
    // ========================================================

    let searchResult =
        null;

    if (
        config.useSearch &&
        remainingTime() > 30
    ) {
        const result =
            findBestSearchMove(
                board,
                player,
                {
                    depth:
                        config.depth,

                    width:
                        config.width,

                    extensionDepth:
                        config
                            .extensionDepth,

                    // IMPORTANT :
                    // le style est maintenant
                    // transmis à search.js.
                    style:
                        activeStyle,

                    timeMs:
                        Math.floor(
                            remainingTime() *
                            0.80
                        )
                }
            );


        if (
            levelMoveIsValid(
                board,
                result
            )
        ) {
            searchResult =
                result;


            const depth =
                Number.isInteger(
                    result.depth
                )
                    ? result.depth
                    : 0;


            const score =
                result.searchScore;


            const winScore =
                SEARCH_CONFIG
                    .WIN_SCORE;


            const winningLine =
                Number.isFinite(
                    score
                ) &&
                score >=
                    winScore -
                    100;


            const losingLine =
                Number.isFinite(
                    score
                ) &&
                score <=
                    -winScore +
                    100;


            // Une vraie recherche terminée
            // reste prioritaire.
            //
            // Le style ne remplace jamais
            // une ligne gagnante ou
            // clairement supérieure.
            if (
                winningLine ||

                (
                    depth >= 2 &&
                    Number.isFinite(
                        score
                    ) &&
                    !losingLine
                )
            ) {
                return createLevelResult(
                    result,
                    level,
                    "HYBRID_SEARCH"
                );
            }
        }
    }


    // ========================================================
    // PRIORITÉ 7
    // DÉFENSE TACTIQUE DE SECOURS
    // ========================================================

    const defense =
        levelFindDefense(
            board,
            player
        );

    if (
        levelMoveIsValid(
            board,
            defense
        )
    ) {
        return createLevelResult(
            defense,
            level,
            "TACTICAL_DEFENSE"
        );
    }


    // ========================================================
    // PRIORITÉ 8
    // STYLE DE JEU
    // ========================================================

    const styled =
        selectVariedStyledMove(
            board,
            player,

            // Utiliser le style
            // réellement choisi pour
            // cette partie.
            activeStyle,

            config.variation,

            random
        );


    if (
        levelMoveIsValid(
            board,
            styled
        )
    ) {
        return createLevelResult(
            styled,
            level,
            "STYLED_MOVE"
        );
    }


    // ========================================================
    // PRIORITÉ 9
    // SECOURS STRATÉGIQUE
    // ========================================================

    const fallback =
        bestStrategicMove(
            board,
            player
        );


    if (
        levelMoveIsValid(
            board,
            fallback
        )
    ) {
        return createLevelResult(
            fallback,
            level,
            "STRATEGIC_FALLBACK"
        );
    }


    if (
        levelMoveIsValid(
            board,
            searchResult
        )
    ) {
        return createLevelResult(
            searchResult,
            level,
            "STRATEGIC_FALLBACK"
        );
    }


    return null;
}


console.log(
    "Progressive intelligence decision engine initialized"
);