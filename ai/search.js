// GOMOKU AI LAB
// Phase 6 - Search and Anticipation Engine

const SEARCH_CONFIG = Object.freeze({
    WIN_SCORE: 1000000000,
    MAX_DEPTH: 8,
    DEFAULT_DEPTH: 3,
    DEFAULT_WIDTH: 10,
    DEFAULT_TIME: 1000
});

const SEARCH_TIMEOUT = Symbol("SEARCH_TIMEOUT");

// Vérifier le temps de réflexion
function searchCheckTime(context) {
    if (performance.now() >= context.deadline) {
        throw SEARCH_TIMEOUT;
    }
}

// Identifier le joueur adverse
function searchOpponent(player) {
    return player === BLACK ? WHITE : BLACK;
}

// Construire une petite liste de cases tactiques.
// Une victoire immédiate en Gomoku doit forcément se trouver
// à proximité d'au moins une pierre déjà posée.
function searchTacticalEmptyIndices(
    board,
    context = null
) {
    const indices = new Set();

    let stones = 0;

    for (let index = 0; index < board.length; index++) {
        if (context) searchCheckTime(context);

        if (board[index] === EMPTY) continue;

        stones++;

        const row = Math.floor(index / BOARD_SIZE);
        const col = index % BOARD_SIZE;

        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                if (dr === 0 && dc === 0) continue;

                const r = row + dr;
                const c = col + dc;

                if (!isInside(r, c)) continue;

                const candidateIndex = getIndex(r, c);

                if (board[candidateIndex] === EMPTY) {
                    indices.add(candidateIndex);
                }
            }
        }
    }

    if (stones === 0) {
        return [];
    }

    return Array.from(indices);
}

// Détecter les victoires immédiates.
function searchWinningMoves(
    board,
    player,
    context = null,
    candidateIndices = null
) {
    const moves = [];

    const indices =
        candidateIndices ||
        searchTacticalEmptyIndices(board, context);

    for (const index of indices) {
        if (context) searchCheckTime(context);

        if (board[index] !== EMPTY) continue;

        const row = Math.floor(index / BOARD_SIZE);
        const col = index % BOARD_SIZE;

        board[index] = player;

        try {
            if (checkWin(board, row, col)) {
                moves.push({
                    row,
                    col,
                    index,
                    priority: 2,
                    score: SEARCH_CONFIG.WIN_SCORE
                });
            }
        } finally {
            board[index] = EMPTY;
        }
    }

    return moves;
}

// Évaluation globale du plateau
function searchEvaluateBoard(
    board,
    player,
    context = null
) {
    const opponent = searchOpponent(player);

    const advanced = Boolean(
        context &&
        context.advancedEvaluation
    );

    const weights = advanced
        ? [
            0,
            5,
            60,
            900,
            24000,
            1000000
        ]
        : [
            0,
            4,
            40,
            600,
            15000,
            1000000
        ];

    let score = 0;

    let ownStrongWindows = 0;
    let enemyStrongWindows = 0;

    for (let row = 0; row < BOARD_SIZE; row++) {
        for (let col = 0; col < BOARD_SIZE; col++) {

            for (const [dr, dc] of DIRECTIONS) {

                const endRow = row + dr * 4;
                const endCol = col + dc * 4;

                if (!isInside(endRow, endCol)) {
                    continue;
                }

                let own = 0;
                let enemy = 0;

                const cells = [];

                for (let k = 0; k < 5; k++) {
                    const r = row + dr * k;
                    const c = col + dc * k;

                    const value =
                        board[getIndex(r, c)];

                    cells.push(value);

                    if (value === player) {
                        own++;
                    } else if (
                        value === opponent
                    ) {
                        enemy++;
                    }
                }

                if (
                    own > 0 &&
                    enemy > 0
                ) {
                    continue;
                }

                const leftEmpty =
                    cells[0] === EMPTY;

                const rightEmpty =
                    cells[4] === EMPTY;

                const openEdges =
                    Number(leftEmpty) +
                    Number(rightEmpty);

                // ATTAQUE
                if (own > 0) {
                    let value =
                        weights[own];

                    if (advanced) {
                        if (
                            own === 3 &&
                            openEdges === 2
                        ) {
                            value += 3500;
                            ownStrongWindows++;

                        } else if (
                            own === 3 &&
                            openEdges === 1
                        ) {
                            value += 1200;

                        } else if (
                            own === 2 &&
                            openEdges === 2
                        ) {
                            value += 300;

                        } else if (
                            own === 2 &&
                            openEdges === 1
                        ) {
                            value += 100;
                        }

                        if (own === 4) {
                            value +=
                                openEdges * 6000;

                            ownStrongWindows++;
                        }
                    }

                    score += value;
                }

                // DÉFENSE
                if (enemy > 0) {
                    let value =
                        weights[enemy];

                    if (advanced) {

                        if (
                            enemy === 3 &&
                            openEdges === 2
                        ) {
                            value += 3500;
                            enemyStrongWindows++;

                        } else if (
                            enemy === 3 &&
                            openEdges === 1
                        ) {
                            value += 1200;

                        } else if (
                            enemy === 2 &&
                            openEdges === 2
                        ) {
                            value += 300;

                        } else if (
                            enemy === 2 &&
                            openEdges === 1
                        ) {
                            value += 100;
                        }

                        if (enemy === 4) {
                            value +=
                                openEdges * 6000;

                            enemyStrongWindows++;
                        }
                    }

                    score -= value;
                }
            }
        }
    }

    if (advanced) {

        const ownMultipleThreats =
            Math.min(
                3,
                Math.max(
                    0,
                    ownStrongWindows - 1
                )
            );

        const enemyMultipleThreats =
            Math.min(
                3,
                Math.max(
                    0,
                    enemyStrongWindows - 1
                )
            );

        score +=
            ownMultipleThreats * 3500;

        score -=
            enemyMultipleThreats * 3500;
    }

    for (
        let index = 0;
        index < board.length;
        index++
    ) {

        if (
            board[index] === EMPTY
        ) {
            continue;
        }

        const row =
            Math.floor(
                index / BOARD_SIZE
            );

        const col =
            index % BOARD_SIZE;

        const value =
            evaluationCenter(
                row,
                col
            );

        if (
            board[index] === player
        ) {
            score += value;

        } else if (
            board[index] === opponent
        ) {
            score -= value;
        }
    }

    return Math.max(
        -SEARCH_CONFIG.WIN_SCORE / 2,
        Math.min(
            SEARCH_CONFIG.WIN_SCORE / 2,
            score
        )
    );
}

