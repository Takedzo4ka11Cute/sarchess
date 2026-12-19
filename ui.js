(function () {
  "use strict";

  const C = window.ChessCore;
  const AI = window.ChessAI;
  if (!C || !AI) {
    console.error("Не удалось загрузить core.js или ai.js");
    return;
  }

  const GLYPHS = {
    K: "♚", Q: "♛", R: "♜", B: "♝", N: "♞", P: "♟",
    k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟",
  };
  const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const PIECE_NAMES = {
    p: "пешка", n: "конь", b: "слон", r: "ладья", q: "ферзь", k: "король",
  };
  const AI_COLOR = "b";

  const boardEl = document.getElementById("board");
  const statusEl = document.getElementById("status");
  const turnLabel = document.getElementById("turnLabel");
  const moveListEl = document.getElementById("moveList");
  const moveCountEl = document.getElementById("moveCount");
  const capturedByWhiteEl = document.getElementById("capturedByWhite");
  const capturedByBlackEl = document.getElementById("capturedByBlack");
  const materialAdvantageEl = document.getElementById("materialAdvantage");
  const newGameBtn = document.getElementById("newGame");
  const undoBtn = document.getElementById("undo");
  const flipBtn = document.getElementById("flip");
  const aiBtn = document.getElementById("toggleAI");
  const aiLevelBtn = document.getElementById("aiLevel");
  const verdictEl = document.getElementById("verdict");
  const promoModal = document.getElementById("promotionModal");
  const promoCancel = document.getElementById("promoCancel");
  const promoButtons = Array.from(document.querySelectorAll(".promo-btn"));

  const LEVEL_ORDER = ["weak", "medium", "strong"];
  const LEVEL_LABELS = {
    weak: "Сложность: слабая",
    medium: "Сложность: средняя",
    strong: "Сложность: сильная",
  };

  let state = C.parseFEN(C.START_FEN);
  let statusInfo = { over: false, check: false, legalMoves: [] };
  let legalMoves = [];
  let selected = null;
  let selectedMoves = [];
  let lastMove = null;
  let sanHistory = [];
  let verdicts = [];
  let captures = { w: [], b: [] };
  let undoStack = [];
  let boardFlipped = false;
  let aiEnabled = false;
  let aiThinking = false;
  let aiTimer = null;
  let pendingPromotion = null;
  let aiLevel = "medium";
  let analysisToken = 0;

  function refresh() {
    statusInfo = C.getGameStatus(state);
    legalMoves = statusInfo.legalMoves;
    renderBoard();
    renderStatus();
    renderCaptures();
    renderHistory();
  }

  function renderBoard() {
    const fragment = document.createDocumentFragment();
    const checkKing = statusInfo.check ? C.findKing(state, state.turn) : null;

    for (let displayRow = 0; displayRow < 8; displayRow++) {
      for (let displayCol = 0; displayCol < 8; displayCol++) {
        const r = boardFlipped ? 7 - displayRow : displayRow;
        const c = boardFlipped ? 7 - displayCol : displayCol;
        const piece = state.board[r][c];

        const square = document.createElement("button");
        square.type = "button";
        square.className = "square " + ((r + c) % 2 === 0 ? "light" : "dark");
        square.setAttribute("role", "gridcell");
        square.dataset.r = String(r);
        square.dataset.c = String(c);

        let label = C.FILES[c] + (8 - r);
        if (piece) {
          label += ", " + (C.colorOf(piece) === "w" ? "белая " : "чёрная ");
          label += PIECE_NAMES[piece.toLowerCase()];
        } else {
          label += ", пусто";
        }
        square.setAttribute("aria-label", label);

        if (selected && selected[0] === r && selected[1] === c) {
          square.classList.add("selected");
        }

        if (
          lastMove &&
          ((lastMove.from[0] === r && lastMove.from[1] === c) ||
            (lastMove.to[0] === r && lastMove.to[1] === c))
        ) {
          square.classList.add("last-move");
        }

        if (checkKing && checkKing[0] === r && checkKing[1] === c) {
          square.classList.add("in-check");
        }

        if (selected) {
          const target = selectedMoves.find((m) => m.to[0] === r && m.to[1] === c);
          if (target) {
            square.classList.add(
              target.captured || target.enPassant ? "capture-target" : "move-target",
            );
          }
        }

        if (piece) {
          const pieceEl = document.createElement("span");
          pieceEl.className = "piece " + (C.colorOf(piece) === "w" ? "white" : "black");
          pieceEl.textContent = GLYPHS[piece];
          square.appendChild(pieceEl);
        }

        if (displayCol === 0) {
          const rank = document.createElement("span");
          rank.className = "coord rank";
          rank.textContent = String(8 - r);
          square.appendChild(rank);
        }
        if (displayRow === 7) {
          const file = document.createElement("span");
          file.className = "coord file";
          file.textContent = C.FILES[c];
          square.appendChild(file);
        }

        square.addEventListener("click", () => onSquareClick(r, c));
        fragment.appendChild(square);
      }
    }

    boardEl.replaceChildren(fragment);
  }

  function statusMessage() {
    if (aiThinking) return "Компьютер думает…";

    if (statusInfo.over) {
      if (statusInfo.type === "checkmate") {
        return statusInfo.winner === "w" ? "Мат! Победа белых" : "Мат! Победа чёрных";
      }
      if (statusInfo.type === "stalemate") return "Пат — ничья";
      if (statusInfo.type === "draw") {
        if (statusInfo.reason === "50-move") return "Ничья: правило 50 ходов";
        if (statusInfo.reason === "material") return "Ничья: недостаточно материала";
        return "Ничья";
      }
    }

    const side = state.turn === "w" ? "белых" : "чёрных";
    return statusInfo.check ? "Шах! Ход " + side : "Ход " + side;
  }

  function renderStatus() {
    statusEl.replaceChildren();

    const dot = document.createElement("span");
    dot.className = "turn-dot " + (state.turn === "w" ? "white" : "black");
    if (statusInfo.check || statusInfo.over) dot.classList.add("alert");
    statusEl.appendChild(dot);

    const text = document.createElement("span");
    text.textContent = statusMessage();
    statusEl.appendChild(text);

    turnLabel.textContent = statusMessage();
  }

  function materialBalance() {
    let balance = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = state.board[r][c];
        if (!piece) continue;
        const value = PIECE_VALUES[piece.toLowerCase()];
        balance += C.colorOf(piece) === "w" ? value : -value;
      }
    }
    return balance;
  }

  function renderCapturePieces(list, colorClass) {
    const fragment = document.createDocumentFragment();
    const sorted = list
      .slice()
      .sort((a, b) => PIECE_VALUES[b.toLowerCase()] - PIECE_VALUES[a.toLowerCase()]);

    for (const piece of sorted) {
      const span = document.createElement("span");
      span.className = colorClass;
      span.textContent = GLYPHS[piece];
      fragment.appendChild(span);
    }
    return fragment;
  }

  function renderCaptures() {
    capturedByWhiteEl.replaceChildren(renderCapturePieces(captures.w, "black"));
    capturedByBlackEl.replaceChildren(renderCapturePieces(captures.b, "white"));

    const balance = materialBalance();
    if (balance > 0) materialAdvantageEl.textContent = "Перевес белых: +" + balance;
    else if (balance < 0) materialAdvantageEl.textContent = "Перевес чёрных: +" + -balance;
    else materialAdvantageEl.textContent = "";
  }

  function sanCell(index) {
    const span = document.createElement("span");
    span.className = "move-san";
    const san = sanHistory[index];
    if (san) span.textContent = san;

    const verdict = verdicts[index];
    if (san && verdict) {
      const badge = document.createElement("span");
      badge.className = "verdict-badge " + verdict.cls;
      badge.textContent = verdict.short;
      badge.title = verdict.label + (verdict.lossText ? " (" + verdict.lossText + ")" : "");
      span.appendChild(badge);
    }
    return span;
  }

  function renderHistory() {
    moveCountEl.textContent = String(Math.ceil(sanHistory.length / 2));

    if (sanHistory.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-history";
      empty.textContent = "Пока нет ходов";
      moveListEl.replaceChildren(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < sanHistory.length; i += 2) {
      const row = document.createElement("div");
      row.className = "move-row";
      if (i + 2 >= sanHistory.length) row.classList.add("current");

      const number = document.createElement("span");
      number.className = "move-no";
      number.textContent = i / 2 + 1 + ".";

      const white = sanCell(i);
      const black = sanCell(i + 1);

      row.append(number, white, black);
      fragment.appendChild(row);
    }

    moveListEl.replaceChildren(fragment);
    moveListEl.scrollTop = moveListEl.scrollHeight;
  }

  function renderVerdict(verdict) {
    verdictEl.replaceChildren();
    if (!verdict) {
      verdictEl.className = "verdict hidden";
      return;
    }

    verdictEl.className = "verdict " + verdict.cls;

    const symbol = document.createElement("span");
    symbol.className = "verdict-symbol";
    symbol.textContent = verdict.symbol;

    const label = document.createElement("span");
    label.textContent = verdict.label;

    verdictEl.append(symbol, label);

    if (verdict.lossText) {
      const loss = document.createElement("span");
      loss.className = "verdict-loss";
      loss.textContent = verdict.lossText;
      loss.title = "Потеря по сравнению с лучшим ходом (в пешках)";
      verdictEl.appendChild(loss);
    }
  }

  function scheduleAnalysis(stateBefore, move, promotionPiece, index) {
    const token = ++analysisToken;
    setTimeout(() => {
      if (token !== analysisToken) return;

      let verdict = null;
      try {
        verdict = AI.analyzeMove(stateBefore, move, promotionPiece);
      } catch (error) {
        console.error(error);
      }

      if (token !== analysisToken || !verdict || index >= verdicts.length) return;
      verdicts[index] = verdict;
      renderHistory();
      renderVerdict(verdict);
    }, 60);
  }

  function onSquareClick(r, c) {
    if (statusInfo.over || aiThinking || pendingPromotion) return;
    if (aiEnabled && state.turn === AI_COLOR) return;

    if (selected && selected[0] === r && selected[1] === c) {
      selected = null;
      selectedMoves = [];
      renderBoard();
      return;
    }

    if (selected) {
      const move = selectedMoves.find((m) => m.to[0] === r && m.to[1] === c);
      if (move) {
        if (move.promotion) {
          openPromotion(move);
          return;
        }
        performMove(move);
        return;
      }
    }

    const piece = state.board[r][c];
    if (piece && C.colorOf(piece) === state.turn) {
      selected = [r, c];
      selectedMoves = legalMoves.filter(
        (m) => m.from[0] === r && m.from[1] === c,
      );
      renderBoard();
      return;
    }

    if (selected) {
      selected = null;
      selectedMoves = [];
      renderBoard();
    }
  }

  function openPromotion(move) {
    pendingPromotion = move;
    const piece = state.board[move.from[0]][move.from[1]];
    const color = C.colorOf(piece);

    for (const button of promoButtons) {
      const type = button.dataset.piece;
      button.textContent = GLYPHS[color === "w" ? type.toUpperCase() : type];
      button.classList.toggle("white", color === "w");
      button.classList.toggle("black", color === "b");
    }

    promoModal.classList.remove("hidden");
    promoButtons[0].focus();
  }

  function closePromotion() {
    promoModal.classList.add("hidden");
    pendingPromotion = null;
  }

  function performMove(move, promotionPiece) {
    const stateBefore = state;
    const analysisIndex = sanHistory.length;

    const snapshot = {
      state: C.cloneState(state),
      lastMove,
      sanHistory: sanHistory.slice(),
      verdicts: verdicts.slice(),
      captures: { w: captures.w.slice(), b: captures.b.slice() },
    };
    undoStack.push(snapshot);

    const san = C.toSAN(state, move, promotionPiece, legalMoves);
    const moverColor = C.colorOf(move.piece);

    let capturedPiece = move.captured;
    if (move.enPassant) capturedPiece = moverColor === "w" ? "p" : "P";
    if (capturedPiece) captures[moverColor].push(capturedPiece);

    state = C.applyMove(state, move, promotionPiece);
    lastMove = move;
    sanHistory.push(san);
    verdicts.push(null);
    selected = null;
    selectedMoves = [];
    pendingPromotion = null;
    promoModal.classList.add("hidden");

    refresh();
    scheduleAnalysis(stateBefore, move, promotionPiece, analysisIndex);

    if (!statusInfo.over && aiEnabled && state.turn === AI_COLOR) {
      scheduleAI();
    }
  }

  function clearAITimer() {
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
    aiThinking = false;
  }

  function scheduleAI() {
    if (!aiEnabled || statusInfo.over || state.turn !== AI_COLOR || aiTimer) return;

    aiThinking = true;
    renderStatus();

    aiTimer = setTimeout(() => {
      aiTimer = null;

      if (!aiEnabled || statusInfo.over || state.turn !== AI_COLOR) {
        aiThinking = false;
        renderStatus();
        return;
      }

      let move = null;
      try {
        move = AI.findBestMove(state, aiLevel);
      } catch (error) {
        console.error(error);
      }

      aiThinking = false;

      if (move) {
        performMove(move);
      } else {
        refresh();
      }
    }, 280);
  }

  function restore(snapshot) {
    state = snapshot.state;
    lastMove = snapshot.lastMove;
    sanHistory = snapshot.sanHistory;
    verdicts = snapshot.verdicts ? snapshot.verdicts.slice() : [];
    captures = { w: snapshot.captures.w.slice(), b: snapshot.captures.b.slice() };
  }

  function undoMove() {
    clearAITimer();
    analysisToken++;
    if (undoStack.length === 0) {
      renderStatus();
      return;
    }

    let snapshot = undoStack.pop();
    restore(snapshot);

    if (aiEnabled && state.turn === AI_COLOR && undoStack.length > 0) {
      snapshot = undoStack.pop();
      restore(snapshot);
    }

    selected = null;
    selectedMoves = [];
    closePromotion();
    refresh();
    renderVerdict(verdicts.length ? verdicts[verdicts.length - 1] : null);
  }

  function newGame() {
    clearAITimer();
    analysisToken++;
    state = C.parseFEN(C.START_FEN);
    selected = null;
    selectedMoves = [];
    lastMove = null;
    sanHistory = [];
    verdicts = [];
    captures = { w: [], b: [] };
    undoStack = [];
    closePromotion();
    renderVerdict(null);
    refresh();
  }

  function flipBoard() {
    boardFlipped = !boardFlipped;
    renderBoard();
  }

  function toggleAI() {
    aiEnabled = !aiEnabled;
    aiBtn.textContent = aiEnabled ? "ИИ: вкл" : "ИИ: выкл";
    aiBtn.classList.toggle("active", aiEnabled);
    aiBtn.setAttribute("aria-pressed", String(aiEnabled));

    if (!aiEnabled) {
      clearAITimer();
      renderStatus();
    } else if (!statusInfo.over && state.turn === AI_COLOR) {
      scheduleAI();
    }
  }

  function updateLevelButton() {
    aiLevelBtn.textContent = LEVEL_LABELS[aiLevel];
  }

  function cycleLevel() {
    const index = LEVEL_ORDER.indexOf(aiLevel);
    aiLevel = LEVEL_ORDER[(index + 1) % LEVEL_ORDER.length];
    updateLevelButton();
  }

  newGameBtn.addEventListener("click", newGame);
  undoBtn.addEventListener("click", undoMove);
  flipBtn.addEventListener("click", flipBoard);
  aiBtn.addEventListener("click", toggleAI);
  aiLevelBtn.addEventListener("click", cycleLevel);

  for (const button of promoButtons) {
    button.addEventListener("click", () => {
      if (!pendingPromotion) return;
      const move = pendingPromotion;
      const piece = button.dataset.piece;
      closePromotion();
      performMove(move, piece);
    });
  }

  promoCancel.addEventListener("click", () => {
    closePromotion();
    renderBoard();
  });

  promoModal.addEventListener("click", (event) => {
    if (event.target === promoModal) {
      closePromotion();
      renderBoard();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && pendingPromotion) {
      closePromotion();
      renderBoard();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      undoMove();
    }
  });

  if (new URLSearchParams(window.location.search).has("debug")) {
    window.__chess = {
      setFen(fen) {
        clearAITimer();
        analysisToken++;
        state = C.parseFEN(fen);
        selected = null;
        selectedMoves = [];
        lastMove = null;
        sanHistory = [];
        verdicts = [];
        captures = { w: [], b: [] };
        undoStack = [];
        closePromotion();
        renderVerdict(null);
        refresh();
      },
      setLevel(level) {
        if (LEVEL_LABELS[level]) {
          aiLevel = level;
          updateLevelButton();
        }
      },
      getVerdicts() {
        return verdicts.map((v) => (v ? { cls: v.cls, label: v.label, loss: v.loss } : null));
      },
      getState() {
        return {
          turn: state.turn,
          board: state.board.map((row) => row.slice()),
          sanHistory: sanHistory.slice(),
          over: statusInfo.over,
          aiLevel,
        };
      },
    };
  }

  refresh();
})();
