// Authentic Egyptian American Dominoes (الدومنة الأمريكاني — 71 pts)
// Shared rules, scoring, Bot AI, and 4-way cross layout engine.
//
// Rules:
// - 2–4 players, 28 tiles (0–6), ALWAYS 7 tiles per player.
// - Target score: 71 points (first to >= 71 wins immediately).
// - Opening: Round 1 = highest double; Round 2+ = previous round winner opens with ANY double
//   (if opener has no double, draw 2 once, else pass to next player).
// - Covering phase: All 4 sides (left, right, up, down) of the opening double MUST be covered
//   with matching tiles before extending any arm.
// - Live scoring: Once all 4 sides are covered, after every play sum the 4 open ends
//   (any double on an open tip counts BOTH halves, e.g. 5|5 = 10, while play continues in 1 direction).
//   If sum > 0 && sum % 5 === 0, player immediately scores (sum / 5) points!
// - Draw & Pass: Draw is ALWAYS 2 tiles at once (or 1 if only 1 left), max 1 draw per turn.
//   If still no valid move after drawing 2, pass turn.
// - Round end:
//   * Empty hand: winner gets NO bonus; each opponent loses round(handPips/5) if handPips >= 5 (min score 0).
//   * Blocked: player(s) with strictly highest hand pips lose round(handPips/5) if handPips >= 5 (min score 0).

export const AMERICAN_TARGET_SCORE = 71;

export function createEmptyAmBoard() {
  return {
    root: null, // { t: [d, d], id: number } — always a double
    arms: {
      left: [], // each { t: [outer, inner], id: number }
      right: [], // each { t: [inner, outer], id: number }
      up: [], // each { t: [outer, inner], id: number }
      down: [], // each { t: [inner, outer], id: number }
    },
    seq: 0,
    lastPlacedId: null,
  };
}

export function cloneAmBoard(b) {
  if (!b) return createEmptyAmBoard();
  return {
    root: b.root ? { t: [b.root.t[0], b.root.t[1]], id: b.root.id } : null,
    arms: {
      left: (b.arms?.left || []).map((x) => ({ t: [x.t[0], x.t[1]], id: x.id })),
      right: (b.arms?.right || []).map((x) => ({ t: [x.t[0], x.t[1]], id: x.id })),
      up: (b.arms?.up || []).map((x) => ({ t: [x.t[0], x.t[1]], id: x.id })),
      down: (b.arms?.down || []).map((x) => ({ t: [x.t[0], x.t[1]], id: x.id })),
    },
    seq: b.seq || 0,
    lastPlacedId: b.lastPlacedId ?? null,
  };
}

export function getCoveredSideCount(board) {
  if (!board?.root) return 0;
  let c = 0;
  if (board.arms.left.length > 0) c += 1;
  if (board.arms.right.length > 0) c += 1;
  if (board.arms.up.length > 0) c += 1;
  if (board.arms.down.length > 0) c += 1;
  return c;
}

export function isOpeningCovered(board) {
  return getCoveredSideCount(board) === 4;
}

export function getNextEmptyOpeningSide(board) {
  if (!board?.root) return 'left';
  for (const side of ['left', 'right', 'up', 'down']) {
    if (board.arms[side].length === 0) return side;
  }
  return null;
}

// Returns open playable ends:
// - If board is empty: null (opener must play a double)
// - While covering the opening double (< 4 sides covered): ONLY the uncovered sides (all matching root val)
// - Once all 4 sides are covered: { left, right, up, down } with each arm's outer pip value
export function getAmericanOpenEnds(board) {
  if (!board?.root) return null;
  const { root, arms } = board;
  const d = root.t[0];

  if (!isOpeningCovered(board)) {
    const ends = {};
    for (const side of ['left', 'right', 'up', 'down']) {
      if (arms[side].length === 0) ends[side] = d;
    }
    return ends;
  }

  return {
    left: arms.left[arms.left.length - 1].t[0],
    right: arms.right[arms.right.length - 1].t[1],
    up: arms.up[arms.up.length - 1].t[0],
    down: arms.down[arms.down.length - 1].t[1],
  };
}

// Sum of all 4 open ends (only active once all 4 sides of the opening double are covered).
// Doubles on an open tip count BOTH halves (v * 2).
export function computeAmericanPipSum(board) {
  if (!board?.root || !isOpeningCovered(board)) return 0;
  const { arms } = board;
  let sum = 0;

  const lTip = arms.left[arms.left.length - 1].t;
  sum += lTip[0] === lTip[1] ? lTip[0] * 2 : lTip[0];

  const rTip = arms.right[arms.right.length - 1].t;
  sum += rTip[0] === rTip[1] ? rTip[1] * 2 : rTip[1];

  const uTip = arms.up[arms.up.length - 1].t;
  sum += uTip[0] === uTip[1] ? uTip[0] * 2 : uTip[0];

  const dTip = arms.down[arms.down.length - 1].t;
  sum += dTip[0] === dTip[1] ? dTip[1] * 2 : dTip[1];

  return sum;
}