// Largeur sélective pour recherches profondes
function searchEffectiveWidth(
    context,
    ply
) {
    if (
        !context.selectiveSearch
    ) {
        return context.width;
    }

    let limit;

    if (
        context.currentRootDepth >= 7
    ) {
        limit = 8;

    } else if (
        context.currentRootDepth >= 5
    ) {
        limit = 10;

    } else {
        limit = 12;
    }

    if (ply >= 3) {
        limit -= 2;
    }

    if (ply >= 5) {
        limit -= 2;
    }

    return Math.max(
        6,
        Math.min(
            context.width,
            limit
        )
    );
}

// Générer les coups à explorer
function searchGenerateMoves(
    board,
    player,
    width,
    context,
    tactical = null
) {
    searchCheckTime(context);

    const tacticalIndices =
        tactical &&
        tactical.indices
            ? tactical.indices
            : searchTacticalEmptyIndices(
                board,
                context
            );

    const wins =
        tactical &&
        tactical.wins
            ? tactical.wins
            : searchWinningMoves(
                board,
                player,
                context,
                tacticalIndices
            );

    if (
        wins.length > 0
    ) {
        return wins;
    }

    const enemyWins =
        tactical &&
        tactical.enemyWins
            ? tactical.enemyWins
            : searchWinningMoves(
                board,
                searchOpponent(player),
                context,
                tacticalIndices
            );

    if (
        enemyWins.length > 0
    ) {
        return enemyWins.map(
            move => ({
                ...move,
                priority: 1
            })
        );
    }

    const candidates =
        evaluationCandidates(board);

    const moves = [];

    for (
        const candidate
        of candidates
    ) {
        searchCheckTime(context);

        const result =
            evaluateStrategicMove(
                board,
                candidate.row,
                candidate.col,
                player
            );

        if (result) {
            moves.push(result);
        }
    }

    moves.sort(
        (a, b) =>
            b.priority -
                a.priority ||

            b.score -
                a.score ||

            a.index -
                b.index
    );

    return moves.slice(
        0,
        width
    );
}

