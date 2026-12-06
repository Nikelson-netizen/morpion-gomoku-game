
// GOMOKU AI LAB
// Phase 4 - Double Threat Engine

const THREAT_TYPES = Object.freeze({
    NONE: "NONE",
    OPEN_THREE: "OPEN_THREE",
    FOUR: "FOUR",
    DOUBLE_THREE: "DOUBLE_THREE",
    FOUR_THREE: "FOUR_THREE",
    DOUBLE_FOUR: "DOUBLE_FOUR",
    WIN: "WIN"
});

// Trouver les cases gagnantes dans une direction
function threatWinningEnds(board, row, col, dr, dc, player) {
    const ends = new Set();

    for (let start = -4; start <= 0; start++) {
        let stones = 0;
        let empty = 0;
        let emptyIndex = -1;
        let valid = true;

        for (let k = 0; k < 5; k++) {
            const r = row + (start + k) * dr;
            const c = col + (start + k) * dc;

            if (!isInside(r, c)) {
                valid = false;
                break;
            }

            const index = getIndex(r, c);
            const value = board[index];

            
            if (value === player) {
                stones++;

            } else if (value === EMPTY) {
                empty++;
                emptyIndex = index;

                // Deux cases vides rendent
                // cette fenetre non gagnante
                if (empty > 1) {
                    valid = false;
                    break;
                }

            } else {
                valid = false;
                break;
            }

        }

        if (valid && stones === 4 && empty === 1) {
            ends.add(emptyIndex);
        }
    }

    return Array.from(ends);
}

// Trouver les extensions vers un quatre ouvert
function threatThreeExtensions(board, row, col, dr, dc, player) {
    const extensions = [];

    // Prefiltrage rapide de la direction
    let nearbyStones = 0;

    for (let offset = -4; offset <= 4; offset++) {

        const r = row + offset * dr;
        const c = col + offset * dc;

        if (!isInside(r, c)) continue;

        if (board[getIndex(r, c)] === player) {
            nearbyStones++;
        }
    }

    // Impossible de former un quatre
    // avec une seule pierre supplementaire
    if (nearbyStones < 3) {
        return extensions;
    }


    for (let offset = -4; offset <= 4; offset++) {
        if (offset === 0) continue;

        const r = row + offset * dr;
        const c = col + offset * dc;

        if (!isInside(r, c)) continue;

        const index = getIndex(r, c);

        if (board[index] !== EMPTY) continue;

        board[index] = player;

        try {
            const ends = threatWinningEnds(
                board, row, col, dr, dc, player
            );

            // Eviter une seconde analyse inutile
            if (ends.length < 2) {
                continue;
            }


            const extensionEnds = threatWinningEnds(
                board, r, c, dr, dc, player
            );

            const common = ends.filter(
                end => extensionEnds.includes(end)
            );

            if (common.length >= 2) {
                extensions.push(index);
            }
        } finally {
            board[index] = EMPTY;
        }
    }

    return extensions;
}

// Analyser les menaces produites par un coup
function analyzeThreatMove(board, row, col, player) {
    if (!isInside(row, col)) return null;

    if (player !== BLACK && player !== WHITE) {
        return null;
    }

    const index = getIndex(row, col);

    if (board[index] !== EMPTY) return null;

    board[index] = player;

    try {
        const winning = checkWin(board, row, col);

        const winningEnds = new Set();
        const directions = [];

        let fourCount = 0;
        let threeCount = 0;

        for (const [dr, dc] of DIRECTIONS) {
            const ends = threatWinningEnds(
                board, row, col, dr, dc, player
            );

            let extensions = [];

            if (ends.length > 0) {
                fourCount++;

                for (const end of ends) {
                    winningEnds.add(end);
                }
            } else if (!winning) {
                extensions = threatThreeExtensions(
                    board, row, col, dr, dc, player
                );

                if (extensions.length > 0) {
                    threeCount++;
                }
            }

            directions.push({
                dr,
                dc,
                winningEnds: ends,
                threeExtensions: extensions
            });
        }

        let type = THREAT_TYPES.NONE;
        let score = 0;

        if (winning) {
            type = THREAT_TYPES.WIN;
            score = 100000000;

        } else if (winningEnds.size >= 2) {
            type = THREAT_TYPES.DOUBLE_FOUR;
            score = 10000000;

        } else if (fourCount >= 1 && threeCount >= 1) {
            type = THREAT_TYPES.FOUR_THREE;
            score = 1000000;

        } else if (threeCount >= 2) {
            type = THREAT_TYPES.DOUBLE_THREE;
            score = 500000;

        } else if (fourCount >= 1) {
            type = THREAT_TYPES.FOUR;
            score = 100000;

        } else if (threeCount >= 1) {
            type = THREAT_TYPES.OPEN_THREE;
            score = 10000;
        }

        return {
            row,
            col,
            index,
            player,
            type,
            score,
            winning,
            fourCount,
            threeCount,
            winningEnds: Array.from(winningEnds),
            directions
        };

    } finally {
        board[index] = EMPTY;
    }
}

// Trouver toutes les menaces possibles
function findThreatMoves(board, player) {
    const moves = [];

    for (let row = 0; row < BOARD_SIZE; row++) {
        for (let col = 0; col < BOARD_SIZE; col++) {
            const index = getIndex(row, col);

            if (board[index] !== EMPTY) continue;

            const result = analyzeThreatMove(
                board, row, col, player
            );

            if (result && result.type !== THREAT_TYPES.NONE) {
                moves.push(result);
            }
        }
    }

    moves.sort((a, b) => b.score - a.score);

    return moves;
}

// Trouver les doubles menaces
function findDoubleThreats(board, player) {
    return findThreatMoves(board, player).filter(
        move =>
            move.type === THREAT_TYPES.DOUBLE_THREE ||
            move.type === THREAT_TYPES.FOUR_THREE ||
            move.type === THREAT_TYPES.DOUBLE_FOUR
    );
}

// Analyser les possibilités offensives et défensives
function analyzeThreatSituation(board, player) {
    if (player !== BLACK && player !== WHITE) {
        return null;
    }

    const opponent = player === BLACK ? WHITE : BLACK;

    const attack = findThreatMoves(board, player);
    const defense = findThreatMoves(board, opponent);

    return {
        player,
        opponent,
        attack,
        defense,
        bestAttack: attack[0] || null,
        strongestEnemyThreat: defense[0] || null
    };
}

console.log("Double threat engine initialized");
