
// GOMOKU AI LAB
// Phase 5 - Strategic Evaluation Engine

const EVALUATION_WEIGHTS = Object.freeze({
    WIN: 100000000,
    DOUBLE_FOUR: 10000000,
    FOUR_THREE: 1000000,
    DOUBLE_THREE: 500000,
    FOUR: 100000,
    OPEN_THREE: 10000,
    NONE: 0
});

// Identifier le joueur adverse
function evaluationOpponent(player) {
    return player === BLACK ? WHITE : BLACK;
}

// Evaluer la proximite du centre
function evaluationCenter(row, col) {
    const center = (BOARD_SIZE - 1) / 2;

    return Math.max(
        0,
        BOARD_SIZE -
        Math.abs(row - center) -
        Math.abs(col - center)
    );
}

// Evaluer les connexions autour d'un coup
function evaluationConnections(board, row, col, player) {
    let score = 0;

    for (const [dr, dc] of DIRECTIONS) {
        for (const sign of [-1, 1]) {
            for (let distance = 1; distance <= 4; distance++) {
                const r = row + dr * distance * sign;
                const c = col + dc * distance * sign;

                if (!isInside(r, c)) break;

                const value = board[getIndex(r, c)];

                if (value === player) {
                    score += (5 - distance) * 12;
                } else if (value !== EMPTY) {
                    break;
                }
            }
        }
    }

    return score;
}

// Evaluer les alignements potentiels
function evaluationWindows(board, row, col, player) {
    const weights = [0, 2, 20, 200, 2000, 20000];

    let score = 0;

    for (const [dr, dc] of DIRECTIONS) {
        for (let start = -4; start <= 0; start++) {
            let stones = 0;
            let valid = true;

            for (let k = 0; k < 5; k++) {
                const r = row + (start + k) * dr;
                const c = col + (start + k) * dc;

                if (!isInside(r, c)) {
                    valid = false;
                    break;
                }

                if (r === row && c === col) {
                    stones++;
                    continue;
                }

                const value = board[getIndex(r, c)];

                if (value === player) {
                    stones++;
                } else if (value !== EMPTY) {
                    valid = false;
                    break;
                }
            }

            if (valid) {
                score += weights[stones];
            }
        }
    }

    return score;
}

// Evaluer un coup offensif et defensif
function evaluateStrategicMove(board, row, col, player) {
    if (!isInside(row, col)) return null;

    if (player !== BLACK && player !== WHITE) {
        return null;
    }

    const index = getIndex(row, col);

    if (board[index] !== EMPTY) return null;

    const opponent = evaluationOpponent(player);

    const attack = analyzeThreatMove(
        board, row, col, player
    );

    const defense = analyzeThreatMove(
        board, row, col, opponent
    );

    const attackScore =
        EVALUATION_WEIGHTS[attack.type] || 0;

    const defenseScore =
        EVALUATION_WEIGHTS[defense.type] || 0;

    const connections =
        evaluationConnections(board, row, col, player);

    const potential =
        evaluationWindows(board, row, col, player);

    const defensivePotential =
        evaluationWindows(board, row, col, opponent);

    const center = evaluationCenter(row, col);

    let priority = 0;

    if (attack.winning) {
        priority = 2;
    } else if (defense.winning) {
        priority = 1;
    }

    const score =
        attackScore +
        defenseScore * 1.15 +
        connections +
        potential +
        defensivePotential * 0.8 +
        center * 3;

    return {
        row,
        col,
        index,
        player,
        priority,
        score,
        attackType: attack.type,
        defenseType: defense.type,
        attackScore,
        defenseScore,
        connections,
        potential,
        defensivePotential,
        center
    };
}

// Generer les coups candidats
function evaluationCandidates(board) {
    const candidates = [];

    let occupied = 0;

    for (let i = 0; i < board.length; i++) {
        if (board[i] !== EMPTY) occupied++;
    }

    if (occupied === 0) {
        const center = Math.floor(BOARD_SIZE / 2);

        return [{
            row: center,
            col: center,
            index: getIndex(center, center)
        }];
    }

    for (let row = 0; row < BOARD_SIZE; row++) {
        for (let col = 0; col < BOARD_SIZE; col++) {
            const index = getIndex(row, col);

            if (board[index] !== EMPTY) continue;

            let nearby = false;

            for (let dr = -2; dr <= 2 && !nearby; dr++) {
                for (let dc = -2; dc <= 2; dc++) {
                    if (dr === 0 && dc === 0) continue;

                    const r = row + dr;
                    const c = col + dc;

                    if (!isInside(r, c)) continue;

                    if (board[getIndex(r, c)] !== EMPTY) {
                        nearby = true;
                        break;
                    }
                }
            }

            if (nearby) {
                candidates.push({
                    row,
                    col,
                    index
                });
            }
        }
    }

    return candidates;
}

// Classer les meilleurs coups
function rankStrategicMoves(board, player, limit = 20) {
    if (player !== BLACK && player !== WHITE) {
        return [];
    }

    const candidates = evaluationCandidates(board);
    const moves = [];

    for (const candidate of candidates) {
        const result = evaluateStrategicMove(
            board,
            candidate.row,
            candidate.col,
            player
        );

        if (result) {
            moves.push(result);
        }
    }

    moves.sort((a, b) =>
        b.priority - a.priority ||
        b.score - a.score ||
        a.index - b.index
    );

    return moves.slice(0, Math.max(0, limit));
}

// Trouver le meilleur coup strategique
function bestStrategicMove(board, player) {
    const moves = rankStrategicMoves(
        board,
        player,
        1
    );

    return moves[0] || null;
}

console.log("Strategic evaluation engine initialized");
