/*
 * Простой шахматный ИИ: negamax с alpha-beta, оценка материала и
 * позиционных таблиц. Глубина 2 полухода — ход выбирается быстро.
 */
(function (root, factory) {
  const core = typeof module === "object" && module.exports ? require("./core.js") : root.ChessCore;
  const api = factory(core);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ChessAI = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (C) {
  "use strict";

  const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  const MATE = 100000;

  // Таблицы ориентированы так же, как доска: индекс 0 — a8, 63 — h1.
  const PST = {
    p: [
      0, 0, 0, 0, 0, 0, 0, 0,
      50, 50, 50, 50, 50, 50, 50, 50,
      10, 10, 20, 30, 30, 20, 10, 10,
      5, 5, 10, 25, 25, 10, 5, 5,
      0, 0, 0, 20, 20, 0, 0, 0,
      5, -5, -10, 0, 0, -10, -5, 5,
      5, 10, 10, -20, -20, 10, 10, 5,
      0, 0, 0, 0, 0, 0, 0, 0,
    ],
    n: [
      -50, -40, -30, -30, -30, -30, -40, -50,
      -40, -20, 0, 0, 0, 0, -20, -40,
      -30, 0, 10, 15, 15, 10, 0, -30,
      -30, 5, 15, 20, 20, 15, 5, -30,
      -30, 0, 15, 20, 20, 15, 0, -30,
      -30, 5, 10, 15, 15, 10, 5, -30,
      -40, -20, 0, 5, 5, 0, -20, -40,
      -50, -40, -30, -30, -30, -30, -40, -50,
    ],
    b: [
      -20, -10, -10, -10, -10, -10, -10, -20,
      -10, 0, 0, 0, 0, 0, 0, -10,
      -10, 0, 5, 10, 10, 5, 0, -10,
      -10, 5, 5, 10, 10, 5, 5, -10,
      -10, 0, 10, 10, 10, 10, 0, -10,
      -10, 10, 10, 10, 10, 10, 10, -10,
      -10, 5, 0, 0, 0, 0, 5, -10,
      -20, -10, -10, -10, -10, -10, -10, -20,
    ],
    r: [
      0, 0, 0, 0, 0, 0, 0, 0,
      5, 10, 10, 10, 10, 10, 10, 5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      0, 0, 0, 5, 5, 0, 0, 0,
    ],
    q: [
      -20, -10, -10, -5, -5, -10, -10, -20,
      -10, 0, 0, 0, 0, 0, 0, -10,
      -10, 0, 5, 5, 5, 5, 0, -10,
      -5, 0, 5, 5, 5, 5, 0, -5,
      0, 0, 5, 5, 5, 5, 0, -5,
      -10, 5, 5, 5, 5, 5, 0, -10,
      -10, 0, 5, 0, 0, 0, 0, -10,
      -20, -10, -10, -5, -5, -10, -10, -20,
    ],
    k: [
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -20, -30, -30, -40, -40, -30, -30, -20,
      -10, -20, -20, -20, -20, -20, -20, -10,
      20, 20, 0, 0, 0, 0, 20, 20,
      20, 30, 10, 0, 0, 10, 30, 20,
    ],
  };

  function evaluateWhite(state) {
    let score = 0;
    let whiteBishops = 0;
    let blackBishops = 0;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = state.board[r][c];
        if (!piece) continue;
        const type = piece.toLowerCase();
        const color = C.colorOf(piece);
        const table = PST[type];
        const idx = color === "w" ? r * 8 + c : (7 - r) * 8 + c;
        const value = VALUES[type] + (table ? table[idx] : 0);

        if (color === "w") {
          score += value;
          if (type === "b") whiteBishops++;
        } else {
          score -= value;
          if (type === "b") blackBishops++;
        }
      }
    }

    if (whiteBishops >= 2) score += 25;
    if (blackBishops >= 2) score -= 25;
    return score;
  }

  function evaluateForTurn(state) {
    const score = evaluateWhite(state);
    return state.turn === "w" ? score : -score;
  }

  function moveScore(move) {
    let score = 0;
    if (move.captured) {
      score += 10 * VALUES[move.captured.toLowerCase()] - VALUES[move.piece.toLowerCase()];
    }
    if (move.promotion) score += 800;
    if (move.castle) score += 60;
    return score;
  }

  function orderMoves(moves) {
    return moves.slice().sort((a, b) => moveScore(b) - moveScore(a));
  }

  function negamax(state, depth, alpha, beta) {
    const moves = C.getLegalMoves(state, state.turn);

    if (moves.length === 0) {
      return C.inCheck(state, state.turn) ? -MATE + (10 - depth) : 0;
    }
    if (depth === 0) return evaluateForTurn(state);

    let best = -Infinity;
    for (const move of orderMoves(moves)) {
      const next = C.applyMove(state, move);
      const score = -negamax(next, depth - 1, -beta, -alpha);
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function findBestMove(state, depth) {
    const searchDepth = Math.max(1, depth || 2);
    const moves = orderMoves(C.getLegalMoves(state, state.turn));
    if (!moves.length) return null;

    let bestScore = -Infinity;
    let bestMoves = [];

    for (const move of moves) {
      const next = C.applyMove(state, move);
      const score = -negamax(next, searchDepth - 1, -Infinity, Infinity);

      if (score > bestScore + 0.01) {
        bestScore = score;
        bestMoves = [move];
      } else if (Math.abs(score - bestScore) <= 0.01) {
        bestMoves.push(move);
      }
    }

    return bestMoves[Math.floor(Math.random() * bestMoves.length)] || moves[0];
  }

  return {
    findBestMove,
    evaluateWhite,
    evaluateForTurn,
    MATE,
  };
});
