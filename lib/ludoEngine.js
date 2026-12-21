// 3shra Ludo Engine — Supports 2 to 8 Players!
// Adaptive flat-matte OLED board geometry:
//   2–4 players => Classic 4-Wing Cross (15x15 grid, 52 outer cells, 5 home cells + goal)
//   5–6 players => Radial 6-Wing Hex Star (66 outer cells, 4 home cells + goal)
//   7–8 players => Radial 8-Wing Octa Star (72 outer cells, 3 home cells + goal)

export const LUDO_PALETTE = [
  { id: 0, hex: '#F5F5F5', ink: '#000000', nameEn: 'White', nameAr: 'أبيض' },
  { id: 1, hex: '#D9776C', ink: '#080808', nameEn: 'Coral', nameAr: 'مرجاني' },
  { id: 2, hex: '#D6B87C', ink: '#080808', nameEn: 'Gold', nameAr: 'ذهبي' },
  { id: 3, hex: '#84B59F', ink: '#080808', nameEn: 'Sage', nameAr: 'نعناعي' },
  { id: 4, hex: '#7DA8C9', ink: '#080808', nameEn: 'Sky', nameAr: 'سماوي' },
  { id: 5, hex: '#B69FD6', ink: '#080808', nameEn: 'Lavender', nameAr: 'لافندر' },
  { id: 6, hex: '#D49BAE', ink: '#080808', nameEn: 'Rose', nameAr: 'وردي' },
  { id: 7, hex: '#92B4B8', ink: '#080808', nameEn: 'Silver', nameAr: 'فضي' },
];

export function getBoardSpec(playerCount) {
  const count = Math.min(8, Math.max(2, Number(playerCount) || 2));
  const wings = count <= 4 ? 4 : count <= 6 ? 6 : 8;
  const rows = wings === 4 ? 6 : wings === 6 ? 5 : 4;
  const cellsPerWing = 2 * rows + 1;
  const trackLen = wings * cellsPerWing;
  const lastOuterProgress = trackLen - 2; // lands on own wing's outer center tip
  const homeLen = rows - 1;
  const goalProgress = lastOuterProgress + homeLen + 1; // e.g. 50 + 5 + 1 = 56 for 4-wing

  // Map seat index (0 .. count-1) to physical wing index (0 .. wings-1)
  // For 2 players on 4-wing board, place opposite each other (wings 0 and 2) for fairness!
  const seatWings = [];
  if (count === 2) {
    seatWings.push(0, 2);
  } else {
    for (let s = 0; s < count; s++) seatWings.push(s);
  }

  // Safe outer track absolute indices: every wing's Start cell (rows + 2) and Star cell (rows - 3)
  const safeSet = new Set();
  const startByWing = [];
  const starByWing = [];
  for (let w = 0; w < wings; w++) {
    const base = w * cellsPerWing;
    const startAbs = (base + rows + 2) % trackLen;
    const starAbs = (base + Math.max(1, rows - 3)) % trackLen;
    startByWing.push(startAbs);
    starByWing.push(starAbs);
    safeSet.add(startAbs);
    safeSet.add(starAbs);
  }

  return {
    playerCount: count,
    wings,
    rows,
    cellsPerWing,
    trackLen,
    lastOuterProgress,
    homeLen,
    goalProgress,
    seatWings,
    startByWing,
    starByWing,
    safeSet,
  };
}

export function createInitialTokens(playerCount, mode = 'classic') {
  const count = Math.min(8, Math.max(2, Number(playerCount) || 2));
  const isQuick = mode === 'quick';
  // Quick mode starts with 1 token already deployed on Start square (progress = 0)
  return Array.from({ length: count }, () => (isQuick ? [0, -1, -1, -1] : [-1, -1, -1, -1]));
}

export function requiredGoalTokens(mode = 'classic') {
  return mode === 'quick' ? 2 : 4;
}

export function cloneTokens(tokens) {
  return (tokens || []).map((arr) => arr.slice());
}

export function getAbsTrackIndex(spec, seatIdx, progress) {
  if (progress < 0 || progress > spec.lastOuterProgress) return null;
  const wing = spec.seatWings[seatIdx] ?? seatIdx;
  const startAbs = spec.startByWing[wing];
  return (startAbs + progress) % spec.trackLen;
}

