'use strict';

// Pure deterministic puzzle engine for One-Stroke Path (zero DOM dependencies).
// Generates 100% solvable Hamiltonian-path grid puzzles via backbite Markov chain
// followed by endpoint trimming to create balanced, aesthetic stone obstacles.
(function (root) {
  const DAILY_SIZES = Object.freeze([4, 5, 6]);
  const WALL_RANGES = Object.freeze({
    4: [1, 3],
    5: [2, 5],
    6: [4, 8]
  });

  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function getLocalDateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function shiftDateKey(dateKey, deltaDays) {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + deltaDays);
    return getLocalDateKey(dt);
  }

  function normalizeSize(size) {
    const n = Number(size);
    return DAILY_SIZES.includes(n) ? n : 4;
  }

  function neighborsOf(idx, size) {
    const r = Math.floor(idx / size);
    const c = idx % size;
    const out = [];
    if (r > 0) out.push(idx - size);
    if (r < size - 1) out.push(idx + size);
    if (c > 0) out.push(idx - 1);
    if (c < size - 1) out.push(idx + 1);
    return out;
  }

  function areAdjacent(a, b, size) {
    const ar = Math.floor(a / size), ac = a % size;
    const br = Math.floor(b / size), bc = b % size;
    return Math.abs(ar - br) + Math.abs(ac - bc) === 1;
  }

  function buildSnakePath(size) {
    const path = [];
    for (let r = 0; r < size; r++) {
      if (r % 2 === 0) {
        for (let c = 0; c < size; c++) path.push(r * size + c);
      } else {
        for (let c = size - 1; c >= 0; c--) path.push(r * size + c);
      }
    }
    return path;
  }

  function reverseSlice(arr, start, end) {
    let i = start, j = end;
    while (i < j) {
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
      i++;
      j--;
    }
  }

  function backbiteHamiltonian(size, rng, steps) {
    const path = buildSnakePath(size);
    const n = path.length;
    const pos = new Int16Array(n);
    for (let i = 0; i < n; i++) pos[path[i]] = i;

    for (let s = 0; s < steps; s++) {
      const atHead = rng() < 0.5;
      const endCell = atHead ? path[0] : path[n - 1];
      const adjacentOnPath = atHead ? path[1] : path[n - 2];
      const nbs = neighborsOf(endCell, size);
      const candidates = [];
      for (let i = 0; i < nbs.length; i++) {
        if (nbs[i] !== adjacentOnPath) candidates.push(nbs[i]);
      }
      if (!candidates.length) continue;
      const target = candidates[Math.floor(rng() * candidates.length)];
      const idx = pos[target];
      if (atHead) {
        reverseSlice(path, 0, idx - 1);
        for (let i = 0; i < idx; i++) pos[path[i]] = i;
      } else {
        reverseSlice(path, idx + 1, n - 1);
        for (let i = idx + 1; i < n; i++) pos[path[i]] = i;
      }
    }
    if (rng() < 0.5) path.reverse();
    return path;
  }

  function countTurns(path, size) {
    let turns = 0;
    for (let i = 2; i < path.length; i++) {
      const dr1 = Math.floor(path[i - 1] / size) - Math.floor(path[i - 2] / size);
      const dc1 = (path[i - 1] % size) - (path[i - 2] % size);
      const dr2 = Math.floor(path[i] / size) - Math.floor(path[i - 1] / size);
      const dc2 = (path[i] % size) - (path[i - 1] % size);
      if (dr1 !== dr2 || dc1 !== dc2) turns++;
    }
    return turns;
  }

  function scoreCandidate(size, solution, wallsSet) {
    const turns = countTurns(solution, size);
    const turnRatio = turns / Math.max(1, solution.length - 2);
    let innerWalls = 0;
    for (const w of wallsSet) {
      const r = Math.floor(w / size), c = w % size;
      if (r > 0 && r < size - 1 && c > 0 && c < size - 1) innerWalls++;
    }
    let degreeSum = 0;
    let corridorCount = 0;
    for (const cell of solution) {
      const nbs = neighborsOf(cell, size);
      let d = 0;
      for (const nb of nbs) if (!wallsSet.has(nb)) d++;
      degreeSum += d;
      if (d <= 2) corridorCount++;
    }
    const avgDegree = degreeSum / solution.length;
    const corridorRatio = corridorCount / solution.length;

    // Penalize wide-open 2x2 wall-free blocks that make snake-filling trivial.
    let open2x2 = 0;
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const a = r * size + c;
        if (!wallsSet.has(a) && !wallsSet.has(a + 1) && !wallsSet.has(a + size) && !wallsSet.has(a + size + 1)) {
          open2x2++;
        }
      }
    }
    const openRatio = open2x2 / Math.max(1, (size - 1) * (size - 1));

    // Prefer winding paths, forced degree-2 corridors, interior walls, and tighter branching.
    return turnRatio * 2.4 + corridorRatio * 2.1 + Math.min(innerWalls, 4) * 0.55 - avgDegree * 0.45 - openRatio * 1.4;
  }

  function validatePuzzle(puzzle) {
    if (!puzzle || !DAILY_SIZES.includes(puzzle.size)) return false;
    const { size, walls, start, solution } = puzzle;
    const total = size * size;
    const wallSet = new Set(walls);
    if (wallSet.size !== walls.length) return false;
    for (const w of wallSet) {
      if (!Number.isInteger(w) || w < 0 || w >= total) return false;
    }
    const walkableCount = total - wallSet.size;
    if (walkableCount < 6 || solution.length !== walkableCount) return false;
    if (solution[0] !== start || wallSet.has(start)) return false;
    const seen = new Set();
    for (let i = 0; i < solution.length; i++) {
      const cell = solution[i];
      if (!Number.isInteger(cell) || cell < 0 || cell >= total) return false;
      if (wallSet.has(cell) || seen.has(cell)) return false;
      seen.add(cell);
      if (i > 0 && !areAdjacent(solution[i - 1], cell, size)) return false;
    }
    return true;
  }

  function generatePuzzle(sizeInput, seedKey) {
    const size = normalizeSize(sizeInput);
    const seedStr = String(seedKey || `default:${size}`);
    const rng = mulberry32(hashString(`one-stroke:v1:${size}:${seedStr}`));
    const [minWalls, maxWalls] = WALL_RANGES[size];
    const total = size * size;
    const steps = total * 22;

    let best = null;
    let bestScore = -Infinity;

    for (let attempt = 0; attempt < 12; attempt++) {
      const fullPath = backbiteHamiltonian(size, rng, steps);
      const wallTarget = minWalls + Math.floor(rng() * (maxWalls - minWalls + 1));
      const headCut = Math.floor(rng() * (wallTarget + 1));
      const tailCut = wallTarget - headCut;
      const solution = fullPath.slice(headCut, fullPath.length - tailCut);
      const walls = [];
      for (let i = 0; i < headCut; i++) walls.push(fullPath[i]);
      for (let i = fullPath.length - tailCut; i < fullPath.length; i++) walls.push(fullPath[i]);
      walls.sort((a, b) => a - b);
      const wallSet = new Set(walls);
      const score = scoreCandidate(size, solution, wallSet);
      if (score > bestScore) {
        bestScore = score;
        best = {
          size,
          seed: seedStr,
          walls,
          start: solution[0],
          walkable: solution.length,
          turns: countTurns(solution, size),
          solution
        };
      }
    }

    if (!validatePuzzle(best)) {
      const fallbackPath = buildSnakePath(size);
      const solution = fallbackPath.slice(0, fallbackPath.length - minWalls);
      const walls = fallbackPath.slice(fallbackPath.length - minWalls).sort((a, b) => a - b);
      best = {
        size,
        seed: seedStr,
        walls,
        start: solution[0],
        walkable: solution.length,
        turns: countTurns(solution, size),
        solution
      };
    }
    return best;
  }

  function getDailyPuzzle(dateKey, index) {
    const idx = Math.max(0, Math.min(DAILY_SIZES.length - 1, Number(index) || 0));
    const size = DAILY_SIZES[idx];
    const seed = `daily:${dateKey}:${idx + 1}`;
    return {
      ...generatePuzzle(size, seed),
      mode: 'daily',
      dateKey,
      dailyIndex: idx
    };
  }

  function getEndlessPuzzle(size, seed) {
    const cleanSize = normalizeSize(size);
    const cleanSeed = normalizeSeed(seed);
    return {
      ...generatePuzzle(cleanSize, `endless:${cleanSize}:${cleanSeed}`),
      mode: 'endless',
      seedCode: cleanSeed
    };
  }

  function normalizeSeed(seed) {
    const cleaned = String(seed || '')
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 12);
    return cleaned || 'A101';
  }

  function randomSeedCode(rng = Math.random) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) {
      out += alphabet[Math.floor(rng() * alphabet.length)];
    }
    return out;
  }

  // Solve from the current prefix so Hint works even on alternate valid paths,
  // and cleanly tells the player how many steps to backtrack if stuck in a dead end.
  function findCompletionFrom(puzzle, currentPath, nodeBudget = 50000) {
    const { size, walls, walkable, solution } = puzzle;
    if (!currentPath.length) return { status: 'solved', path: solution.slice(), backtrackTo: 0 };

    // Fast path: matches the canonical solution prefix.
    let matchesCanonical = currentPath.length <= solution.length;
    if (matchesCanonical) {
      for (let i = 0; i < currentPath.length; i++) {
        if (currentPath[i] !== solution[i]) {
          matchesCanonical = false;
          break;
        }
      }
      if (matchesCanonical) {
        return { status: 'ok', path: solution.slice(), backtrackTo: currentPath.length - 1 };
      }
    }

    const total = size * size;
    const blocked = new Uint8Array(total);
    for (const w of walls) blocked[w] = 1;
    const targetLen = walkable;

    function solvePrefix(prefix, budget) {
      // Fast check against canonical solution prefix.
      if (prefix.length <= solution.length) {
        let same = true;
        for (let i = 0; i < prefix.length; i++) {
          if (prefix[i] !== solution[i]) { same = false; break; }
        }
        if (same) return { status: 'ok', path: solution.slice() };
      }

      const visited = new Uint8Array(blocked);
      for (const c of prefix) visited[c] = 1;
      const work = prefix.slice();
      let visitedCount = prefix.length;
      let nodes = 0;
      let exhausted = false;

      function degree(cell) {
        let d = 0;
        const nbs = neighborsOf(cell, size);
        for (let i = 0; i < nbs.length; i++) {
          if (!visited[nbs[i]]) d++;
        }
        return d;
      }

      function isRemainingConnected(fromCell) {
        const need = targetLen - visitedCount;
        if (need <= 1) return true;
        const seen = new Uint8Array(total);
        const queue = new Int16Array(total);
        let head = 0, tail = 0;
        queue[tail++] = fromCell;
        seen[fromCell] = 1;
        let reached = 0;
        while (head < tail) {
          const cur = queue[head++];
          const nbs = neighborsOf(cur, size);
          for (let i = 0; i < nbs.length; i++) {
            const nb = nbs[i];
            if (!visited[nb] && !seen[nb]) {
              seen[nb] = 1;
              queue[tail++] = nb;
              reached++;
            }
          }
        }
        return reached === need;
      }

      function dfs(cell) {
        if (visitedCount === targetLen) return true;
        if (++nodes > budget) {
          exhausted = true;
          return false;
        }
        if (!isRemainingConnected(cell)) return false;

        const nbs = neighborsOf(cell, size).filter(nb => !visited[nb]);
        if (!nbs.length) return false;
        nbs.sort((a, b) => degree(a) - degree(b));

        for (let i = 0; i < nbs.length; i++) {
          const nb = nbs[i];
          visited[nb] = 1;
          visitedCount++;
          work.push(nb);
          if (dfs(nb)) return true;
          work.pop();
          visitedCount--;
          visited[nb] = 0;
          if (exhausted) return false;
        }
        return false;
      }

      if (visitedCount === targetLen) return { status: 'solved', path: work };
      if (dfs(prefix[prefix.length - 1])) return { status: 'ok', path: work };
      return { status: exhausted ? 'unknown' : 'deadend', path: null };
    }

    const mainRes = solvePrefix(currentPath, nodeBudget);
    if (mainRes.status === 'solved') {
      return { status: 'solved', path: mainRes.path, backtrackTo: mainRes.path.length - 1 };
    }
    if (mainRes.status === 'ok') {
      return { status: 'ok', path: mainRes.path, backtrackTo: currentPath.length - 1 };
    }

    // Walk back along currentPath to find the deepest prefix that is genuinely solvable
    // (works for alternate valid routes too, not just the canonical solution prefix).
    const subBudget = Math.max(1500, Math.min(4000, Math.floor(nodeBudget / 6)));
    let bestBacktrack = -1;
    for (let k = currentPath.length - 1; k >= 1; k--) {
      const check = solvePrefix(currentPath.slice(0, k), subBudget);
      if (check.status === 'ok' || check.status === 'solved') {
        bestBacktrack = k - 1;
        break;
      }
    }

    if (mainRes.status === 'unknown') {
      const fallbackIdx = bestBacktrack >= 0
        ? bestBacktrack
        : Math.max(0, currentPath.length - 2);
      return { status: 'unknown', path: solution.slice(), backtrackTo: fallbackIdx };
    }

    return { status: 'deadend', path: null, backtrackTo: bestBacktrack >= 0 ? bestBacktrack : 0 };
  }

  // Computes step interpolation between two cells when dragging fast diagonally/across cells.
  function gridStepBetween(prevIdx, nextIdx, size) {
    if (prevIdx === nextIdx) return [];
    const pr = Math.floor(prevIdx / size), pc = prevIdx % size;
    const nr = Math.floor(nextIdx / size), nc = nextIdx % size;
    const dr = nr - pr;
    const dc = nc - pc;
    if (Math.abs(dr) + Math.abs(dc) === 1) return [nextIdx];
    const steps = [];
    let r = pr, c = pc;
    while (r !== nr || c !== nc) {
      if (Math.abs(nr - r) >= Math.abs(nc - c) && r !== nr) {
        r += Math.sign(nr - r);
      } else if (c !== nc) {
        c += Math.sign(nc - c);
      } else {
        r += Math.sign(nr - r);
      }
      steps.push(r * size + c);
    }
    return steps;
  }

  function computeDailyStreak(dailyMap, todayKey) {
    const isAllClear = key => {
      const rec = dailyMap?.[key];
      return Array.isArray(rec?.cleared) &&
        rec.cleared.length === DAILY_SIZES.length &&
        rec.cleared.every(Boolean);
    };
    let streak = 0;
    let cursor = isAllClear(todayKey) ? todayKey : shiftDateKey(todayKey, -1);
    for (let guard = 0; guard < 3650; guard++) {
      if (!isAllClear(cursor)) break;
      streak++;
      cursor = shiftDateKey(cursor, -1);
    }
    return streak;
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const rem = String(s % 60).padStart(2, '0');
    return `${m}:${rem}`;
  }

  function formatShareText({ mode, dateKey, dailyCleared, dailyStats, streak, puzzle, elapsedSec, backtracks, url }) {
    const baseUrl = url || 'https://peterkuo.github.io/one-stroke/';
    if (mode === 'daily') {
      const count = DAILY_SIZES.reduce((sum, _, i) => sum + (dailyCleared?.[i] ? 1 : 0), 0);
      const lines = [
        `One-Stroke Path · ${dateKey}`,
        `Daily ${count}/3 · Streak ${streak}`
      ];
      for (let i = 0; i < DAILY_SIZES.length; i++) {
        const size = DAILY_SIZES[i];
        const done = Boolean(dailyCleared?.[i]);
        const stat = dailyStats?.[i];
        const mark = done ? '■' : '□';
        const detail = done && stat ? `  ${formatDuration(stat.seconds)} · ↩${stat.backtracks}` : '';
        lines.push(`${i + 1}  ${size}×${size}  ${mark}${detail}`);
      }
      lines.push(baseUrl);
      return lines.join('\n');
    }
    const cleanUrl = baseUrl.split('#')[0] + `#mode=endless&size=${puzzle.size}&seed=${encodeURIComponent(puzzle.seedCode || '')}`;
    const lines = [
      `One-Stroke Path · Endless ${puzzle.size}×${puzzle.size}`,
      `Seed ${puzzle.seedCode || ''} · ${formatDuration(elapsedSec)} · ↩${backtracks || 0}`,
      cleanUrl
    ];
    return lines.join('\n');
  }

  function parseHashParams(hash) {
    const raw = String(hash || '').replace(/^#/, '');
    if (!raw) return null;
    const params = new URLSearchParams(raw);
    const mode = params.get('mode');
    if (mode === 'daily') return { mode: 'daily' };
    if (mode === 'endless') {
      const size = normalizeSize(params.get('size'));
      const rawSeed = params.get('seed');
      return {
        mode: 'endless',
        size,
        seed: rawSeed ? normalizeSeed(rawSeed) : null
      };
    }
    return null;
  }

  function parseSeedInput(raw, fallbackSize = 4) {
    const str = String(raw || '').trim();
    if (!str) return null;
    const hashIdx = str.indexOf('#');
    if (hashIdx !== -1) {
      const fromHash = parseHashParams(str.slice(hashIdx));
      if (fromHash?.mode === 'endless' && fromHash.seed) {
        return { size: fromHash.size, seed: fromHash.seed };
      }
    }
    const cleaned = str.replace(/^#/, '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12);
    if (!cleaned) return null;
    return { size: normalizeSize(fallbackSize), seed: cleaned };
  }

  const api = {
    DAILY_SIZES,
    WALL_RANGES,
    hashString,
    mulberry32,
    getLocalDateKey,
    shiftDateKey,
    normalizeSize,
    normalizeSeed,
    randomSeedCode,
    neighborsOf,
    areAdjacent,
    validatePuzzle,
    generatePuzzle,
    getDailyPuzzle,
    getEndlessPuzzle,
    findCompletionFrom,
    gridStepBetween,
    computeDailyStreak,
    formatDuration,
    formatShareText,
    parseHashParams,
    parseSeedInput
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.OneStrokeEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
