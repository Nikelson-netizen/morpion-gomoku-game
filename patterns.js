
// ==========================================
// GOMOKU AI LAB
// PATTERN RECOGNITION ENGINE
// ==========================================

const PATTERN_TYPES = Object.freeze({
    NONE: "NONE",
    OPEN_TWO: "OPEN_TWO",
    THREE: "THREE",
    OPEN_THREE: "OPEN_THREE",
    BROKEN_THREE: "BROKEN_THREE",
    CLOSED_FOUR: "CLOSED_FOUR",
    BROKEN_FOUR: "BROKEN_FOUR",
    OPEN_FOUR: "OPEN_FOUR",
    FIVE: "FIVE"
});

// Extraire une ligne autour d'une position
function getPatternLine(board, row, col, dr, dc, player) {
    let result = "";

    for (let offset = -4; offset <= 4; offset++) {
        const r = row + offset * dr;
        const c = col + offset * dc;

        if (!isInside(r, c)) {
            result += "#";
            continue;
        }

        const value = board[getIndex(r, c)];

        if (value === player) {
            result += "X";
        } else if (value === EMPTY) {
            result += ".";
        } else {
            result += "#";
        }
    }

    return result;
}

// Trouver une formation contenant le pion central
function containsCenteredPattern(line, pattern) {
    for (let start = 0; start <= line.length - pattern.length; start++) {
        const center = 4 - start;

        if (center < 0 || center >= pattern.length) {
            continue;
        }

        if (pattern[center] !== "X") {
            continue;
        }

        if (line.slice(start, start + pattern.length) === pattern) {
            return true;
        }
    }

    return false;
}

// Identifier les cases gagnantes dans une ligne
function getPatternWinningEnds(line) {
    const ends = new Set();

    for (let start = 0; start <= 4; start++) {
        const window = line.slice(start, start + 5);

        if (window.includes("#")) continue;

        const stones = [...window].filter(c => c === "X").length;
        const spaces = [...window].filter(c => c === ".").length;

        if (stones === 4 && spaces === 1) {
            ends.add(start + window.indexOf("."));
        }
    }

    return [...ends];
}

// Classification tactique d'une ligne
function classifyPatternLine(line) {
    const P = PATTERN_TYPES;

    if (line.length !== 9 || line[4] !== "X") {
        return P.NONE;
    }

    if (containsCenteredPattern(line, "XXXXX")) {
        return P.FIVE;
    }

    const winningEnds = getPatternWinningEnds(line);

    if (winningEnds.length >= 2) {
        return P.OPEN_FOUR;
    }

    if (winningEnds.length === 1) {
        if (containsCenteredPattern(line, "XXXX")) {
            return P.CLOSED_FOUR;
        }

        return P.BROKEN_FOUR;
    }

    // Chercher les coups qui créent un quatre ouvert
    let createsOpenFour = false;
    let createsFour = false;

    for (let i = 0; i < line.length; i++) {
        if (line[i] !== ".") continue;

        const next =
            line.slice(0, i) +
            "X" +
            line.slice(i + 1);

        const ends = getPatternWinningEnds(next);

        if (ends.length >= 2) {
            createsOpenFour = true;
        }

        if (ends.length >= 1) {
            createsFour = true;
        }
    }

    if (createsOpenFour) {
        if (containsCenteredPattern(line, "XXX")) {
            return P.OPEN_THREE;
        }

        return P.BROKEN_THREE;
    }

    if (createsFour) {
        return P.THREE;
    }

    const openTwoPatterns = [
        "..XX..",
        ".X.X..",
        "..X.X.",
        ".X..X."
    ];

    for (const pattern of openTwoPatterns) {
        if (containsCenteredPattern(line, pattern)) {
            return P.OPEN_TWO;
        }
    }

    return P.NONE;
}

// Analyser les quatre directions
function analyzeMovePatterns(board, row, col, player) {
    if (!isInside(row, col)) return null;

    if (player !== BLACK && player !== WHITE) {
        return null;
    }

    const index = getIndex(row, col);

    if (board[index] !== EMPTY) {
        return null;
    }

    if (!makeMove(board, row, col, player)) {
        return null;
    }

    try {
        const patterns = [];
        const counts = {};

        for (const type of Object.values(PATTERN_TYPES)) {
            counts[type] = 0;
        }

        for (const [dr, dc] of DIRECTIONS) {
            const line = getPatternLine(
                board, row, col, dr, dc, player
            );

            const type = classifyPatternLine(line);

            counts[type]++;

            patterns.push({
                dr,
                dc,
                line,
                type
            });
        }

        return {
            row,
            col,
            index,
            player,
            patterns,
            counts
        };

    } finally {
        undoMove(board, row, col);
    }
}

console.log("Pattern recognition engine initialized");