function countTokensAtAbs(spec, tokens, absIdx, onlySeat = null, excludeSeat = null) {
  let total = 0;
  for (let s = 0; s < tokens.length; s++) {
    if (onlySeat !== null && s !== onlySeat) continue;
    if (excludeSeat !== null && s === excludeSeat) continue;
    const arr = tokens[s] || [];
    for (let t = 0; t < arr.length; t++) {
      const p = arr[t];
      if (p >= 0 && p <= spec.lastOuterProgress) {
        if (getAbsTrackIndex(spec, s, p) === absIdx) total += 1;
      }
    }
  }
  return total;
}

// Check if an opponent has a 2+ token blockade on a non-safe square
function hasOpponentBlockade(spec, tokens, moverSeat, absIdx) {
  if (spec.safeSet.has(absIdx)) return false;
  for (let s = 0; s < tokens.length; s++) {
    if (s === moverSeat) continue;
    if (countTokensAtAbs(spec, tokens, absIdx, s, null) >= 2) return true;
  }
  return false;
}

export function getLegalLudoMoves(tokens, seatIdx, die, mode = 'classic') {
  if (!die || die < 1 || die > 6 || !tokens?.[seatIdx]) return [];
  const spec = getBoardSpec(tokens.length);
  const myTokens = tokens[seatIdx];
  const moves = [];

  for (let tIdx = 0; tIdx < myTokens.length; tIdx++) {
    const prog = myTokens[tIdx];
    if (prog >= spec.goalProgress) continue;

    // Exiting home yard requires a 6
    if (prog === -1) {
      if (die !== 6) continue;
      const startAbs = getAbsTrackIndex(spec, seatIdx, 0);
      if (hasOpponentBlockade(spec, tokens, seatIdx, startAbs)) continue;
      const willCapture =
        !spec.safeSet.has(startAbs) &&
        countTokensAtAbs(spec, tokens, startAbs, null, seatIdx) === 1;
      moves.push({
        tokenIdx: tIdx,
        from: -1,
        to: 0,
        captures: willCapture,
        reachesGoal: false,
      });
      continue;
    }

    const to = prog + die;
    if (to > spec.goalProgress) continue; // exact roll required for goal

    // Check path for opponent 2-token blockades along outer track steps
    let blocked = false;
    const maxOuterCheck = Math.min(to, spec.lastOuterProgress);
    for (let step = prog + 1; step <= maxOuterCheck; step++) {
      const stepAbs = getAbsTrackIndex(spec, seatIdx, step);
      if (stepAbs !== null && hasOpponentBlockade(spec, tokens, seatIdx, stepAbs)) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    let willCapture = false;
    if (to <= spec.lastOuterProgress) {
      const destAbs = getAbsTrackIndex(spec, seatIdx, to);
      if (!spec.safeSet.has(destAbs)) {
        const oppCount = countTokensAtAbs(spec, tokens, destAbs, null, seatIdx);
        if (oppCount >= 2) continue;
        if (oppCount === 1) willCapture = true;
      }
    }

    moves.push({
      tokenIdx: tIdx,
      from: prog,
      to,
      captures: willCapture,
      reachesGoal: to === spec.goalProgress,
    });
  }

  return moves;
}

export function applyLudoMove(tokens, seatIdx, tokenIdx, die, mode = 'classic') {
  const legal = getLegalLudoMoves(tokens, seatIdx, die, mode);
  const mv = legal.find((m) => m.tokenIdx === tokenIdx);
  if (!mv) return { error: 'illegal_move' };

  const spec = getBoardSpec(tokens.length);
  const next = cloneTokens(tokens);
  next[seatIdx][tokenIdx] = mv.to;

  const capturedList = [];
  if (mv.to <= spec.lastOuterProgress) {
    const destAbs = getAbsTrackIndex(spec, seatIdx, mv.to);
    if (!spec.safeSet.has(destAbs)) {
      for (let s = 0; s < next.length; s++) {
        if (s === seatIdx) continue;
        for (let t = 0; t < next[s].length; t++) {
          const p = next[s][t];
          if (p >= 0 && p <= spec.lastOuterProgress && getAbsTrackIndex(spec, s, p) === destAbs) {
            next[s][t] = -1;
            capturedList.push({ seatIdx: s, tokenIdx: t });
          }
        }
      }
    }
  }

  const needed = requiredGoalTokens(mode);
  const finishedCount = next[seatIdx].filter((p) => p >= spec.goalProgress).length;
  const won = finishedCount >= needed;
  const bonusTurn = !won && (die === 6 || capturedList.length > 0 || mv.reachesGoal);

  return {
    tokens: next,
    move: mv,
    captured: capturedList,
    bonusTurn,
    won,
  };
}

// Smart AI move selector for Easy / Medium / Hard across 2–8 players
export function pickBotLudoMove(tokens, seatIdx, die, difficulty = 'medium', mode = 'classic') {
  const legal = getLegalLudoMoves(tokens, seatIdx, die, mode);
  if (legal.length === 0) return null;
  if (legal.length === 1 || difficulty === 'easy') {
    if (difficulty === 'easy') {
      return legal[Math.floor(Math.random() * legal.length)];
    }
    return legal[0];
  }

  const spec = getBoardSpec(tokens.length);

  // Deduplicate identical progress tokens so we don't do redundant evaluations
  let best = legal[0];
  let bestScore = -Infinity;

  // Helper: count enemy tokens within 1..6 steps behind an outer track square
  const dangerAt = (absIdx) => {
    if (absIdx === null || spec.safeSet.has(absIdx)) return 0;
    let threats = 0;
    for (let dist = 1; dist <= 6; dist++) {
      const behindAbs = (absIdx - dist + spec.trackLen) % spec.trackLen;
      threats += countTokensAtAbs(spec, tokens, behindAbs, null, seatIdx);
    }
    return threats;
  };

  for (const mv of legal) {
    let score = 0;

    if (mv.captures) score += 120;
    if (mv.reachesGoal) score += 95;
    if (mv.from === -1 && mv.to === 0) score += 52; // deploying out of yard

    // Entering home stretch (completely immune to capture!)
    if (mv.from <= spec.lastOuterProgress && mv.to > spec.lastOuterProgress) {
      score += 65;
    }

    const fromAbs = mv.from >= 0 ? getAbsTrackIndex(spec, seatIdx, mv.from) : null;
    const toAbs = mv.to <= spec.lastOuterProgress ? getAbsTrackIndex(spec, seatIdx, mv.to) : null;

    if (toAbs !== null && spec.safeSet.has(toAbs)) {
      score += 34;
    }

    if (difficulty === 'hard') {
      // Escape threatened squares & avoid stepping right in front of opponents
      const dangerBefore = dangerAt(fromAbs);
      const dangerAfter = dangerAt(toAbs);
      score += (dangerBefore - dangerAfter) * 18;

      // Forming a 2-token blockade with own piece on non-safe square
      if (toAbs !== null && !spec.safeSet.has(toAbs)) {
        const ownThere = countTokensAtAbs(spec, tokens, toAbs, seatIdx, null);
        if (ownThere === 1) score += 22;
      }
    }

    // Prefer advancing lead token slightly
    score += (mv.to / spec.goalProgress) * 16;
    if (difficulty === 'medium') score += (Math.random() - 0.5) * 10;

    if (score > bestScore) {
      bestScore = score;
      best = mv;
    }
  }

  return best;
}

// ============================================================================
// PRECISION SVG BOARD GEOMETRY (600x600 viewBox for 4, 6, and 8 Wings!)
// ============================================================================

// Classic 15x15 4-Wing Cross coordinates (cell size = 40, viewBox 0..600)
const FOUR_WING_TRACK_RC = [
  // Wing 0 (Bottom arm: col 8 down 9..14, tip (14,7), col 6 up 14..9)
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7],
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  // Wing 1 (Left arm: row 8 left 5..0, tip (7,0), row 6 right 0..5)
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0],
  [6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  // Wing 2 (Top arm: col 6 up 5..0, tip (0,7), col 8 down 0..5)
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7],
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  // Wing 3 (Right arm: row 6 right 9..14, tip (7,14), row 8 left 14..9)
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14],
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
];

