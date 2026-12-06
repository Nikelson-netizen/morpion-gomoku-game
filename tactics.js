
// GOMOKU AI ENGINE
// Phase 3 : Moteur tactique

"use strict";

// Identifier le joueur adverse
function getOpponent(player) {
    if (player === BLACK) return WHITE;
    if (player === WHITE) return BLACK;

    throw new Error("Joueur invalide");
}

// Vérifier si une case permet de gagner
function isWinningMove(board, row, col, player) {
    if (!Number.isInteger(row) ||
        !Number.isInteger(col)) {
        return false;
    }

    if (!makeMove(board, row, col, player)) {
        return false;
    }

    try {
        return checkWin(board, row, col);
    } finally {
        undoMove(board, row, col);
    }
}

// Trouver toutes les positions gagnantes
function findWinningMoves(board, player) {
    const moves = [];

    for (let row = 0; row < BOARD_SIZE; row++) {
        for (let col = 0; col < BOARD_SIZE; col++) {

            const index = getIndex(row, col);

            if (board[index] !== EMPTY) {
                continue;
            }

            if (isWinningMove(board, row, col, player)) {
                moves.push({
                    row,
                    col,
                    index
                });
            }
        }
    }

    return moves;
}

// Analyser les dangers immédiats
function analyzeImmediateThreats(board, player) {
    const opponent = getOpponent(player);

    const winningMoves =
        findWinningMoves(board, player);

    const defensiveMoves =
        findWinningMoves(board, opponent);

    return {
        winningMoves,
        defensiveMoves,

        canWin: winningMoves.length > 0,

        mustDefend: defensiveMoves.length > 0,

        multipleEnemyWins:
            defensiveMoves.length >= 2
    };
}

console.log("Tactical engine initialized");