// Algorithme Negamax avec Alpha-Beta
function searchNegamax(
    board,
    player,
    depth,
    alpha,
    beta,
    ply,
    context
) {
    searchCheckTime(context);

    context.nodes++;

    const opponent =
        searchOpponent(player);

    const tacticalIndices =
        searchTacticalEmptyIndices(
            board,
            context
        );

    const wins =
        searchWinningMoves(
            board,
            player,
            context,
            tacticalIndices
        );

    if (
        wins.length > 0
    ) {
        return (
            SEARCH_CONFIG.WIN_SCORE -
            ply -
            1
        );
    }

    const enemyWins =
        searchWinningMoves(
            board,
            opponent,
            context,
            tacticalIndices
        );

    if (
        enemyWins.length >= 2
    ) {
        return (
            -SEARCH_CONFIG.WIN_SCORE +
            ply +
            2
        );
    }

    if (
        board.every(
            value =>
                value !== EMPTY
        )
    ) {
        return 0;
    }

    // Blocage obligatoire
    if (
        depth <= 0 &&
        enemyWins.length === 1 &&
        ply < context.maxPly
    ) {
        depth = 1;
    }

    let tacticalExtensionMoves =
        null;

    if (
        depth <= 0 &&
        context.extensionDepth > 0 &&
        context.currentRootDepth >= 3 &&
        ply <
            context.currentRootDepth +
            context.extensionDepth
    ) {
        tacticalExtensionMoves =
            searchGenerateMoves(
                board,
                player,
                Math.min(
                    searchEffectiveWidth(
                        context,
                        ply
                    ),
                    4
                ),
                context,
                {
                    indices:
                        tacticalIndices,

                    wins,

                    enemyWins
                }
            );

        const tacticalPosition =
            tacticalExtensionMoves.some(
                move =>
                    (
                        move.attackScore ||
                        0
                    ) >=
                        EVALUATION_WEIGHTS
                            .FOUR ||

                    (
                        move.defenseScore ||
                        0
                    ) >=
                        EVALUATION_WEIGHTS
                            .FOUR
            );

        if (
            tacticalPosition
        ) {
            depth = 1;
            context.extensions++;
        }
    }

    if (
        depth <= 0
    ) {
        return searchEvaluateBoard(
            board,
            player,
            context
        );
    }

    const effectiveWidth =
        searchEffectiveWidth(
            context,
            ply
        );

    const moves =
        enemyWins.length === 1
            ? enemyWins
            : (
                tacticalExtensionMoves ||
                searchGenerateMoves(
                    board,
                    player,
                    effectiveWidth,
                    context,
                    {
                        indices:
                            tacticalIndices,

                        wins,

                        enemyWins
                    }
                )
            );

    if (
        moves.length === 0
    ) {
        return searchEvaluateBoard(
            board,
            player,
            context
        );
    }

    let bestScore =
        -Infinity;

    for (
        const move
        of moves
    ) {
        searchCheckTime(context);

        if (
            board[move.index] !==
            EMPTY
        ) {
            continue;
        }

        board[move.index] =
            player;

        let score;

        try {
            if (
                checkWin(
                    board,
                    move.row,
                    move.col
                )
            ) {
                score =
                    SEARCH_CONFIG
                        .WIN_SCORE -
                    ply -
                    1;

            } else {
                score =
                    -searchNegamax(
                        board,
                        opponent,
                        depth - 1,
                        -beta,
                        -alpha,
                        ply + 1,
                        context
                    );
            }

        } finally {
            board[move.index] =
                EMPTY;
        }

        if (
            score > bestScore
        ) {
            bestScore =
                score;
        }

        alpha =
            Math.max(
                alpha,
                score
            );

        if (
            alpha >= beta
        ) {
            context.cutoffs++;

            break;
        }
    }

    return (
        bestScore === -Infinity
            ? searchEvaluateBoard(
                board,
                player,
                context
            )
            : bestScore
    );
}


// ============================================================
// STYLE RACINE OPTIONNEL
// ============================================================

// Tant qu'aucun style n'est envoyé,
// le moteur garde son comportement historique.

function searchResolveRootStyle(
    board,
    player,
    requestedStyle
) {
    if (
        typeof requestedStyle !==
        "string"
    ) {
        return null;
    }

    let style =
        requestedStyle;

    if (
        style === "ADAPTIVE" &&
        typeof resolveAdaptiveStyle ===
            "function"
    ) {
        style =
            resolveAdaptiveStyle(
                board,
                player
            );
    }

    if (
        typeof isValidPlayingStyle ===
            "function" &&
        isValidPlayingStyle(style)
    ) {
        return style;
    }

    return null;
}


// Calcul du score du style
function searchRootStyleScore(
    move,
    context
) {
    if (
        !move ||
        !context ||
        !context.activeStyle ||
        typeof scoreMoveByStyle !==
            "function"
    ) {
        return 0;
    }

    const value =
        scoreMoveByStyle(
            move,
            context.activeStyle
        );

    return Number.isFinite(value)
        ? value
        : 0;
}