const FOUR_WING_HOME_RC = [
  [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]], // Wing 0 (Bottom -> Up)
  [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],     // Wing 1 (Left -> Right)
  [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],     // Wing 2 (Top -> Down)
  [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]], // Wing 3 (Right -> Left)
];

// Yard centers for 4-wing board: Wing 0 Bottom-Left, Wing 1 Top-Left, Wing 2 Top-Right, Wing 3 Bottom-Right
const FOUR_WING_YARDS = [
  { cx: 120, cy: 480, x: 14, y: 374, w: 212, h: 212 },
  { cx: 120, cy: 120, x: 14, y: 14, w: 212, h: 212 },
  { cx: 480, cy: 120, x: 374, y: 14, w: 212, h: 212 },
  { cx: 480, cy: 480, x: 374, y: 374, w: 212, h: 212 },
];

const FOUR_WING_GOAL_CENTERS = [
  { x: 300, y: 334 }, // Wing 0 bottom triangle
  { x: 266, y: 300 }, // Wing 1 left triangle
  { x: 300, y: 266 }, // Wing 2 top triangle
  { x: 334, y: 300 }, // Wing 3 right triangle
];

export function buildBoardGeometry(playerCount) {
  const spec = getBoardSpec(playerCount);
  const { wings, rows, cellsPerWing, seatWings, startByWing, starByWing } = spec;

  // Map wingIndex -> active seatIdx (or -1 if unused wing, e.g. 2p/3p/5p/7p)
  const seatByWing = Array(wings).fill(-1);
  seatWings.forEach((w, seatIdx) => {
    seatByWing[w] = seatIdx;
  });

  if (wings === 4) {
    const C = 40;
    const trackCells = FOUR_WING_TRACK_RC.map(([r, c], absIdx) => {
      const startWing = startByWing.indexOf(absIdx);
      const isStar = starByWing.includes(absIdx);
      return {
        absIdx,
        cx: c * C + C / 2,
        cy: r * C + C / 2,
        w: C - 2,
        h: C - 2,
        angleDeg: 0,
        startWing, // >= 0 if a wing's start cell
        seatIdx: startWing >= 0 ? seatByWing[startWing] : -1,
        isStar,
        isSafe: spec.safeSet.has(absIdx),
      };
    });

    const homeCells = FOUR_WING_HOME_RC.map((armCells, w) =>
      armCells.map(([r, c], stepIdx) => ({
        wing: w,
        seatIdx: seatByWing[w],
        stepIdx,
        cx: c * C + C / 2,
        cy: r * C + C / 2,
        w: C - 2,
        h: C - 2,
        angleDeg: 0,
      }))
    );

    const yards = FOUR_WING_YARDS.map((yd, w) => {
      const d = 34;
      const slots = [
        { x: yd.cx - d, y: yd.cy - d },
        { x: yd.cx + d, y: yd.cy - d },
        { x: yd.cx - d, y: yd.cy + d },
        { x: yd.cx + d, y: yd.cy + d },
      ];
      return {
        wing: w,
        seatIdx: seatByWing[w],
        cx: yd.cx,
        cy: yd.cy,
        boxSize: 184,
        angleDeg: 0,
        slots,
      };
    });

    const goalTriangles = [
      { wing: 0, seatIdx: seatByWing[0], points: '240,360 360,360 300,300', center: FOUR_WING_GOAL_CENTERS[0] },
      { wing: 1, seatIdx: seatByWing[1], points: '240,240 240,360 300,300', center: FOUR_WING_GOAL_CENTERS[1] },
      { wing: 2, seatIdx: seatByWing[2], points: '240,240 360,240 300,300', center: FOUR_WING_GOAL_CENTERS[2] },
      { wing: 3, seatIdx: seatByWing[3], points: '360,240 360,360 300,300', center: FOUR_WING_GOAL_CENTERS[3] },
    ];

    return {
      spec,
      viewBox: 600,
      tokenRadius: 12.5,
      seatByWing,
      trackCells,
      homeCells,
      yards,
      goalTriangles,
    };
  }

  // Radial 6-Wing Hex Star (5–6 players) & 8-Wing Octa Star (7–8 players)
  const CX = 300;
  const CY = 300;
  const isSix = wings === 6;
  const R_in = isSix ? 96 : 114;
  const cellH = isSix ? 31 : 30.5;
  const cellW = isSix ? 30 : 26.5;
  const yardRadius = isSix ? 226 : 244;
  const yardBox = isSix ? 68 : 56;
  const tokenRadius = isSix ? 10.5 : 9.4;

  const wingAngleRad = (w) => Math.PI / 2 + (w * 2 * Math.PI) / wings;

  const localToScreen = (w, rIdx, colOffset) => {
    const alpha = wingAngleRad(w);
    const ux = Math.cos(alpha);
    const uy = Math.sin(alpha);
    // Clockwise perpendicular in screen coords (+y down)
    const vx = -Math.sin(alpha);
    const vy = Math.cos(alpha);
    const radial = R_in + (rIdx + 0.5) * cellH;
    const lateral = colOffset * cellW;
    return {
      cx: CX + ux * radial + vx * lateral,
      cy: CY + uy * radial + vy * lateral,
      angleDeg: (alpha * 180) / Math.PI - 90,
    };
  };

  const trackCells = [];
  const homeCells = [];
  const yards = [];
  const goalTriangles = [];

  for (let w = 0; w < wings; w++) {
    const base = w * cellsPerWing;

    // 1. Counter-clockwise lane going OUTWARD (r = 0 .. rows-1, col = -1)
    for (let r = 0; r < rows; r++) {
      const absIdx = base + r;
      const pos = localToScreen(w, r, -1);
      const startWing = startByWing.indexOf(absIdx);
      const isStar = starByWing.includes(absIdx);
      trackCells.push({
        absIdx,
        ...pos,
        w: cellW - 2,
        h: cellH - 2,
        startWing,
        seatIdx: startWing >= 0 ? seatByWing[startWing] : -1,
        isStar,
        isSafe: spec.safeSet.has(absIdx),
      });
    }

    // 2. Outer center tip (r = rows-1, col = 0)
    {
      const absIdx = base + rows;
      const pos = localToScreen(w, rows - 1, 0);
      trackCells.push({
        absIdx,
        ...pos,
        w: cellW - 2,
        h: cellH - 2,
        startWing: -1,
        seatIdx: -1,
        isStar: false,
        isSafe: spec.safeSet.has(absIdx),
      });
    }

    // 3. Clockwise lane going INWARD (r = rows-1 .. 0, col = +1)
    for (let step = 0; step < rows; step++) {
      const r = rows - 1 - step;
      const absIdx = base + rows + 1 + step;
      const pos = localToScreen(w, r, 1);
      const startWing = startByWing.indexOf(absIdx);
      const isStar = starByWing.includes(absIdx);
      trackCells.push({
        absIdx,
        ...pos,
        w: cellW - 2,
        h: cellH - 2,
        startWing,
        seatIdx: startWing >= 0 ? seatByWing[startWing] : -1,
        isStar,
        isSafe: spec.safeSet.has(absIdx),
      });
    }

    // 4. Home Stretch (col = 0, r = rows-2 down to 0)
    const armHome = [];
    for (let stepIdx = 0; stepIdx < rows - 1; stepIdx++) {
      const r = rows - 2 - stepIdx;
      const pos = localToScreen(w, r, 0);
      armHome.push({
        wing: w,
        seatIdx: seatByWing[w],
        stepIdx,
        ...pos,
        w: cellW - 2,
        h: cellH - 2,
      });
    }
    homeCells.push(armHome);

    // 5. Home Yard nestled in the wedge clockwise of Wing w
    const wedgeAngle = wingAngleRad(w) + Math.PI / wings;
    const ycx = CX + Math.cos(wedgeAngle) * yardRadius;
    const ycy = CY + Math.sin(wedgeAngle) * yardRadius;
    const sd = isSix ? 15.5 : 13;
    const ux = Math.cos(wedgeAngle);
    const uy = Math.sin(wedgeAngle);
    const vx = -Math.sin(wedgeAngle);
    const vy = Math.cos(wedgeAngle);
    const mkSlot = (du, dv) => ({
      x: ycx + ux * du + vx * dv,
      y: ycy + uy * du + vy * dv,
    });
    yards.push({
      wing: w,
      seatIdx: seatByWing[w],
      cx: ycx,
      cy: ycy,
      boxSize: yardBox,
      angleDeg: (wedgeAngle * 180) / Math.PI - 90,
      slots: [mkSlot(-sd, -sd), mkSlot(sd, -sd), mkSlot(-sd, sd), mkSlot(sd, sd)],
    });

    // 6. Central Crown Goal Slice aligned with Wing w
    const a0 = wingAngleRad(w) - Math.PI / wings;
    const a1 = wingAngleRad(w) + Math.PI / wings;
    const rPoly = R_in - 3;
    const p0x = (CX + Math.cos(a0) * rPoly).toFixed(1);
    const p0y = (CY + Math.sin(a0) * rPoly).toFixed(1);
    const p1x = (CX + Math.cos(a1) * rPoly).toFixed(1);
    const p1y = (CY + Math.sin(a1) * rPoly).toFixed(1);
    const alpha = wingAngleRad(w);
    goalTriangles.push({
      wing: w,
      seatIdx: seatByWing[w],
      points: `${CX},${CY} ${p0x},${p0y} ${p1x},${p1y}`,
      center: {
        x: CX + Math.cos(alpha) * (rPoly * 0.56),
        y: CY + Math.sin(alpha) * (rPoly * 0.56),
      },
    });
  }

  return {
    spec,
    viewBox: 600,
    tokenRadius,
    seatByWing,
    trackCells,
    homeCells,
    yards,
    goalTriangles,
  };
}

