// Shared rules, scoring, Bot AI, and 4-way cross layout engine
// for American Dominoes (All-Fives / 5s / الدومنة الأمريكاني).

export function createEmptyAmBoard() {
  return {
    root: null, // { t: [a, b], id: number }
    arms: {
      left: [], // each { t: [outer, inner], id: number }
      right: [], // each { t: [inner, outer], id: number }
      up: [], // each { t: [outer, inner], id: number }
      down: [], // each { t: [inner, outer], id: number }
    },
    spinner: null, // null | { side: 'root' | 'left' | 'right', index: number, val: number }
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
    spinner: b.spinner ? { ...b.spinner } : null,
    seq: b.seq || 0,
    lastPlacedId: b.lastPlacedId ?? null,
  };
}

export function isSpinnerUnlocked(board) {
  if (!board?.root || !board.spinner) return false;
  const { side, index } = board.spinner;
  const leftLen = board.arms.left.length;
  const rightLen = board.arms.right.length;
  if (side === 'root') {
    return leftLen > 0 && rightLen > 0;
  }
  if (side === 'left') {
    // Inner neighbor toward root exists; unlocked once an outer tile is played past it
    return leftLen > index + 1;
  }
  if (side === 'right') {
    return rightLen > index + 1;
  }
  return false;
}

// Returns open playable ends: { left: number, right: number, up?: number, down?: number } or null if empty
export function getAmericanOpenEnds(board) {
  if (!board?.root) return null;
  const { root, arms, spinner } = board;
  const leftVal = arms.left.length > 0 ? arms.left[arms.left.length - 1].t[0] : root.t[0];
  const rightVal = arms.right.length > 0 ? arms.right[arms.right.length - 1].t[1] : root.t[1];

  const ends = { left: leftVal, right: rightVal };

  if (isSpinnerUnlocked(board) && spinner) {
    ends.up = arms.up.length > 0 ? arms.up[arms.up.length - 1].t[0] : spinner.val;
    ends.down = arms.down.length > 0 ? arms.down[arms.down.length - 1].t[1] : spinner.val;
  }
  return ends;
}

// Authentic All-Fives open-end pip count
export function computeAmericanPipSum(board) {
  if (!board?.root) return 0;
  const { root, arms } = board;
  const leftLen = arms.left.length;
  const rightLen = arms.right.length;

  // Single tile on the board: counts both halves (double = 2*v, non-double = a+b)
  if (leftLen === 0 && rightLen === 0) {
    return root.t[0] + root.t[1];
  }

  let sum = 0;

  // Left end
  if (leftLen > 0) {
    const tip = arms.left[leftLen - 1].t;
    sum += tip[0] === tip[1] ? tip[0] * 2 : tip[0];
  } else {
    // Root's left side is still open while right has tiles
    sum += root.t[0] === root.t[1] ? root.t[0] * 2 : root.t[0];
  }

  // Right end
  if (rightLen > 0) {
    const tip = arms.right[rightLen - 1].t;
    sum += tip[0] === tip[1] ? tip[1] * 2 : tip[1];
  } else {
    // Root's right side is still open while left has tiles
    sum += root.t[0] === root.t[1] ? root.t[1] * 2 : root.t[1];
  }

  // Up & Down arms only count once at least 1 tile is played on that arm
  if (arms.up.length > 0) {
    const tip = arms.up[arms.up.length - 1].t;
    sum += tip[0] === tip[1] ? tip[0] * 2 : tip[0];
  }
  if (arms.down.length > 0) {
    const tip = arms.down[arms.down.length - 1].t;
    sum += tip[0] === tip[1] ? tip[1] * 2 : tip[1];
  }

  return sum;
}

export function roundToNearest5(pips) {
  if (!pips || pips <= 0) return 0;
  return Math.round(pips / 5) * 5;
}

