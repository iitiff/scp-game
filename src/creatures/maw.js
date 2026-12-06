// =============================================================
// 異常體 004：永飢者 MAW（第一版最終頭目）
// 規則：視線＋近距離感知；吞噬指定廢料堆與可破壞防爆門；隨時間成長加速；
//       無法被殺死；誘餌可轉移注意力；必須以重力場＋三道收容鎖＋斷電收容
// =============================================================
import * as THREE from 'three';
import { Creature, ST } from './base.js';
import { CELL } from '../config.js';

const UP = new THREE.Vector3(0, 1, 0);
const tA = new THREE.Vector3(), tB = new THREE.Vector3(), tC = new THREE.Vector3();

export class Maw extends Creature {
  constructor(game) {
    super(game, 'maw', 'A4', [55, 37]);
    this.eatT = 0; this.eatTarget = null; this.seekT = 15; this.stepT = 0; this.growlT = 3;
    this.held = false; this.giveUpT = 0; this.walkPh = 0;
    if (this.cs.growth === undefined) this.cs.growth = 0;
  }

  get scale() { return 1 + this.cs.growth; }
  get speedMult() { return super.speedMult * (0.92 + 0.45 * this.cs.growth); }

  buildModel() {
    const g = this.group; const W = this.game.world;
    const metal = W.ps1(new THREE.MeshLambertMaterial({ color: 0x5a4a40, emissive: 0x120806 }));
    const flesh = W.ps1(new THREE.MeshLambertMaterial({ color: 0x6a3030, emissive: 0x1a0505 }));
    const dark = W.ps1(new THREE.MeshLambertMaterial({ color: 0x2a2626 }));
    this.body = new THREE.Group(); g.add(this.body);
    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.9, 0), metal);
    torso.scale.set(1.35, 1.0, 1.1); torso.position.set(0.1, 1.9, 0); this.body.add(torso);
    const hump = new THREE.Mesh(new THREE.DodecahedronGeometry(0.6, 0), flesh); hump.position.set(-0.5, 2.6, -0.3); this.body.add(hump);
    const head = new THREE.Mesh(new THREE.TetrahedronGeometry(0.5, 0), dark); head.position.set(0.55, 2.55, 0.45); head.rotation.set(0.4, 0.3, 0.2); this.body.add(head);
    // 胸口吞噬核心
    this.coreMat = new THREE.MeshBasicMaterial({ color: 0xff6020 });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 0), this.coreMat); core.position.set(0.1, 1.85, 0.85); this.body.add(core);
    this.maw = new THREE.Group(); this.maw.position.set(0.1, 1.85, 0.88); this.body.add(this.maw);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.1, 5, 12), metal); this.maw.add(ring);
    for (let i = 0; i < 10; i++) {
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.3, 4), dark);
      const a = (i / 10) * Math.PI * 2; tooth.position.set(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.05);
      tooth.rotation.z = a + Math.PI / 2; this.maw.add(tooth);
    }
    const glow = new THREE.Sprite(this.game.world.glow('#ff7030')); glow.scale.set(1.4, 1.4, 1); glow.position.set(0.1, 1.85, 1.0); this.body.add(glow); this.glowSp = glow;
    // 機械肢體（不對稱）
    this.limbs = [];
    const limbDefs = [
      { hip: [0.7, 1.6, 0.5], foot: [1.5, 0, 0.9], ph: 0, w: 0.12 },
      { hip: [0.8, 1.6, -0.4], foot: [1.6, 0, -0.8], ph: 2.1, w: 0.1 },
      { hip: [-0.6, 1.5, 0.5], foot: [-1.4, 0, 1.0], ph: 1.0, w: 0.14 },
      { hip: [-0.7, 1.5, -0.5], foot: [-1.3, 0, -1.1], ph: 3.1, w: 0.1 },
      { hip: [0.0, 1.5, -0.7], foot: [0.1, 0, -1.6], ph: 4.2, w: 0.09 },
      { hip: [0.9, 2.3, 0.6], foot: [1.4, 1.4, 1.8], ph: 0.5, w: 0.16, arm: true },
      { hip: [-0.6, 2.2, 0.6], foot: [-0.9, 1.0, 1.5], ph: 2.5, w: 0.08, arm: true },
    ];
    for (const d of limbDefs) {
      const a = new THREE.Mesh(new THREE.CylinderGeometry(d.w, d.w * 1.2, 1, 5), metal);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(d.w * 0.8, d.w * 0.5, 1, 5), metal);
      const j = new THREE.Mesh(new THREE.SphereGeometry(d.w * 1.5, 5, 4), flesh);
      const claw = new THREE.Mesh(new THREE.ConeGeometry(d.w * 1.2, 0.35, 4), dark);
      g.add(a, b, j, claw);
      this.limbs.push({ d, a, b, j, claw, hip: new THREE.Vector3(...d.hip), foot: new THREE.Vector3(...d.foot) });
    }
  }

  // 可通行：自己區域內；若允許破門，可破壞的關閉門也視為可通行
  passDoor(x, y) {
    const g = this.game.grid;
    if (!g.isFloor(x, y) || g.area[y * g.W + x] !== this.area) return false;
    const d = g.doorAt.get(y * g.W + x);
    if (d && !d.isPassable()) return d.def.destructible;
    return true;
  }

  sees() {
    const P = this.player.pos; const d = this.playerDist();
    if (!this.playerInArea()) return false;
    if (d < this.cfg.hearRange && this.game.grid.los(this.pos.x, this.pos.z, P.x, P.z)) return true;
    return this.canSee(P, this.cfg.sightRange * (0.75 + 0.5 * this.f), 2.6);
  }

  hear(ev) {
    if (this.contained || !this.active || this.held) return;
    if (!ev.byPlayer || this.calm) return;
    if (this.dist(ev) < ev.r * 0.6 && this.state !== ST.CHASE && this.state !== ST.FEED) {
      this.lastSeen = { x: ev.x, z: ev.z }; this.setState(ST.INVESTIGATE); this.path = null;
    }
  }

  update(dt, t) {
    this.baseUpdate(dt);
    const g = this.game, F = g.state.flags;
    if (this.contained) { this.setState(ST.CONTAINED); return; }
    if (this.held || F.maw_locked) { this.setState(ST.CONTAINING); this.path = null; return; }
    if (!this.active) return;

    // 成長
    this.cs.growth = Math.min(this.cfg.maxScale - 1, this.cs.growth + this.cfg.growthPerSec * dt * (0.5 + this.f));
    this.growlT -= dt;
    if (this.growlT <= 0) { g.sound.mawGrowl({ x: this.pos.x, y: 2, z: this.pos.z }, this.scale); this.growlT = 5 + Math.random() * 6; }
    const m = this.speedMult;

    // ---- 正在吞噬 ----
    if (this.state === ST.FEED && this.eatTarget) {
      this.eatT -= dt; this.faceTo(this.eatTarget.x, this.eatTarget.z, dt);
      if (this.eatTarget.kind === 'hdbait' && !F.maw_bait_placed) { this.eatTarget = null; this.setState(ST.PATROL); return; }
      if (this.eatT <= 0) this.finishEat();
      else if (this.eatTarget.kind !== 'hdbait' && this.eatTarget.kind !== 'door' && this.sees() && this.playerDist() < 5 && !this.calm) { this.eatTarget = null; this.setState(ST.CHASE); }
      return;
    }

    // ---- 高密度物質誘餌（無法抗拒）----
    if (F.maw_bait_placed) {
      const z = g.world.zones.maw;
      if (this.dist(z) < 1.2) { this.startEat({ kind: 'hdbait', x: z.x, z: z.z }, 28); return; }
      if (!this.path || this.repath <= 0) this.goTo(z.x, z.z, (x, y) => this.passDoor(x, y), true);
      if (!this.doorCheck(dt)) this.follow(dt, this.cfg.chaseSpeed * m);
      this.setState(ST.SEEK);
      return;
    }

    // ---- 廢金屬誘餌 ----
    for (const b of g.baits) {
      if (b.taken || Math.hypot(b.x - this.pos.x, b.z - this.pos.z) > 26) continue;
      if (Math.hypot(b.x - this.pos.x, b.z - this.pos.z) < 1.6) { b.taken = true; this.startEat({ kind: 'bait', bait: b, x: b.x, z: b.z }, this.cfg.baitTime); return; }
      if (!this.path || this.repath <= 0 || this.state !== ST.SEEK) this.goTo(b.x, b.z, null, true);
      this.setState(ST.SEEK); this.follow(dt, this.cfg.chaseSpeed * m);
      return;
    }

    // ---- 追蹤玩家 ----
    if (!this.calm && this.sees()) {
      if (this.state !== ST.CHASE) { this.setState(ST.CHASE); g.onCreatureNotice('maw'); }
      this.lastSeen = { x: this.player.pos.x, z: this.player.pos.z }; this.giveUpT = 0;
    }
    if (!this.calm) this.tryAttack(true);
    if (this.state === ST.CHASE && this.lastSeen) {
      if (!this.path || this.repath <= 0) {
        if (!this.goTo(this.lastSeen.x, this.lastSeen.z)) {
          // 被門擋住：可破壞的門就吞掉，強化門則放棄
          if (this.f >= 0.45 && this.goTo(this.lastSeen.x, this.lastSeen.z, (x, y) => this.passDoor(x, y), true)) { /* 前往破門 */ }
          else { this.giveUpT += 0.5; this.path = null; }
        }
      }
      if (this.doorCheck(dt)) return;
      const arrived = this.follow(dt, this.cfg.chaseSpeed * m);
      if (!this.path) { this.giveUpT += dt; this.faceTo(this.lastSeen.x, this.lastSeen.z, dt); }
      if ((arrived && !this.sees()) || this.giveUpT > 5) { this.setState(ST.INVESTIGATE); this.lastSeen = this.giveUpT > 5 ? null : this.lastSeen; this.giveUpT = 0; this.seekT = Math.min(this.seekT, 3); }
      return;
    }
    if (this.state === ST.INVESTIGATE && this.lastSeen) {
      if (!this.path || this.repath <= 0) this.goTo(this.lastSeen.x, this.lastSeen.z);
      if (this.follow(dt, this.cfg.speed * m * 1.2) || this.stateT > 8) { this.lastSeen = null; this.setState(ST.PATROL); }
      return;
    }

    // ---- 尋找養分：吞噬廢料堆 ----
    this.seekT -= dt * (0.5 + this.f);
    if (this.seekT <= 0 && this.state !== ST.SEEK) {
      this.seekT = 30 + Math.random() * 15;
      let best = null, bd = 1e9;
      for (const e of g.world.edibles) { if (e.removed) continue; const d = this.dist(e); if (d < bd) { bd = d; best = e; } }
      if (best) { this.edibleTarget = best; this.setState(ST.SEEK); this.goTo(best.x, best.z, null, true); }
    }
    if (this.state === ST.SEEK && this.edibleTarget) {
      const e = this.edibleTarget;
      if (e.removed) { this.edibleTarget = null; this.setState(ST.PATROL); return; }
      if (this.dist(e) < 1.8) { this.startEat({ kind: 'edible', obj: e, x: e.x, z: e.z }, this.cfg.eatTime); this.edibleTarget = null; return; }
      if (this.follow(dt, this.cfg.speed * m) && this.dist(e) >= 1.8) { this.goTo(e.x, e.z, null, true); if (!this.path) { this.edibleTarget = null; this.setState(ST.PATROL); } }
      return;
    }
    if (this.state !== ST.PATROL) this.setState(ST.PATROL);
    this.patrol(dt);
  }

  // 路徑上下一格是關閉的可破壞門：停下吞噬
  doorCheck(dt) {
    if (!this.path) return false;
    const g = this.game.grid;
    for (let i = this.pathI; i < Math.min(this.path.length, this.pathI + 2); i++) {
      const p = this.path[i]; const x = Math.floor(p.x / CELL), y = Math.floor(p.z / CELL);
      const d = g.doorAt.get(y * g.W + x);
      if (d && !d.isPassable() && d.def.destructible) {
        if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < CELL * 1.1) { this.startEat({ kind: 'door', door: d, x: p.x, z: p.z }, this.cfg.doorEatTime); this.game.onMawDoor(d); return true; }
        return false;
      }
    }
    return false;
  }

  startEat(target, time) {
    this.eatTarget = target; this.eatT = time; this.setState(ST.FEED); this.path = null;
    this.game.sound.mawCrunch({ x: this.pos.x, y: 1.5, z: this.pos.z });
    this.crunchT = 0;
  }

  finishEat() {
    const g = this.game, e = this.eatTarget; this.eatTarget = null;
    if (e.kind === 'edible') { g.world.removeObj(e.obj); g.state.eaten[e.obj.id] = true; g.adjustHunger('maw', -10); this.cs.growth += this.cfg.growthPerEat; }
    else if (e.kind === 'bait') { g.removeBait(e.bait); g.adjustHunger('maw', -8); }
    else if (e.kind === 'door') { g.eatDoor(e.door); this.cs.growth += this.cfg.growthPerEat; }
    else if (e.kind === 'hdbait') { g.onHdBaitEaten(); g.adjustHunger('maw', -20); this.cs.growth += this.cfg.growthPerEat; }
    this.cs.growth = Math.min(this.cfg.maxScale - 1, this.cs.growth);
    g.sound.mawCrunch({ x: this.pos.x, y: 1.5, z: this.pos.z });
    this.setState(this.sees() ? ST.CHASE : ST.PATROL);
  }

  onAttack() {
    const P = this.player.pos;
    if (this.player.damage(this.cfg.damage, 'maw')) {
      const dx = P.x - this.pos.x, dz = P.z - this.pos.z; const d = Math.hypot(dx, dz) || 1;
      this.game.grid.moveCircle(P, dx / d * 1.6, dz / d * 1.6, 0.32);
      this.game.shake = 0.6;
    }
  }

  animate(dt, t) {
    const s = this.scale; this.group.scale.setScalar(s * 0.85);
    const moving = this.path && !this.held && this.state !== ST.FEED;
    if (moving) this.walkPh += dt * this.speedMult * 2.6;
    const eating = this.state === ST.FEED;
    this.maw.rotation.z += dt * (eating ? 8 : 1.5 + this.f * 2);
    this.body.position.y = Math.sin(this.walkPh * 2) * 0.08 + (this.held ? Math.sin(t * 20) * 0.04 : 0);
    this.body.rotation.z = Math.sin(this.walkPh) * 0.06;
    const k = this.contained ? 0.25 : 0.6 + 0.4 * Math.sin(t * (3 + this.f * 5));
    this.coreMat.color.setRGB(1 * k, 0.4 * k, 0.12 * k);
    this.glowSp.material.opacity = 0.3 + 0.4 * k;
    // 肢體
    for (const L of this.limbs) {
      tA.copy(L.hip); tA.y += this.body.position.y;
      tB.copy(L.foot);
      if (L.d.arm) { tB.y += Math.sin(t * (eating ? 7 : 1.5) + L.d.ph) * 0.4; tB.z += eating ? Math.sin(t * 7 + L.d.ph) * 0.4 : 0; }
      else if (moving) { const p = this.walkPh + L.d.ph; tB.z += Math.sin(p) * 0.5; tB.y = Math.max(0, Math.cos(p)) * 0.35; }
      if (this.held) { tB.y += Math.sin(t * 15 + L.d.ph) * 0.15; }
      const knee = tA.clone().add(tB).multiplyScalar(0.5); knee.y += 0.7; knee.x += (tA.x > 0 ? 0.4 : -0.4);
      this.seg(L.a, tA, knee); this.seg(L.b, knee, tB);
      L.j.position.copy(knee); L.claw.position.copy(tB); L.claw.rotation.x = Math.PI;
    }
    // 腳步聲與震動
    if (moving && this.active) {
      this.stepT -= dt * this.speedMult * 1.6;
      if (this.stepT <= 0) {
        this.stepT = 1;
        this.game.sound.mawStep({ x: this.pos.x, y: 0.3, z: this.pos.z }, Math.min(1.2, s));
        const d = this.playerDist(); if (d < 14) this.game.shake = Math.max(this.game.shake, 0.25 * (1 - d / 14) * s);
      }
    }
    if (eating && this.active) { this.crunchT = (this.crunchT || 0) - dt; if (this.crunchT <= 0) { this.crunchT = 1.1; this.game.sound.mawCrunch({ x: this.pos.x, y: 1.5, z: this.pos.z }); } }
  }

  seg(mesh, a, b) {
    const len = a.distanceTo(b);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.scale.set(1, len, 1);
    mesh.quaternion.setFromUnitVectors(UP, tC.copy(b).sub(a).normalize());
  }
}