// Compute exact (x, y) SVG coordinates of every token, automatically fanning out stacked tokens!
export function computeTokenPlacements(geom, tokens) {
  const { spec, trackCells, homeCells, yards, goalTriangles } = geom;
  const raw = [];

  for (let s = 0; s < tokens.length; s++) {
    const wing = spec.seatWings[s] ?? s;
    const arr = tokens[s] || [];
    for (let t = 0; t < arr.length; t++) {
      const prog = arr[t];
      let x = 300;
      let y = 300;
      let groupKey = '';

      if (prog === -1) {
        const slot = yards[wing]?.slots?.[t] || { x: 300, y: 300 };
        x = slot.x;
        y = slot.y;
        groupKey = `yard-${s}-${t}`;
      } else if (prog <= spec.lastOuterProgress) {
        const absIdx = getAbsTrackIndex(spec, s, prog);
        const cell = trackCells[absIdx] || { cx: 300, cy: 300 };
        x = cell.cx;
        y = cell.cy;
        groupKey = `track-${absIdx}`;
      } else if (prog < spec.goalProgress) {
        const hIdx = prog - (spec.lastOuterProgress + 1);
        const cell = homeCells[wing]?.[hIdx] || { cx: 300, cy: 300 };
        x = cell.cx;
        y = cell.cy;
        groupKey = `home-${wing}-${hIdx}`;
      } else {
        const gc = goalTriangles[wing]?.center || { x: 300, y: 300 };
        x = gc.x;
        y = gc.y;
        groupKey = `goal-${wing}`;
      }

      raw.push({ seatIdx: s, tokenIdx: t, wing, progress: prog, baseX: x, baseY: y, groupKey });
    }
  }

  // Group co-located tokens and spread them in a tight symmetric micro-cluster so none hide behind each other
  const groups = new Map();
  for (const item of raw) {
    if (!groups.has(item.groupKey)) groups.set(item.groupKey, []);
    groups.get(item.groupKey).push(item);
  }

  const out = [];
  for (const list of groups.values()) {
    const n = list.length;
    if (n === 1) {
      out.push({ ...list[0], x: list[0].baseX, y: list[0].baseY, stackSize: 1, stackPos: 0 });
    } else {
      const spread = Math.min(7.5, 4.2 + n * 1.1);
      list.forEach((item, idx) => {
        const ang = (idx * 2 * Math.PI) / n - Math.PI / 4;
        out.push({
          ...item,
          x: item.baseX + Math.cos(ang) * spread,
          y: item.baseY + Math.sin(ang) * spread,
          stackSize: n,
          stackPos: idx,
        });
      });
    }
  }

  return out;
}
