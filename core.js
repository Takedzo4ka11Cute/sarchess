/*
 * Шахматная логика без интерфейса.
 * Подключается и в браузере (window.ChessCore), и в Node (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ChessCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const FILES = "abcdefgh";
  const PIECE_NAMES_RU = { k: "Кр", q: "Ф", r: "Л", b: "С", n: "К" };

  function inBounds(r, c) {
    return r >= 0 && r < 8 && c >= 0 && c < 8;
  }

  function colorOf(piece) {
    if (!piece) return null;
    return piece === piece.toUpperCase() ? "w" : "b";
  }

  function parseFEN(fen) {
    const parts = String(fen || START_FEN).trim().split(/\s+/);
    const placement = parts[0];
    const turn = parts[1] === "b" ? "b" : "w";
    const castlingStr = parts[2] || "-";
    const ep = parts[3] && parts[3] !== "-" ? parts[3] : null;
    const halfmove = Number(parts[4] || 0);
    const fullmove = Number(parts[5] || 1);

    const board = [];
    for (const rowStr of placement.split("/")) {
      const row = [];
      for (const ch of rowStr) {
        if (ch >= "1" && ch <= "8") {
          for (let i = 0; i < Number(ch); i++) row.push(null);
        } else {
          row.push(ch);
        }
      }
      if (row.length !== 8) throw new Error("Некорректный FEN: " + fen);
      board.push(row);
    }
    if (board.length !== 8) throw new Error("Некорректный FEN: " + fen);

    return {
      board,
      turn,
      castling: {
        K: castlingStr.includes("K"),
        Q: castlingStr.includes("Q"),
        k: castlingStr.includes("k"),
        q: castlingStr.includes("q"),
      },
      ep,
      halfmove,
      fullmove,
    };
  }

  function cloneState(state) {
    return {
      board: state.board.map((row) => row.slice()),
      turn: state.turn,
      castling: { ...state.castling },
      ep: state.ep,
      halfmove: state.halfmove,
      fullmove: state.fullmove,
    };
  }

  function findKing(state, color) {
    const king = color === "w" ? "K" : "k";
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (state.board[r][c] === king) return [r, c];
      }
    }
    return null;
  }

  function isSquareAttacked(state, r, c, byColor) {
    const b = state.board;

    // Пешки
    if (byColor === "w") {
      for (const dc of [-1, 1]) {
        const rr = r + 1;
        const cc = c + dc;
        if (inBounds(rr, cc) && b[rr][cc] === "P") return true;
      }
    } else {
      for (const dc of [-1, 1]) {
        const rr = r - 1;
        const cc = c + dc;
        if (inBounds(rr, cc) && b[rr][cc] === "p") return true;
      }
    }

    // Кони
    const knight = byColor === "w" ? "N" : "n";
    const knightOffsets = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of knightOffsets) {
      const rr = r + dr;
      const cc = c + dc;
      if (inBounds(rr, cc) && b[rr][cc] === knight) return true;
    }

    // Король
    const king = byColor === "w" ? "K" : "k";
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const rr = r + dr;
        const cc = c + dc;
        if (inBounds(rr, cc) && b[rr][cc] === king) return true;
      }
    }

    const rook = byColor === "w" ? "R" : "r";
    const bishop = byColor === "w" ? "B" : "b";
    const queen = byColor === "w" ? "Q" : "q";

    // Ладьи и ферзи
    const ortho = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dr, dc] of ortho) {
      let rr = r + dr;
      let cc = c + dc;
      while (inBounds(rr, cc)) {
        const p = b[rr][cc];
        if (p) {
          if (p === rook || p === queen) return true;
          break;
        }
        rr += dr;
        cc += dc;
      }
    }

    // Слоны и ферзи
    const diag = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (const [dr, dc] of diag) {
      let rr = r + dr;
      let cc = c + dc;
      while (inBounds(rr, cc)) {
        const p = b[rr][cc];
        if (p) {
          if (p === bishop || p === queen) return true;
          break;
        }
        rr += dr;
        cc += dc;
      }
    }

    return false;
  }

  function inCheck(state, color) {
    const pos = findKing(state, color);
    if (!pos) return false;
    return isSquareAttacked(state, pos[0], pos[1], color === "w" ? "b" : "w");
  }

  function pseudoMoves(state, r, c) {
    const b = state.board;
    const piece = b[r][c];
    if (!piece) return [];

    const color = colorOf(piece);
    const enemy = color === "w" ? "b" : "w";
    const moves = [];
    const type = piece.toLowerCase();

    const addStep = (rr, cc, extra) => {
      if (!inBounds(rr, cc)) return;
      const target = b[rr][cc];
      if (target && colorOf(target) === color) return;
      moves.push({
        from: [r, c],
        to: [rr, cc],
        piece,
        captured: target || null,
        ...(extra || {}),
      });
    };

    if (type === "p") {
      const dir = color === "w" ? -1 : 1;
      const startRow = color === "w" ? 6 : 1;
      const promoRow = color === "w" ? 0 : 7;
      const oneR = r + dir;

      if (inBounds(oneR, c) && !b[oneR][c]) {
        if (oneR === promoRow) {
          moves.push({ from: [r, c], to: [oneR, c], piece, captured: null, promotion: true });
        } else {
          moves.push({ from: [r, c], to: [oneR, c], piece, captured: null });
          const twoR = r + 2 * dir;
          if (r === startRow && inBounds(twoR, c) && !b[twoR][c]) {
            moves.push({ from: [r, c], to: [twoR, c], piece, captured: null, double: true });
          }
        }
      }

      for (const dc of [-1, 1]) {
        const cc = c + dc;
        if (!inBounds(oneR, cc)) continue;
        const target = b[oneR][cc];
        if (target && colorOf(target) === enemy) {
          if (oneR === promoRow) {
            moves.push({ from: [r, c], to: [oneR, cc], piece, captured: target, promotion: true });
          } else {
            moves.push({ from: [r, c], to: [oneR, cc], piece, captured: target });
          }
        } else if (!target && state.ep) {
          const epR = 8 - Number(state.ep[1]);
          const epC = FILES.indexOf(state.ep[0]);
          if (oneR === epR && cc === epC) {
            moves.push({
              from: [r, c],
              to: [oneR, cc],
              piece,
              captured: null,
              enPassant: true,
            });
          }
        }
      }
    } else if (type === "n") {
      const offsets = [
        [-2, -1], [-2, 1], [-1, -2], [-1, 2],
        [1, -2], [1, 2], [2, -1], [2, 1],
      ];
      for (const [dr, dc] of offsets) addStep(r + dr, c + dc);
    } else if (type === "b" || type === "r" || type === "q") {
      const dirs =
        type === "b"
          ? [[1, 1], [1, -1], [-1, 1], [-1, -1]]
          : type === "r"
            ? [[1, 0], [-1, 0], [0, 1], [0, -1]]
            : [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];

      for (const [dr, dc] of dirs) {
        let rr = r + dr;
        let cc = c + dc;
        while (inBounds(rr, cc)) {
          const target = b[rr][cc];
          if (target) {
            if (colorOf(target) === enemy) {
              moves.push({ from: [r, c], to: [rr, cc], piece, captured: target });
            }
            break;
          }
          moves.push({ from: [r, c], to: [rr, cc], piece, captured: null });
          rr += dr;
          cc += dc;
        }
      }
    } else if (type === "k") {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          addStep(r + dr, c + dc);
        }
      }

      // Рокировка
      const homeRow = color === "w" ? 7 : 0;
      const enemyColor = enemy;
      if (r === homeRow && c === 4 && !isSquareAttacked(state, r, c, enemyColor)) {
        const kingSide = color === "w" ? state.castling.K : state.castling.k;
        const queenSide = color === "w" ? state.castling.Q : state.castling.q;
        const rook = color === "w" ? "R" : "r";

        if (
          kingSide &&
          b[homeRow][7] === rook &&
          !b[homeRow][5] &&
          !b[homeRow][6] &&
          !isSquareAttacked(state, homeRow, 5, enemyColor) &&
          !isSquareAttacked(state, homeRow, 6, enemyColor)
        ) {
          moves.push({
            from: [r, c],
            to: [homeRow, 6],
            piece,
            captured: null,
            castle: "K",
          });
        }

        if (
          queenSide &&
          b[homeRow][0] === rook &&
          !b[homeRow][1] &&
          !b[homeRow][2] &&
          !b[homeRow][3] &&
          !isSquareAttacked(state, homeRow, 3, enemyColor) &&
          !isSquareAttacked(state, homeRow, 2, enemyColor)
        ) {
          moves.push({
            from: [r, c],
            to: [homeRow, 2],
            piece,
            captured: null,
            castle: "Q",
          });
        }
      }
    }

    return moves;
  }

  function applyMove(state, move, promotionPiece) {
    const s = cloneState(state);
    const [fr, fc] = move.from;
    const [tr, tc] = move.to;
    const piece = s.board[fr][fc];
    if (!piece) return s;

    const color = colorOf(piece);
    const captured = s.board[tr][tc];
    const promo = String(promotionPiece || "q").toLowerCase();

    s.board[fr][fc] = null;
    s.board[tr][tc] = piece;

    if (move.enPassant) {
      const captureRow = color === "w" ? tr + 1 : tr - 1;
      s.board[captureRow][tc] = null;
    }

    if (move.castle) {
      if (move.castle === "K") {
        s.board[tr][tc - 1] = s.board[tr][7];
        s.board[tr][7] = null;
      } else {
        s.board[tr][tc + 1] = s.board[tr][0];
        s.board[tr][0] = null;
      }
    }

    if (move.promotion) {
      s.board[tr][tc] = color === "w" ? promo.toUpperCase() : promo.toLowerCase();
    }

    const rights = s.castling;
    if (piece.toLowerCase() === "k") {
      if (color === "w") {
        rights.K = false;
        rights.Q = false;
      } else {
        rights.k = false;
        rights.q = false;
      }
    }
    if (piece === "R") {
      if (fr === 7 && fc === 7) rights.K = false;
      if (fr === 7 && fc === 0) rights.Q = false;
    }
    if (piece === "r") {
      if (fr === 0 && fc === 7) rights.k = false;
      if (fr === 0 && fc === 0) rights.q = false;
    }
    if (captured === "R") {
      if (tr === 7 && tc === 7) rights.K = false;
      if (tr === 7 && tc === 0) rights.Q = false;
    }
    if (captured === "r") {
      if (tr === 0 && tc === 7) rights.k = false;
      if (tr === 0 && tc === 0) rights.q = false;
    }

    s.ep = null;
    if (piece.toLowerCase() === "p" && Math.abs(tr - fr) === 2) {
      const epRow = (fr + tr) / 2;
      s.ep = FILES[fc] + (8 - epRow);
    }

    if (piece.toLowerCase() === "p" || captured || move.enPassant) s.halfmove = 0;
    else s.halfmove += 1;

    if (color === "b") s.fullmove += 1;
    s.turn = color === "w" ? "b" : "w";
    return s;
  }

  function getLegalMoves(state, color) {
    const side = color || state.turn;
    const moves = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = state.board[r][c];
        if (!piece || colorOf(piece) !== side) continue;
        for (const move of pseudoMoves(state, r, c)) {
          const next = applyMove(state, move);
          if (!inCheck(next, side)) moves.push(move);
        }
      }
    }
    return moves;
  }

  function insufficientMaterial(state) {
    let knights = 0;
    const bishopSquares = [];

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = state.board[r][c];
        if (!p) continue;
        const t = p.toLowerCase();
        if (t === "p" || t === "r" || t === "q") return false;
        if (t === "n") knights++;
        if (t === "b") bishopSquares.push((r + c) % 2);
      }
    }

    if (knights + bishopSquares.length <= 1) return true;
    if (knights === 0 && bishopSquares.length === 2 && bishopSquares[0] === bishopSquares[1]) {
      return true;
    }
    return false;
  }

  function getGameStatus(state) {
    const legalMoves = getLegalMoves(state, state.turn);
    const check = inCheck(state, state.turn);

    if (legalMoves.length === 0) {
      if (check) {
        return {
          over: true,
          type: "checkmate",
          winner: state.turn === "w" ? "b" : "w",
          check: true,
          legalMoves,
        };
      }
      return { over: true, type: "stalemate", check: false, legalMoves };
    }

    if (state.halfmove >= 100) {
      return { over: true, type: "draw", reason: "50-move", check, legalMoves };
    }
    if (insufficientMaterial(state)) {
      return { over: true, type: "draw", reason: "material", check, legalMoves };
    }

    return { over: false, check, legalMoves };
  }

  function squareName(pos) {
    return FILES[pos[1]] + (8 - pos[0]);
  }

  function toSAN(state, move, promotionPiece, legalMoves) {
    const [fr, fc] = move.from;
    const [tr, tc] = move.to;
    const piece = state.board[fr][fc];
    if (!piece) return "";

    const type = piece.toLowerCase();
    const color = colorOf(piece);
    const promo = (promotionPiece || "q").toLowerCase();
    let san = "";

    if (move.castle) {
      san = move.castle === "K" ? "0-0" : "0-0-0";
    } else if (type === "p") {
      if (move.captured || move.enPassant) san += FILES[fc] + "x";
      san += squareName([tr, tc]);
      if (move.promotion) san += "=" + PIECE_NAMES_RU[promo];
    } else {
      san += PIECE_NAMES_RU[type] || piece.toUpperCase();

      const all = legalMoves || getLegalMoves(state, color);
      const rivals = all.filter(
        (m) =>
          m !== move &&
          m.to[0] === tr &&
          m.to[1] === tc &&
          (m.from[0] !== fr || m.from[1] !== fc) &&
          colorOf(m.piece) === color &&
          m.piece.toLowerCase() === type,
      );

      if (rivals.length) {
        const sameFile = rivals.some((m) => m.from[1] === fc);
        const sameRank = rivals.some((m) => m.from[0] === fr);
        if (!sameFile) san += FILES[fc];
        else if (!sameRank) san += String(8 - fr);
        else san += FILES[fc] + String(8 - fr);
      }

      if (move.captured) san += "x";
      san += squareName([tr, tc]);
      if (move.promotion) san += "=" + PIECE_NAMES_RU[promo];
    }

    const next = applyMove(state, move, promo);
    if (inCheck(next, next.turn)) {
      const replies = getLegalMoves(next, next.turn);
      san += replies.length === 0 ? "#" : "+";
    }

    return san;
  }

  function perft(state, depth) {
    if (depth === 0) return 1;
    const moves = getLegalMoves(state, state.turn);
    let nodes = 0;
    for (const move of moves) {
      if (move.promotion) {
        // В perft превращение считается четырьмя разными ходами.
        for (const promo of ["q", "r", "b", "n"]) {
          nodes += depth === 1 ? 1 : perft(applyMove(state, move, promo), depth - 1);
        }
      } else {
        nodes += depth === 1 ? 1 : perft(applyMove(state, move), depth - 1);
      }
    }
    return nodes;
  }

  return {
    START_FEN,
    FILES,
    PIECE_NAMES_RU,
    inBounds,
    colorOf,
    parseFEN,
    cloneState,
    findKing,
    isSquareAttacked,
    inCheck,
    pseudoMoves,
    applyMove,
    getLegalMoves,
    insufficientMaterial,
    getGameStatus,
    squareName,
    toSAN,
    perft,
  };
});