// Comparer les coups racine
function searchCompareRootMoves(
    a,
    b,
    context,
    bestMove = null
) {
    if (bestMove) {

        const bestOrder =
            Number(
                b.index ===
                bestMove.index
            ) -
            Number(
                a.index ===
                bestMove.index
            );

        if (
            bestOrder !== 0
        ) {
            return bestOrder;
        }
    }

    const hasSearchA =
        Number.isFinite(
            a.searchScore
        );

    const hasSearchB =
        Number.isFinite(
            b.searchScore
        );

    if (
        hasSearchA !==
        hasSearchB
    ) {
        return hasSearchB
            ? 1
            : -1;
    }

    if (
        hasSearchA &&
        hasSearchB
    ) {

        const searchDifference =
            b.searchScore -
            a.searchScore;

        if (
            searchDifference !== 0
        ) {
            return searchDifference;
        }

    } else {

        const priorityDifference =
            (b.priority || 0) -
            (a.priority || 0);

        if (
            priorityDifference !== 0
        ) {
            return priorityDifference;
        }

        const baseDifference =
            (b.score || 0) -
            (a.score || 0);

        if (
            baseDifference !== 0
        ) {
            return baseDifference;
        }
    }

    // Le style intervient seulement
    // si la recherche considère
    // les coups comme équivalents.
    if (
        context &&
        context.activeStyle
    ) {

        const styleDifference =
            searchRootStyleScore(
                b,
                context
            ) -
            searchRootStyleScore(
                a,
                context
            );

        if (
            styleDifference !== 0
        ) {
            return styleDifference;
        }

        return (
            (a.index || 0) -
            (b.index || 0)
        );
    }

    return 0;
}


// ============================================================
// RECHERCHE RACINE
// ============================================================

function searchRoot(
    board,
    player,
    depth,
    rootMoves,
    context
) {
    context.currentRootDepth =
        depth;

    let bestMove =
        null;

    let bestScore =
        -Infinity;

    let alpha =
        -Infinity;

    const beta =
        Infinity;

    let rootLimit =
        rootMoves.length;

    if (
        context.selectiveSearch
    ) {

        if (
            depth >= 7
        ) {
            rootLimit =
                Math.min(
                    rootLimit,
                    10
                );

        } else if (
            depth >= 5
        ) {
            rootLimit =
                Math.min(
                    rootLimit,
                    12
                );
        }
    }

    for (
        let i = 0;
        i < rootLimit;
        i++
    ) {
        searchCheckTime(context);

        const move =
            rootMoves[i];

        if (
            board[move.index] !==
            EMPTY
        ) {
            continue;
        }

        board[move.index] =
            player;

        let score;

        try {
            if (
                checkWin(
                    board,
                    move.row,
                    move.col
                )
            ) {
                score =
                    SEARCH_CONFIG
                        .WIN_SCORE -
                    1;

            } else {
                score =
                    -searchNegamax(
                        board,
                        searchOpponent(
                            player
                        ),
                        depth - 1,
                        -beta,
                        -alpha,
                        1,
                        context
                    );
            }

        } finally {
            board[move.index] =
                EMPTY;
        }

        move.searchScore =
            score;

        const betterBySearch =
            score >
            bestScore;

        const tiedBySearch =
            score ===
            bestScore;

        const betterByStyle =
            tiedBySearch &&
            context.activeStyle &&
            (
                !bestMove ||
                searchRootStyleScore(
                    move,
                    context
                ) >
                searchRootStyleScore(
                    bestMove,
                    context
                )
            );

        if (
            betterBySearch ||
            betterByStyle
        ) {
            bestScore =
                score;

            bestMove = {
                ...move,
                searchScore: score
            };
        }

        alpha =
            Math.max(
                alpha,
                score
            );

        if (
            score >=
            SEARCH_CONFIG
                .WIN_SCORE -
            1
        ) {
            break;
        }
    }

    return {
        move:
            bestMove,

        score:
            bestScore,

        depth
    };
}


// ============================================================
// FONCTION PRINCIPALE
// ============================================================

