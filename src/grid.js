// =============================================================
// CollisionSystem + 路徑搜尋：以格子為基礎的碰撞、視線與 A* 尋路
// =============================================================
import { CELL } from './config.js';

export class GridMap {
  constructor(layout) {
    this.W = layout.W; this.H = layout.H;
    this.tile = layout.tile; this.area = layout.area;
    this.doorAt = new Map();          // 格索引 → 門物件
    this.circles = [];                // 靜態圓形障礙物（終端機等）
    this._open = []; this._g = new Float32Array(this.W * this.H);
    this._from = new Int32Array(this.W * this.H);
    this._stamp = new Uint32Array(this.W * this.H); this._closedStamp = new Uint32Array(this.W * this.H);
    this._curStamp = 1;
  }
  idx(x, y) { return y * this.W + x; }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H; }
  cellOf(wx, wz) { return [Math.floor(wx / CELL), Math.floor(wz / CELL)]; }
  areaAt(wx, wz) { const [x, y] = this.cellOf(wx, wz); return this.inside(x, y) ? this.area[this.idx(x, y)] : null; }
  isFloor(x, y) { return this.inside(x, y) && this.tile[this.idx(x, y)] === 1; }
  // 牆或關閉的門
  blocked(x, y) {
    if (!this.inside(x, y)) return true;
    const i = this.idx(x, y);
    if (this.tile[i] === 0) return true;
    const d = this.doorAt.get(i);
    return !!(d && !d.isPassable());
  }

  // 圓形與格子碰撞：分軸移動，回傳是否被阻擋
  moveCircle(pos, dx, dz, r, blockFn = null) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / 0.2));
    let hit = false;
    for (let s = 0; s < steps; s++) {
      pos.x += dx / steps; if (this._resolve(pos, r, blockFn)) hit = true;
      pos.z += dz / steps; if (this._resolve(pos, r, blockFn)) hit = true;
    }
    return hit;
  }
  _resolve(pos, r, blockFn) {
    let hit = false;
    const cx = Math.floor(pos.x / CELL), cz = Math.floor(pos.z / CELL);
    for (let j = cz - 1; j <= cz + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
      const b = blockFn ? blockFn(i, j) : this.blocked(i, j);
      if (!b) continue;
      const minX = i * CELL, maxX = minX + CELL, minZ = j * CELL, maxZ = minZ + CELL;
      const px = Math.max(minX, Math.min(pos.x, maxX)), pz = Math.max(minZ, Math.min(pos.z, maxZ));
      let ddx = pos.x - px, ddz = pos.z - pz; const d2 = ddx * ddx + ddz * ddz;
      if (d2 < r * r) {
        hit = true;
        if (d2 < 1e-8) { // 中心在方塊內：推往最近的邊
          const l = pos.x - minX, rr = maxX - pos.x, t = pos.z - minZ, bb = maxZ - pos.z;
          const m = Math.min(l, rr, t, bb);
          if (m === l) pos.x = minX - r; else if (m === rr) pos.x = maxX + r; else if (m === t) pos.z = minZ - r; else pos.z = maxZ + r;
        } else {
          const d = Math.sqrt(d2); const push = r - d;
          pos.x += (ddx / d) * push; pos.z += (ddz / d) * push;
        }
      }
    }
    if (!blockFn) for (const c of this.circles) {
      if (c.disabled) continue;
      const ddx = pos.x - c.x, ddz = pos.z - c.z; const d2 = ddx * ddx + ddz * ddz; const rr = r + c.r;
      if (d2 < rr * rr && d2 > 1e-8) { const d = Math.sqrt(d2); pos.x += (ddx / d) * (rr - d); pos.z += (ddz / d) * (rr - d); hit = true; }
    }
    return hit;
  }

  // 視線檢查（格子 DDA）
  los(ax, az, bx, bz, blockFn = null) {
    const dx = bx - ax, dz = bz - az; const dist = Math.hypot(dx, dz);
    if (dist < 0.01) return true;
    const step = 0.35; const n = Math.ceil(dist / step);
    let lastI = -1;
    for (let k = 1; k < n; k++) {
      const t = k / n; const x = Math.floor((ax + dx * t) / CELL), z = Math.floor((az + dz * t) / CELL);
      const i = z * this.W + x; if (i === lastI) continue; lastI = i;
      if (blockFn ? blockFn(x, z) : this.blocked(x, z)) return false;
    }
    return true;
  }

  // A* 尋路（8 方向，禁止切角）；passFn(x, y) 決定可通行格子
  findPath(sx, sy, tx, ty, passFn, maxIter = 4000) {
    if (!this.inside(sx, sy) || !this.inside(tx, ty)) return null;
    if (!passFn(tx, ty)) return null;
    const W = this.W; const st = ++this._curStamp;
    const g = this._g, from = this._from, stamp = this._stamp, closed = this._closedStamp;
    const open = this._open; open.length = 0;
    const h = (x, y) => { const dx = Math.abs(x - tx), dy = Math.abs(y - ty); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
    const s = sy * W + sx; g[s] = 0; stamp[s] = st; from[s] = -1;
    open.push([h(sx, sy), s]);
    let iter = 0;
    while (open.length && iter++ < maxIter) {
      // 取最小 f（小型開放列表，線性搜尋即可）
      let bi = 0; for (let k = 1; k < open.length; k++) if (open[k][0] < open[bi][0]) bi = k;
      const [, cur] = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      if (closed[cur] === st) continue; closed[cur] = st;
      const cx = cur % W, cy = (cur / W) | 0;
      if (cx === tx && cy === ty) {
        const path = []; let c = cur;
        while (c !== -1) { path.push([c % W, (c / W) | 0]); c = from[c]; }
        return path.reverse();
      }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (!this.inside(nx, ny) || !passFn(nx, ny)) continue;
        if (dx && dy && (!passFn(cx + dx, cy) || !passFn(cx, cy + dy))) continue;
        const ni = ny * W + nx; if (closed[ni] === st) continue;
        const ng = g[cur] + (dx && dy ? 1.414 : 1);
        if (stamp[ni] !== st || ng < g[ni]) {
          stamp[ni] = st; g[ni] = ng; from[ni] = cur; open.push([ng + h(nx, ny), ni]);
        }
      }
    }
    return null;
  }

  // 計算從起點出發可達的格子（BFS，用於測試與地圖標線）
  bfsPath(sx, sy, tx, ty, passFn) {
    const W = this.W; const prev = new Int32Array(W * this.H).fill(-2);
    const q = [sy * W + sx]; prev[q[0]] = -1;
    while (q.length) {
      const c = q.shift(); const x = c % W, y = (c / W) | 0;
      if (x === tx && y === ty) { const p = []; let k = c; while (k !== -1) { p.push([k % W, (k / W) | 0]); k = prev[k]; } return p.reverse(); }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy; if (!this.inside(nx, ny)) continue;
        const ni = ny * W + nx; if (prev[ni] !== -2 || !passFn(nx, ny)) continue;
        prev[ni] = c; q.push(ni);
      }
    }
    return null;
  }
}