export function getAmericanValidSides(tile, board, anyStart = true, startD = -1) {
  if (!board?.root) {
    if (!anyStart && startD >= 0) {
      return tile[0] === startD && tile[1] === startD ? ['left'] : [];
    }
    return ['left'];
  }
  const ends = getAmericanOpenEnds(board);
  if (!ends) return ['left'];
  const valid = [];
  for (const side of ['left', 'right', 'up', 'down']) {
    if (ends[side] !== undefined && (tile[0] === ends[side] || tile[1] === ends[side])) {
      valid.push(side);
    }
  }
  return valid;
}

export function canPlayAmericanTile(tile, board, anyStart = true, startD = -1) {
  return getAmericanValidSides(tile, board, anyStart, startD).length > 0;
}

export function hasAnyAmericanMove(hand, board, anyStart = true, startD = -1) {
  return (hand || []).some((t) => canPlayAmericanTile(t, board, anyStart, startD));
}

// Applies a move onto a cloned American board and returns { board, placedId, pipSum, pointsScored }
export function applyAmericanMove(prevBoard, tile, side) {
  const next = cloneAmBoard(prevBoard);
  const id = (next.seq || 0) + 1;
  next.seq = id;
  next.lastPlacedId = id;

  if (!next.root) {
    next.root = { t: [tile[0], tile[1]], id };
    if (tile[0] === tile[1]) {
      next.spinner = { side: 'root', index: 0, val: tile[0] };
    }
  } else {
    const ends = getAmericanOpenEnds(next);
    const targetVal = ends?.[side];
    if (targetVal === undefined || (tile[0] !== targetVal && tile[1] !== targetVal)) {
      return { error: 'tile_does_not_fit' };
    }
    const isDouble = tile[0] === tile[1];

    if (side === 'left') {
      const oriented = tile[1] === targetVal ? [tile[0], tile[1]] : [tile[1], tile[0]];
      next.arms.left.push({ t: oriented, id });
      if (!next.spinner && isDouble) {
        next.spinner = { side: 'left', index: next.arms.left.length - 1, val: tile[0] };
      }
    } else if (side === 'right') {
      const oriented = tile[0] === targetVal ? [tile[0], tile[1]] : [tile[1], tile[0]];
      next.arms.right.push({ t: oriented, id });
      if (!next.spinner && isDouble) {
        next.spinner = { side: 'right', index: next.arms.right.length - 1, val: tile[0] };
      }
    } else if (side === 'up') {
      const oriented = tile[1] === targetVal ? [tile[0], tile[1]] : [tile[1], tile[0]];
      next.arms.up.push({ t: oriented, id });
    } else if (side === 'down') {
      const oriented = tile[0] === targetVal ? [tile[0], tile[1]] : [tile[1], tile[0]];
      next.arms.down.push({ t: oriented, id });
    } else {
      return { error: 'invalid_side' };
    }
  }

  const pipSum = computeAmericanPipSum(next);
  const pointsScored = pipSum > 0 && pipSum % 5 === 0 ? pipSum : 0;

  return { board: next, placedId: id, pipSum, pointsScored };
}

