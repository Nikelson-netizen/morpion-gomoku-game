
// GOMOKU AI LAB
// Phase 7 - Advanced Threat Search Engine

const THREAT_SEARCH_TIMEOUT = Symbol("THREAT_SEARCH_TIMEOUT");

const THREAT_SEARCH_CONFIG = Object.freeze({
    VCF_DEPTH: 9,
    VCT_DEPTH: 7,
    TIME_LIMIT: 1500,
    MAX_NODES: 50000
});

// Identifier l'adversaire
function threatSearchOpponent(player) {
    return player === BLACK ? WHITE : BLACK;
}

// Controle du temps et des ressources
function threatSearchCheck(context) {
    if (
        performance.now() >= context.deadline ||
        context.nodes >= context.maxNodes
    ) {
        throw THREAT_SEARCH_TIMEOUT;
    }
}

// Rechercher les victoires immediates
function threatSearchWinningMoves(board, player, context) {
    const moves = [];

    for (let row = 0; row < BOARD_SIZE; row++) {
        threatSearchCheck(context);

        for (let col = 0; col < BOARD_SIZE; col++) {
            const index = getIndex(row, col);

            if (board[index] !== EMPTY) continue;

            board[index] = player;

            try {
                if (checkWin(board, row, col)) {
                    moves.push({
                        row,
                        col,
                        index,
                        player
                    });
                }
            } finally {
                board[index] = EMPTY;
            }
        }
    }

    return moves;
}

// Generer les attaques tactiques
function threatSearchCandidates(
    board,
    player,
    mode,
    context
) {
    const moves = [];
    const candidates = evaluationCandidates(board);

    for (const candidate of candidates) {
        threatSearchCheck(context);

        const result = analyzeThreatMove(
            board,
            candidate.row,
            candidate.col,
            player
        );

        if (!result) continue;

        const forcingFour =
            result.type === THREAT_TYPES.WIN ||
            result.winningEnds.length > 0;

        const forcingThree =
            result.threeCount > 0;

        if (
            forcingFour ||
            (mode === "VCT" && forcingThree)
        ) {
            moves.push(result);
        }
    }

    moves.sort((a, b) => b.score - a.score);

    return moves;
}

// Construire une cle de position
function threatSearchKey(board, depth, attackerTurn) {
    return (
        board.join(",") +
        "|" + depth +
        "|" + Number(attackerTurn)
    );
}

// Recherche recursive des victoires forcees
function threatSearchRecursive(
    board,
    attacker,
    attackerTurn,
    depth,
    context
) {
    threatSearchCheck(context);
    context.nodes++;

    if (depth <= 0) return null;

    const defender = threatSearchOpponent(attacker);

    const key = threatSearchKey(
        board,
        depth,
        attackerTurn
    );

    if (context.failed.has(key)) {
        return null;
    }

    const player = attackerTurn
        ? attacker
        : defender;

    const immediate = threatSearchWinningMoves(
        board,
        player,
        context
    );

    // Victoire immediate de l'attaquant
    if (attackerTurn && immediate.length > 0) {
        return [immediate[0]];
    }

    // Contre-attaque gagnante du defenseur
    if (!attackerTurn && immediate.length > 0) {
        return null;
    }

    // Tour de l'attaquant
    if (attackerTurn) {
        const enemyWins = threatSearchWinningMoves(
            board,
            defender,
            context
        );

        let candidates;

        if (enemyWins.length > 1) {
            return null;
        }

        if (enemyWins.length === 1) {
            const forced = enemyWins[0];

            const analysis = analyzeThreatMove(
                board,
                forced.row,
                forced.col,
                attacker
            );

            candidates = analysis ? [analysis] : [];
        } else {
            candidates = threatSearchCandidates(
                board,
                attacker,
                context.mode,
                context
            );
        }

        for (const move of candidates) {
            threatSearchCheck(context);

            if (board[move.index] !== EMPTY) continue;

            board[move.index] = attacker;

            try {
                if (
                    checkWin(board, move.row, move.col)
                ) {
                    return [{
                        row: move.row,
                        col: move.col,
                        index: move.index,
                        player: attacker
                    }];
                }

                const continuation =
                    threatSearchRecursive(
                        board,
                        attacker,
                        false,
                        depth - 1,
                        context
                    );

                if (continuation !== null) {
                    return [{
                        row: move.row,
                        col: move.col,
                        index: move.index,
                        player: attacker
                    }, ...continuation];
                }
            } finally {
                board[move.index] = EMPTY;
            }
        }

        context.failed.add(key);

        return null;
    }

    // Tour du defenseur
    const attackerWins = threatSearchWinningMoves(
        board,
        attacker,
        context
    );

    // Deux cases gagnantes distinctes :
    // le defenseur ne peut pas bloquer les deux.
    if (attackerWins.length >= 2) {
        if (depth < 2) return null;

        const defense = attackerWins[0];
        const victory = attackerWins[1];

        return [
            {
                row: defense.row,
                col: defense.col,
                index: defense.index,
                player: defender
            },
            {
                row: victory.row,
                col: victory.col,
                index: victory.index,
                player: attacker
            }
        ];
    }

    let responses = [];

    // Reponse obligatoire a un quatre
    if (attackerWins.length === 1) {
        responses = [attackerWins[0]];

    } else if (context.mode === "VCF") {
        return null;

    } else {
        // VCT : verifier toutes les defenses legales.
        // Ne pas supposer que l'adversaire bloque
        // uniquement la menace principale.

        for (let row = 0; row < BOARD_SIZE; row++) {
            for (let col = 0; col < BOARD_SIZE; col++) {
                const index = getIndex(row, col);

                if (board[index] === EMPTY) {
                    responses.push({
                        row,
                        col,
                        index
                    });
                }
            }
        }
    }

    if (responses.length === 0) {
        return null;
    }

    let longestLine = null;

    for (const response of responses) {
        threatSearchCheck(context);

        board[response.index] = defender;

        try {
            if (
                checkWin(
                    board,
                    response.row,
                    response.col
                )
            ) {
                return null;
            }

            const continuation =
                threatSearchRecursive(
                    board,
                    attacker,
                    true,
                    depth - 1,
                    context
                );

            // Une seule defense efficace suffit
            // a invalider la victoire forcee.
            if (continuation === null) {
                context.failed.add(key);
                return null;
            }

            const line = [{
                row: response.row,
                col: response.col,
                index: response.index,
                player: defender
            }, ...continuation];

            if (
                longestLine === null ||
                line.length > longestLine.length
            ) {
                longestLine = line;
            }
        } finally {
            board[response.index] = EMPTY;
        }
    }

    return longestLine;
}