// Egyptian Americani deduction formula at round end:
// - If totalPips < 5 => 0 deduction
// - Otherwise round totalPips to nearest 5, then divide by 5 (which equals Math.round(totalPips / 5)).
export function computeHandDeduction(hand) {
  const totalPips = (hand || []).reduce((acc, [a, b]) => acc + a + b, 0);
  if (totalPips < 5) return 0;
  return Math.round(totalPips / 5);
}

// Valid playable sides for `tile`.
// When board is empty:
// - must be a double (`tile[0] === tile[1]`)
// - if `requiredDouble >= 0` (Round 1 highest double), must match that exact double!
export function getAmericanValidSides(tile, board, requiredDouble = -1) {
  if (!tile) return [];
  if (!board?.root) {
    if (tile[0] !== tile[1]) return [];
    if (requiredDouble >= 0 && tile[0] !== requiredDouble) return [];
    return ['left'];
  }

  const ends = getAmericanOpenEnds(board);
  if (!ends) return [];

  // During covering phase, all empty sides require root.t[0] and are equivalent — return next empty side
  if (!isOpeningCovered(board)) {
    const d = board.root.t[0];
    if (tile[0] === d || tile[1] === d) {
      const nextSide = getNextEmptyOpeningSide(board);
      return nextSide ? [nextSide] : [];
    }
    return [];
  }

  const valid = [];
  for (const side of ['left', 'right', 'up', 'down']) {
    if (ends[side] !== undefined && (tile[0] === ends[side] || tile[1] === ends[side])) {
      valid.push(side);
    }
  }
  return valid;
}

export function canPlayAmericanTile(tile, board, requiredDouble = -1) {
  return getAmericanValidSides(tile, board, requiredDouble).length > 0;
}

export function hasAnyAmericanMove(hand, board, requiredDouble = -1) {
  return (hand || []).some((t) => canPlayAmericanTile(t, board, requiredDouble));
}

// Applies a move onto a cloned American board.
// Returns { board, placedId, pipSum, pointsScored, coveredCount }
export function applyAmericanMove(prevBoard, tile, side, requiredDouble = -1) {
  const next = cloneAmBoard(prevBoard);
  const id = (next.seq || 0) + 1;
  next.seq = id;
  next.lastPlacedId = id;

  if (!next.root) {
    if (tile[0] !== tile[1]) return { error: 'must_open_with_double' };
    if (requiredDouble >= 0 && tile[0] !== requiredDouble) {
      return { error: 'must_open_with_highest_double' };
    }
    next.root = { t: [tile[0], tile[1]], id };
  } else {
    const covering = !isOpeningCovered(next);
    const chosenSide =
      covering && (!side || next.arms[side]?.length > 0)
        ? getNextEmptyOpeningSide(next)
        : side;

    const ends = getAmericanOpenEnds(next);
    const targetVal = ends?.[chosenSide];
    if (targetVal === undefined || (tile[0] !== targetVal && tile[1] !== targetVal)) {
      return { error: 'tile_does_not_fit' };
    }

    if (chosenSide === 'left') {
      const oriented = tile[1] === targetVal ? [tile[0], tile[1]] : [tile[1], tile[0]];
      next.arms.left.push({ t: oriented, id });
    } else if (chosenSide === 'right') {
      const oriented = tile[0] === targetVal ? [tile[0], tile[1]] : [tile[1], tile[0]];
      next.arms.right.push({ t: oriented, id });
    } else if (chosenSide === 'up') {
      const oriented = tile[1] === targetVal ? [tile[0], tile[1]] : [tile[1], tile[0]];
      next.arms.up.push({ t: oriented, id });
    } else if (chosenSide === 'down') {
      const oriented = tile[0] === targetVal ? [tile[0], tile[1]] : [tile[1], tile[0]];
      next.arms.down.push({ t: oriented, id });
    } else {
      return { error: 'invalid_side' };
    }
  }

  const coveredCount = getCoveredSideCount(next);
  const pipSum = coveredCount === 4 ? computeAmericanPipSum(next) : 0;
  // Egyptian Americani: sum / 5 points when multiple of 5!
  const pointsScored = pipSum > 0 && pipSum % 5 === 0 ? pipSum / 5 : 0;

  return { board: next, placedId: id, pipSum, pointsScored, coveredCount };
}

