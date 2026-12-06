
// GOMOKU AI ENGINE
// Phase 1 : Fondations du moteur

"use strict";

const BOARD_SIZE = 15;

const EMPTY = 0;
const BLACK = 1;
const WHITE = 2;

const DIRECTIONS = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1]
];

// Créer un plateau vide
function createBoard() {
    return new Int8Array(BOARD_SIZE * BOARD_SIZE);
}

// Vérifier les limites du plateau
function isInside(row, col) {
    return (
        row >= 0 &&
        row < BOARD_SIZE &&
        col >= 0 &&
        col < BOARD_SIZE
    );
}

// Convertir les coordonnées en index
function getIndex(row, col) {
    return row * BOARD_SIZE + col;
}

// Placer un pion
function makeMove(board, row, col, player) {
    if (!isInside(row, col)) return false;

    if (player !== BLACK && player !== WHITE) {
        return false;
    }

    const index = getIndex(row, col);

    if (board[index] !== EMPTY) return false;

    board[index] = player;

    return true;
}

// Annuler un coup
function undoMove(board, row, col) {
    if (!isInside(row, col)) return false;

    const index = getIndex(row, col);

    if (board[index] === EMPTY) return false;

    board[index] = EMPTY;

    return true;
}

console.log("Gomoku AI Engine initialized");

// ========================================
// PHASE 2 : DETECTION DES VICTOIRES
// ========================================

// Compter les pions dans une direction
function countDirection(board, row, col, dr, dc, player) {
    let count = 0;

    let r = row + dr;
    let c = col + dc;

    while (
        isInside(r, c) &&
        board[getIndex(r, c)] === player
    ) {
        count++;

        r += dr;
        c += dc;
    }

    return count;
}

// Vérifier si un coup est gagnant
function checkWin(board, row, col) {
    if (!isInside(row, col)) return false;

    const player = board[getIndex(row, col)];

    if (player !== BLACK && player !== WHITE) {
        return false;
    }

    for (const [dr, dc] of DIRECTIONS) {
        const total =
            1 +
            countDirection(
                board, row, col, dr, dc, player
            ) +
            countDirection(
                board, row, col, -dr, -dc, player
            );

        if (total >= 5) {
            return true;
        }
    }

    return false;
}

console.log("Victory detection initialized");