function findBestSearchMove(
    board,
    player,
    options = {}
) {
    if (
        player !== BLACK &&
        player !== WHITE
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

    const started =
        performance.now();

    const depth =
        Math.max(
            1,
            Math.min(
                SEARCH_CONFIG
                    .MAX_DEPTH,

                Math.floor(
                    options.depth ||
                    SEARCH_CONFIG
                        .DEFAULT_DEPTH
                )
            )
        );

    const width =
        Math.max(
            1,
            Math.min(
                BOARD_SIZE *
                BOARD_SIZE,

                Math.floor(
                    options.width ||
                    SEARCH_CONFIG
                        .DEFAULT_WIDTH
                )
            )
        );

    const time =
        Math.max(
            20,
            options.timeMs ||
            SEARCH_CONFIG
                .DEFAULT_TIME
        );

    const context = {

        deadline:
            started + time,

        width,

        maxPly:
            depth + 4,

        extensionDepth:
            Math.max(
                0,
                Math.floor(
                    options
                        .extensionDepth ||
                    0
                )
            ),

        currentRootDepth:
            0,

        extensions:
            0,

        advancedEvaluation:
            depth >= 4,

        // Recherche sélective
        // surtout pour le niveau 5.
        selectiveSearch:
            depth >= 7,

        // Style facultatif.
        // Si aucun style n'est fourni,
        // le moteur fonctionne comme avant.
        activeStyle:
            searchResolveRootStyle(
                board,
                player,
                options.style
            ),

        nodes:
            0,

        cutoffs:
            0
    };


    // Construire une seule fois
    // la zone tactique racine.
    const rootTacticalIndices =
        searchTacticalEmptyIndices(
            board
        );


    // --------------------------------------------------------
    // VICTOIRE IMMÉDIATE
    // --------------------------------------------------------

    const immediateWins =
        searchWinningMoves(
            board,
            player,
            null,
            rootTacticalIndices
        );

    if (
        immediateWins.length > 0
    ) {
        return {
            ...immediateWins[0],

            depth:
                0,

            nodes:
                0,

            cutoffs:
                0,

            elapsedMs:
                performance.now() -
                started,

            reason:
                "IMMEDIATE_WIN"
        };
    }


    // --------------------------------------------------------
    // BLOCAGE IMMÉDIAT
    // --------------------------------------------------------

    const enemyWins =
        searchWinningMoves(
            board,
            searchOpponent(player),
            null,
            rootTacticalIndices
        );

    if (
        enemyWins.length > 0
    ) {
        return {
            ...enemyWins[0],

            depth:
                0,

            nodes:
                0,

            cutoffs:
                0,

            elapsedMs:
                performance.now() -
                started,

            reason:
                enemyWins.length === 1
                    ? "FORCED_DEFENSE"
                    : "MULTIPLE_ENEMY_WINS"
        };
    }


    // --------------------------------------------------------
    // CANDIDATS
    // --------------------------------------------------------

    const candidates =
        evaluationCandidates(
            board
        );

    if (
        candidates.length === 0
    ) {
        return null;
    }


    let bestMove =
        candidates[0];

    let completedDepth =
        0;

    let timedOut =
        false;


    try {

        // Générer la liste racine.
        let rootMoves =
            searchGenerateMoves(
                board,
                player,
                width,
                context,
                {
                    indices:
                        rootTacticalIndices,

                    wins:
                        [],

                    enemyWins:
                        []
                }
            );

        if (
            rootMoves.length === 0
        ) {
            return null;
        }


        // Si levels.js envoie un style,
        // le style peut influencer
        // uniquement l'ordre des coups.
        if (
            context.activeStyle
        ) {
            rootMoves.sort(
                (a, b) =>
                    searchCompareRootMoves(
                        a,
                        b,
                        context
                    )
            );
        }


        bestMove =
            rootMoves[0];


        // ----------------------------------------------------
        // ITERATIVE DEEPENING
        // ----------------------------------------------------

        for (
            let currentDepth = 1;
            currentDepth <= depth;
            currentDepth++
        ) {

            searchCheckTime(
                context
            );

            const result =
                searchRoot(
                    board,
                    player,
                    currentDepth,
                    rootMoves,
                    context
                );


            if (
                result.move
            ) {
                bestMove =
                    result.move;

                completedDepth =
                    currentDepth;
            }


            // Réordonner les candidats
            // pour la profondeur suivante.
            rootMoves.sort(
                (a, b) =>
                    searchCompareRootMoves(
                        a,
                        b,
                        context,
                        bestMove
                    )
            );


            // Une victoire forcée
            // suffisamment claire :
            // inutile de chercher plus.
            if (
                result.score >=
                SEARCH_CONFIG
                    .WIN_SCORE -
                100
            ) {
                break;
            }
        }

    } catch (error) {

        if (
            error !==
            SEARCH_TIMEOUT
        ) {
            throw error;
        }

        timedOut =
            true;
    }


    return {
        ...bestMove,

        depth:
            completedDepth,

        nodes:
            context.nodes,

        cutoffs:
            context.cutoffs,

        elapsedMs:
            performance.now() -
            started,

        timedOut,

        reason:
            completedDepth > 0
                ? "SEARCH"
                : "STRATEGIC_FALLBACK"
    };
}


console.log(
    "Search and anticipation engine initialized"
);