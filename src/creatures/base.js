// =============================================================
// CreatureAI 基底：行為狀態機、路徑跟隨、感知、飢餓影響
// 狀態：休眠／巡邏／尋找養分／警戒／調查／追蹤／攻擊／餵養／收容中／已收容
// =============================================================
import * as THREE from 'three';
import { CELL, CREATURES, HUNGER } from '../config.js';
import { cellCenter } from '../level.js';

export const ST = {
  DORMANT: '休眠', PATROL: '巡邏', SEEK: '尋找養分', ALERT: '警戒', INVESTIGATE: '調查',
  CHASE: '追蹤', ATTACK: '攻擊', FEED: '餵養', CONTAINING: '收容中', CONTAINED: '已收容',
};

const v3 = new THREE.Vector3();

export class Creature {
  constructor(game, key, area, spawn) {
    this.game = game; this.key = key; this.area = area; this.cfg = CREATURES[key];
    const p = cellCenter(spawn[0], spawn[1]);
    this.pos = { x: p.x, z: p.z }; this.home = { x: p.x, z: p.z };
    this.y = 1.2; this.dir = 0;
    this.state = ST.DORMANT; this.stateT = 0;
    this.path = null; this.pathI = 0; this.repath = 0; this.goal = null;
    this.attackCd = 0; this.active = false;
    this.lastSeen = null; this.alertLevel = 0;
    this.areaCells = [];
    const L = game.layout;
    for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) if (L.tile[y * L.W + x] && L.area[y * L.W + x] === area) this.areaCells.push([x, y]);
    this.group = new THREE.Group();
    this.buildModel();
    game.world.scene.add(this.group);
  }

  get cs() { return this.game.state.creatures[this.key]; }
  get hunger() { return this.cs.hunger; }
  get contained() { return this.cs.contained; }
  get f() { return this.hunger / 100; }
  get stage() { return HUNGER.stages.find(s => this.hunger <= s.max) || HUNGER.stages[3]; }
  get speedMult() { return (0.78 + 0.45 * this.f) * this.game.diff.speed; }
  get calm() { return this.hunger < 30; } // 穩定：通常不主動攻擊

  setState(s) { if (this.state !== s) { this.state = s; this.stateT = 0; } }

  // 可通行格（僅限自己的區域，且不能穿過關閉的門）
  pass(x, y) {
    const g = this.game.grid;
    if (!g.isFloor(x, y) || g.area[y * g.W + x] !== this.area) return false;
    return !g.blocked(x, y);
  }
  passFn() { return (x, y) => this.pass(x, y); }

  cell() { return [Math.floor(this.pos.x / CELL), Math.floor(this.pos.z / CELL)]; }
  dist(p) { return Math.hypot(p.x - this.pos.x, p.z - this.pos.z); }
  get player() { return this.game.player; }
  playerDist() { return this.dist(this.player.pos); }
  playerInArea() {
    const a = this.game.grid.areaAt(this.player.pos.x, this.player.pos.z);
    if (a === this.area) return true;
    // 站在區域入口門上也算
    const [x, y] = this.player.cell();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.game.grid.area[(y + dy) * this.game.grid.W + x + dx] === this.area && a === 'DOOR') return true;
    return false;
  }

  canSee(p, range, fov = Math.PI * 2) {
    const d = this.dist(p); if (d > range) return false;
    if (fov < Math.PI * 2 && d > 3) {
      const ang = Math.atan2(p.x - this.pos.x, p.z - this.pos.z);
      let da = Math.abs(((ang - this.dir + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (da > fov / 2) return false;
    }
    return this.game.grid.los(this.pos.x, this.pos.z, p.x, p.z);
  }

  goTo(x, z, passFn = null, force = false) {
    if (!force && this.goal && Math.abs(this.goal.x - x) < 0.8 && Math.abs(this.goal.z - z) < 0.8 && this.path && this.repath > 0) return !!this.path;
    const [sx, sy] = this.cell(); const tx = Math.floor(x / CELL), ty = Math.floor(z / CELL);
    const pf = passFn || this.passFn();
    const path = this.game.grid.findPath(sx, sy, tx, ty, pf);
    this.goal = { x, z }; this.repath = 0.5;
    if (!path) { this.path = null; return false; }
    // 最後一點使用精確座標
    this.path = path.map(([cx, cy], i) => i === path.length - 1 ? { x, z } : cellCenter(cx, cy));
    this.pathI = Math.min(1, this.path.length - 1);
    return true;
  }

  // 沿路徑移動；回傳 true 表示抵達
  follow(dt, speed) {
    if (!this.path) return true;
    // 跳過可直接看見的路點（簡單路徑平滑）
    while (this.pathI < this.path.length - 1) {
      const n = this.path[this.pathI + 1];
      if (this.game.grid.los(this.pos.x, this.pos.z, n.x, n.z, (x, y) => !this.pass(x, y)) && this.dist(n) < 9) this.pathI++; else break;
    }
    const wp = this.path[this.pathI]; if (!wp) return true;
    const dx = wp.x - this.pos.x, dz = wp.z - this.pos.z; const d = Math.hypot(dx, dz);
    if (d < 0.25) {
      if (this.pathI >= this.path.length - 1) { this.path = null; return true; }
      this.pathI++; return false;
    }
    const step = Math.min(d, speed * dt);
    this.game.grid.moveCircle(this.pos, dx / d * step, dz / d * step, Math.min(this.cfg.radius, 1.1), (x, y) => !this.pass(x, y) && !this.extraPass(x, y));
    this.faceTo(wp.x, wp.z, dt);
    return false;
  }
  extraPass() { return false; }

  faceTo(x, z, dt, rate = 6) {
    const target = Math.atan2(x - this.pos.x, z - this.pos.z);
    let da = ((target - this.dir + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    this.dir += Math.max(-rate * dt, Math.min(rate * dt, da));
  }

  randomCell(pred = null, near = null, maxD = 1e9) {
    for (let k = 0; k < 40; k++) {
      const c = this.areaCells[(Math.random() * this.areaCells.length) | 0];
      if (pred && !pred(c[0], c[1])) continue;
      const p = cellCenter(c[0], c[1]);
      if (near && Math.hypot(p.x - near.x, p.z - near.z) > maxD) continue;
      return p;
    }
    return null;
  }

  patrol(dt, pred = null) {
    if (!this.path || this.stateT > 25) {
      const p = this.randomCell(pred);
      if (p) this.goTo(p.x, p.z, pred ? (x, y) => this.pass(x, y) && pred(x, y) : null, true);
      this.stateT = 0;
    }
    this.follow(dt, this.cfg.speed * this.speedMult);
  }

  tryAttack(extra = true) {
    if (this.attackCd > 0 || !extra) return false;
    const d = this.playerDist();
    if (d > this.cfg.attackRange * (this.scale || 1)) return false;
    if (!this.game.grid.los(this.pos.x, this.pos.z, this.player.pos.x, this.player.pos.z)) return false;
    this.attackCd = this.cfg.attackCooldown * (1.25 - 0.45 * this.f) / this.game.diff.speed;
    this.setState(ST.ATTACK);
    this.onAttack();
    return true;
  }
  onAttack() { this.player.damage(this.cfg.damage, this.key); }

  inZone() {
    const z = this.game.world.zones[this.key]; if (!z) return false;
    return Math.hypot(z.x - this.pos.x, z.z - this.pos.z) < z.r * 0.75;
  }

  // 由遊戲呼叫：完成收容
  contain() {
    this.cs.contained = true; this.setState(ST.CONTAINED); this.path = null;
    const z = this.game.world.zones[this.key]; if (z) { this.pos.x = z.x; this.pos.z = z.z; }
  }

  // 危險程度（0~1），供心跳與 HUD 使用
  danger() {
    if (this.contained || !this.active) return 0;
    const d = this.playerDist();
    let k = Math.max(0, 1 - d / 18);
    if (this.state === ST.CHASE || this.state === ST.ATTACK) k = Math.max(k, 0.55 + 0.45 * Math.max(0, 1 - d / 14));
    return Math.min(1, k);
  }

  baseUpdate(dt) {
    this.stateT += dt; this.repath -= dt;
    if (this.attackCd > 0) this.attackCd -= dt;
    if (this.state === ST.ATTACK && this.stateT > 0.5) this.setState(ST.CHASE);
  }

  syncModel(dt, t) {
    this.group.position.set(this.pos.x, 0, this.pos.z);
    this.group.rotation.y = this.dir;
    this.animate(dt, t);
  }

  update(dt, t) {}
  hear() {}
  buildModel() {}
  animate() {}
}

export { v3 };