// Strategic Bot move picker for American Dominoes (Easy / Medium / Hard)
export function pickAmericanBotMove(hand, board, anyStart, startD, difficulty) {
  const candidates = [];
  (hand || []).forEach((t, i) => {
    const sides = getAmericanValidSides(t, board, anyStart, startD);
    sides.forEach((side) => {
      const sim = applyAmericanMove(board, t, side);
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

  // Hard: prioritize immediate multiples of 5, heavy pips, flexibility & spinner control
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
      if (rem > 0) flex += 3.5;
    }

    const score =
      cand.pointsScored * 4.5 +
      (a + b) * 0.85 +
      flex +
      (isDbl ? 3 : 0) +
      (cand.pointsScored === 0 && cand.pipSum % 5 === 1 ? -1.5 : 0);

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

// 4-way clockwise-pinwheel layout for American Dominoes (guaranteed collision-free)
export function computeAmericanLayout(board, W, H) {
  if (!board?.root || !W || !H) return null;

  const T = 26;
  const Ln = 52;
  const g = 3;

  const turnCW = (d) => ({ x: -d.y, y: d.x });
  const turnCCW = (d) => ({ x: d.y, y: -d.x });

  const rootTile = board.root.t;
  const rootDbl = rootTile[0] === rootTile[1];
  const rootHalfW = (rootDbl ? T : Ln) / 2;

  const items = [
    {
      x: 0,
      y: 0,
      ang: rootDbl ? Math.PI / 2 : 0,
      h: rootTile,
      id: board.root.id,
      isSpinner: board.spinner?.side === 'root',
    },
  ];

  let spinnerPos =
    board.spinner?.side === 'root'
      ? { x: 0, y: 0, dir: { x: 1, y: 0 } }
      : null;

  function walkArm(entries, startTip, startDir, orientInnerFirst, maxStraight, armSide) {
    let tip = { x: startTip.x, y: startTip.y };
    let dir = { x: startDir.x, y: startDir.y };
    let prevCenter = null;
    let prevDbl = false;
    let turned = false;
    let straightCount = 0;

    for (let idx = 0; idx < entries.length; idx++) {
      const entry = entries[idx];
      const raw = entry.t;
      // Normalize to [inner, outer] so Math.atan2(dir.y, dir.x) always points inner->outer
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

      const isSpin =
        board.spinner && board.spinner.side === armSide && board.spinner.index === idx;
      if (isSpin) {
        spinnerPos = { x: cx, y: cy, dir: { x: dir.x, y: dir.y } };
      }

      items.push({ x: cx, y: cy, ang, h, id: entry.id, isSpinner: Boolean(isSpin) });
      prevCenter = { x: cx, y: cy };
      prevDbl = dbl;
    }
  }

  // Right arm: stored [inner, outer] -> orientInnerFirst = true, grows (+1, 0)
  walkArm(
    board.arms.right,
    { x: rootHalfW + g, y: 0 },
    { x: 1, y: 0 },
    true,
    4,
    'right'
  );

  // Left arm: stored [outer, inner] -> orientInnerFirst = false, grows (-1, 0)
  walkArm(
    board.arms.left,
    { x: -(rootHalfW + g), y: 0 },
    { x: -1, y: 0 },
    false,
    4,
    'left'
  );

  // Up & Down arms branch perpendicularly from the spinner
  if (spinnerPos) {
    // Spinner is perpendicular to spinnerPos.dir, so its long ends (distance Ln/2) lie along CCW (up) & CW (down)
    // When spinnerPos.dir is (1, 0): CCW is (0, -1) UP, CW is (0, 1) DOWN.
    // When spinnerPos.dir is (-1, 0): we still want 'up' visually UP (0, -1) and 'down' visually DOWN (0, 1)!
    const baseDir =
      spinnerPos.dir.x < 0 ? { x: -spinnerPos.dir.x, y: -spinnerPos.dir.y } : spinnerPos.dir;
    const upDir = turnCCW(baseDir);
    const downDir = turnCW(baseDir);

    // Up arm: stored [outer, inner] -> orientInnerFirst = false
    walkArm(
      board.arms.up,
      {
        x: spinnerPos.x + upDir.x * (Ln / 2 + g),
        y: spinnerPos.y + upDir.y * (Ln / 2 + g),
      },
      upDir,
      false,
      3,
      'up'
    );

    // Down arm: stored [inner, outer] -> orientInnerFirst = true
    walkArm(
      board.arms.down,
      {
        x: spinnerPos.x + downDir.x * (Ln / 2 + g),
        y: spinnerPos.y + downDir.y * (Ln / 2 + g),
      },
      downDir,
      true,
      3,
      'down'
    );
  }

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
