/*
 * Шахматный ИИ: negamax с alpha-beta, оценка материала и позиционных
 * таблиц. Режимы сложности (слабый/средний/сильный) и анализ ходов
 * с оценками в стиле Chess.com (бриллиант, зевок и т.д.).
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

  // Режимы сложности ИИ.
  // weak:   глубина 1 без досчёта вариантов + случайный шум — ошибается;
  // medium: глубина 2 с досчётом тихих ходов;
  // strong: глубина 3 с досчётом тихих ходов — дольше думает.
  const LEVELS = {
    weak: { depth: 1, quiesce: false, noise: 70 },
    medium: { depth: 2, quiesce: true, noise: 0 },
    strong: { depth: 3, quiesce: true, noise: 0 },
  };

  // Глубина оценки сделанного хода (одинаковая для всех уровней).
  const ANALYSIS = { depth: 2, quiesce: true };

  const VERDICT_KINDS = {
    brilliant: { label: "Бриллиант", short: "бриллиант", symbol: "⚡" },
    excellent: { label: "Отличный ход", short: "отлично", symbol: "!" },
    good: { label: "Хороший ход", short: "хорошо", symbol: "✓" },
    book: { label: "Дебют", short: "дебют", symbol: "📖" },
    inaccuracy: { label: "Неточность", short: "неточность", symbol: "?!" },
    mistake: { label: "Ошибка", short: "ошибка", symbol: "?" },
    blunder: { label: "Зевок", short: "зевок", symbol: "??" },
  };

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

  function materialOf(state, color) {
    let sum = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = state.board[r][c];
        if (piece && C.colorOf(piece) === color) sum += VALUES[piece.toLowerCase()];
      }
    }
    return sum;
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

  // Досчёт тихих ходов (quiescence search): не даёт оценке «рвануться»
  // на горизонте — ИИ видит взятия и защиты до стабильной позиции.
  function quiesce(state, alpha, beta, ply) {
    if (ply >= 8) return evaluateForTurn(state);

    const moves = C.getLegalMoves(state, state.turn);
    if (moves.length === 0) {
      return C.inCheck(state, state.turn) ? -MATE + (8 - ply) : 0;
    }

    const inCheck = C.inCheck(state, state.turn);
    let best;
    if (inCheck) {
      best = -Infinity; // под шахом «покоя» нет — нужно искать все ходы
    } else {
      const standPat = evaluateForTurn(state);
      if (standPat >= beta) return beta;
      if (standPat > alpha) alpha = standPat;
      best = standPat;
    }

    const candidates = inCheck
      ? moves
      : moves.filter((m) => m.captured || m.enPassant || m.promotion);

    for (const move of orderMoves(candidates)) {
      const score = -quiesce(C.applyMove(state, move), -beta, -alpha, ply + 1);
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function negamax(state, depth, alpha, beta, useQuiesce) {
    const moves = C.getLegalMoves(state, state.turn);

    if (moves.length === 0) {
      return C.inCheck(state, state.turn) ? -MATE + (10 - depth) : 0;
    }
    if (depth === 0) return useQuiesce ? quiesce(state, alpha, beta, 0) : evaluateForTurn(state);

    let best = -Infinity;
    for (const move of orderMoves(moves)) {
      const next = C.applyMove(state, move);
      const score = -negamax(next, depth - 1, -beta, -alpha, useQuiesce);
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function searchRoot(state, depth, opts) {
    const moves = orderMoves(C.getLegalMoves(state, state.turn));
    if (!moves.length) return null;

    let bestScore = -Infinity;
    let bestMoves = [];

    for (const move of moves) {
      const next = C.applyMove(state, move);
      let score = -negamax(next, depth - 1, -Infinity, Infinity, opts.quiesce);
      if (opts.noise) score += Math.random() * 2 * opts.noise - opts.noise;

      if (score > bestScore + 0.01) {
        bestScore = score;
        bestMoves = [move];
      } else if (Math.abs(score - bestScore) <= 0.01) {
        bestMoves.push(move);
      }
    }

    return { score: bestScore, moves: bestMoves };
  }

  function normalizeOptions(level) {
    if (typeof level === "number") {
      return { depth: level, quiesce: true, noise: 0 };
    }
    if (typeof level === "string" && LEVELS[level]) {
      return Object.assign({}, LEVELS[level]);
    }
    if (level && typeof level === "object") {
      return Object.assign({}, LEVELS.medium, level);
    }
    return Object.assign({}, LEVELS.medium);
  }

  function pickRandom(moves) {
    return moves[Math.floor(Math.random() * moves.length)];
  }

  function findBestMove(state, level) {
    const opts = normalizeOptions(level);
    const result = searchRoot(state, Math.max(1, opts.depth || 2), opts);
    if (result && result.moves.length) return pickRandom(result.moves);

    const fallback = C.getLegalMoves(state, state.turn);
    return fallback.length ? fallback[0] : null;
  }

  function sameMove(a, b) {
    return (
      a.from[0] === b.from[0] &&
      a.from[1] === b.from[1] &&
      a.to[0] === b.to[0] &&
      a.to[1] === b.to[1] &&
      !!a.promotion === !!b.promotion
    );
  }

  // Пороги потерь (в сотых пешки) относительно лучшего хода.
  function classify(input) {
    const loss = input.loss || 0;
    let cls;

    if (input.isBest && loss <= 15 && input.sacrifice && input.evalScore >= -100) {
      cls = "brilliant";
    } else if (input.ply < 10 && loss <= 40) {
      cls = "book";
    } else if (loss <= 15) {
      cls = "excellent";
    } else if (loss <= 40) {
      cls = "good";
    } else if (loss <= 100) {
      cls = "inaccuracy";
    } else if (loss <= 200) {
      cls = "mistake";
    } else {
      cls = "blunder";
    }

    const kind = VERDICT_KINDS[cls];
    return {
      cls,
      label: kind.label,
      short: kind.short,
      symbol: kind.symbol,
      loss,
      lossText: loss >= 5000 ? "−мат" : loss >= 10 ? "−" + (loss / 100).toFixed(1) : "",
    };
  }

  // Оценка сделанного хода: сравнивает его с лучшим ходом в позиции
  // до хода. Возвращает вердикт (бриллиант, зевок и т.д.).
  function analyzeMove(state, playedMove, promotionPiece) {
    if (!playedMove) return null;
    const moves = C.getLegalMoves(state, state.turn);
    if (!moves.length) return null;

    const color = state.turn;
    const ply = (state.fullmove - 1) * 2 + (color === "b" ? 1 : 0);

    let bestScore = -Infinity;
    let bestMove = null;
    for (const move of orderMoves(moves)) {
      const score = -negamax(
        C.applyMove(state, move),
        ANALYSIS.depth - 1,
        -Infinity,
        Infinity,
        ANALYSIS.quiesce,
      );
      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
    }

    const afterPlayed = C.applyMove(state, playedMove, promotionPiece);
    const playedScore = -negamax(
      afterPlayed,
      ANALYSIS.depth - 1,
      -Infinity,
      Infinity,
      ANALYSIS.quiesce,
    );

    const loss = Math.max(0, bestScore - playedScore);
    // Жертва: ход сам по себе отдаёт материальные ценности (≥ полупешки).
    const sacrifice = materialOf(state, color) - materialOf(afterPlayed, color) >= 50;

    const verdict = classify({
      loss,
      sacrifice,
      evalScore: playedScore,
      ply,
      isBest: !!bestMove && sameMove(playedMove, bestMove),
    });
    verdict.bestMove = bestMove;
    return verdict;
  }

  return {
    findBestMove,
    analyzeMove,
    classify,
    evaluateWhite,
    evaluateForTurn,
    LEVELS,
    VERDICT_KINDS,
    MATE,
  };
});