// Strategic Bot move picker for Egyptian Americani (Easy / Medium / Hard)
export function pickAmericanBotMove(hand, board, requiredDouble, difficulty) {
  const candidates = [];
  (hand || []).forEach((t, i) => {
    const sides = getAmericanValidSides(t, board, requiredDouble);
    sides.forEach((side) => {
      const sim = applyAmericanMove(board, t, side, requiredDouble);
      if (!sim.error) {
        candidates.push({
          t,
          i,
          side,
          pointsScored: sim.pointsScored,
          pipSum: sim.pipSum,
          nextBoard: sim.board,
        });
      }
    });
  });

  if (!candidates.length) return null;

  if (difficulty === 'easy') {
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  if (difficulty === 'medium') {
    candidates.sort((a, b) => {
      if (b.pointsScored !== a.pointsScored) return b.pointsScored - a.pointsScored;
      return b.t[0] + b.t[1] - (a.t[0] + a.t[1]);
    });
    return candidates[0];
  }

  // Hard: maximize live /5 points, dump heavy pips (to avoid end-of-round deduction), keep flexible ends
  const handCount = Array(7).fill(0);
  hand.forEach(([a, b]) => {
    handCount[a] += 1;
    if (a !== b) handCount[b] += 1;
  });

  let best = candidates[0];
  let bestScore = -Infinity;

  for (const cand of candidates) {
    const [a, b] = cand.t;
    const isDbl = a === b;
    const nextEnds = getAmericanOpenEnds(cand.nextBoard) || {};
    const endVals = Object.values(nextEnds);
    let flex = 0;
    for (const v of endVals) {
      const rem = handCount[v] - (v === a || v === b ? 1 : 0);
      if (rem > 0) flex += 3.0;
    }

    const score =
      cand.pointsScored * 14 +
      (a + b) * 0.95 +
      flex +
      (isDbl && board?.root ? 2.5 : 0);

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

// 4-way clockwise-pinwheel layout centered on the opening double (guaranteed collision-free)
export function computeAmericanLayout(board, W, H) {
  if (!board?.root || !W || !H) return null;

  const T = 26;
  const Ln = 52;
  const g = 3;

  const turnCW = (d) => ({ x: -d.y, y: d.x });

  const rootTile = board.root.t;
  const rootHalfW = T / 2; // root is always a double, oriented vertically (ang = pi/2)
  const rootHalfH = Ln / 2;

  const items = [
    {
      x: 0,
      y: 0,
      ang: Math.PI / 2,
      h: rootTile,
      id: board.root.id,
      isSpinner: true,
    },
  ];

  function walkArm(entries, startTip, startDir, orientInnerFirst, maxStraight) {
    let tip = { x: startTip.x, y: startTip.y };
    let dir = { x: startDir.x, y: startDir.y };
    let prevCenter = null;
    let prevDbl = false;
    let turned = false;
    let straightCount = 0;

    for (let idx = 0; idx < entries.length; idx++) {
      const entry = entries[idx];
      const raw = entry.t;
      const h = orientInnerFirst ? [raw[0], raw[1]] : [raw[1], raw[0]];
      const dbl = h[0] === h[1];
      const len = dbl ? T : Ln;

      let cx, cy, ang;

      if (!turned && straightCount >= maxStraight && prevCenter && !prevDbl && !dbl) {
        const cw = turnCW(dir);
        cx = prevCenter.x + dir.x * (Ln / 2 - T / 2) + cw.x * (T / 2 + g + Ln / 2);
        cy = prevCenter.y + dir.y * (Ln / 2 - T / 2) + cw.y * (T / 2 + g + Ln / 2);
        dir = cw;
        ang = Math.atan2(dir.y, dir.x);
        tip = { x: cx + dir.x * (Ln / 2 + g), y: cy + dir.y * (Ln / 2 + g) };
        turned = true;
      } else {
        cx = tip.x + dir.x * (len / 2);
        cy = tip.y + dir.y * (len / 2);
        ang = Math.atan2(dir.y, dir.x) + (dbl ? Math.PI / 2 : 0);
        tip = { x: tip.x + dir.x * (len + g), y: tip.y + dir.y * (len + g) };
        straightCount += 1;
      }

      items.push({ x: cx, y: cy, ang, h, id: entry.id, isSpinner: false });
      prevCenter = { x: cx, y: cy };
      prevDbl = dbl;
    }
  }

  walkArm(board.arms.right, { x: rootHalfW + g, y: 0 }, { x: 1, y: 0 }, true, 4);
  walkArm(board.arms.left, { x: -(rootHalfW + g), y: 0 }, { x: -1, y: 0 }, false, 4);
  walkArm(board.arms.up, { x: 0, y: -(rootHalfH + g) }, { x: 0, y: -1 }, false, 3);
  walkArm(board.arms.down, { x: 0, y: rootHalfH + g }, { x: 0, y: 1 }, true, 3);

  let x0 = 1e9,
    x1 = -1e9,
    y0 = 1e9,
    y1 = -1e9;
  items.forEach((i) => {
    x0 = Math.min(x0, i.x - 32);
    x1 = Math.max(x1, i.x + 32);
    y0 = Math.min(y0, i.y - 32);
    y1 = Math.max(y1, i.y + 32);
  });

  const sc = Math.min(1, (W - 16) / (x1 - x0), (H - 16) / (y1 - y0));
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;

  return {
    items,
    scale: sc,
    layerTransform: `translate(${W / 2}px,${H / 2}px) scale(${sc}) translate(${-cx}px,${-cy}px)`,
  };
}