// Fonction principale de recherche tactique
function runThreatSearch(
    board,
    player,
    mode = "VCF",
    options = {}
) {
    if (player !== BLACK && player !== WHITE) {
        return null;
    }

    if (mode !== "VCF" && mode !== "VCT") {
        return null;
    }

    const started = performance.now();

    const defaultDepth = mode === "VCF"
        ? THREAT_SEARCH_CONFIG.VCF_DEPTH
        : THREAT_SEARCH_CONFIG.VCT_DEPTH;

    const maxDepth = Math.max(
        1,
        Math.floor(options.maxDepth ?? defaultDepth)
    );

    const timeLimit = Math.max(
        1,
        options.timeLimit ??
        THREAT_SEARCH_CONFIG.TIME_LIMIT
    );

    const context = {
        mode,
        nodes: 0,
        deadline: started + timeLimit,
        maxNodes: Math.max(
            1,
            options.maxNodes ??
            THREAT_SEARCH_CONFIG.MAX_NODES
        ),
        failed: new Set()
    };

    // Travailler sur une copie du plateau
    const workingBoard = board.slice();

    let sequence = null;
    let completedDepth = 0;
    let timedOut = false;

    try {
        for (let depth = 1; depth <= maxDepth; depth++) {
            threatSearchCheck(context);

            sequence = threatSearchRecursive(
                workingBoard,
                player,
                true,
                depth,
                context
            );

            completedDepth = depth;

            if (sequence !== null) {
                break;
            }
        }
    } catch (error) {
        if (error !== THREAT_SEARCH_TIMEOUT) {
            throw error;
        }

        timedOut = true;
    }

    return {
        found: sequence !== null,
        mode,
        player,
        move: sequence ? sequence[0] : null,
        sequence: sequence || [],
        depth: completedDepth,
        nodes: context.nodes,
        timedOut,
        elapsedMs: performance.now() - started,
        status: sequence !== null
            ? "FORCED_WIN"
            : "NOT_PROVEN"
    };
}

// Recherche VCF
function findVCF(board, player, options = {}) {
    return runThreatSearch(
        board,
        player,
        "VCF",
        options
    );
}

// Recherche VCT
function findVCT(board, player, options = {}) {
    return runThreatSearch(
        board,
        player,
        "VCT",
        options
    );
}

// Rechercher une victoire forcee adverse
function findOpponentForcedWin(
    board,
    player,
    options = {}
) {
    if (player !== BLACK && player !== WHITE) {
        return null;
    }

    return findVCF(
        board,
        threatSearchOpponent(player),
        options
    );
}

console.log("Advanced VCF/VCT threat search engine initialized");
