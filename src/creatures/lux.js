// =============================================================
// 異常體 001：索光者 LUX
// 規則：只在黑暗中移動、追蹤黑暗中的玩家；燈光阻擋它；
//       它會吞噬阻擋路線的燈；手電筒直射可逼退；餵養光源吸引它
// =============================================================
import * as THREE from 'three';
import { Creature, ST } from './base.js';
import { CELL } from '../config.js';
import { cellCenter } from '../level.js';

export class Lux extends Creature {
  constructor(game) {
    super(game, 'lux', 'A1', [36, 13]);
    this.y = 1.8; this.drainLamp = null; this.repelT = 0; this.seekT = 12; this.chimeT = 3;
    this.lightBudget = 0; this.lostT = 0;
  }

  buildModel() {
    const g = this.group;
    this.coreMat = new THREE.MeshBasicMaterial({ color: 0xb080ff });
    this.core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), this.coreMat);
    this.core.position.y = 1.8; g.add(this.core);
    // 微弱紫色自發光：黑暗中仍能辨認輪廓
    const shardMat = this.game.world.ps1(new THREE.MeshLambertMaterial({ color: 0x141020, emissive: 0x1c0e34 }));
    this.shards = [];
    for (let i = 0; i < 22; i++) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), shardMat);
      m.scale.set(0.5 + Math.random() * 0.6, 1.2 + Math.random() * 2.2, 0.4 + Math.random() * 0.5);
      const layer = i % 3;
      m.userData = { r: 0.55 + layer * 0.35 + Math.random() * 0.15, a: Math.random() * Math.PI * 2, h: (Math.random() - 0.5) * 1.4, s: (0.6 + Math.random()) * (layer % 2 ? 1 : -1), tilt: Math.random() * 3 };
      g.add(m); this.shards.push(m);
    }
    const sp = new THREE.Sprite(this.game.world.glow('#9a60ff').clone()); sp.scale.set(2.6, 2.6, 1); sp.renderOrder = 5; sp.position.y = 1.8; g.add(sp); this.halo = sp;
  }

  passDark(x, y) { return this.pass(x, y) && !this.game.world.isLitCell(x, y); }

  update(dt, t) {
    this.baseUpdate(dt);
    const g = this.game, W = g.world;
    if (this.contained) { this.setState(ST.CONTAINED); return; }

    // 附近燈光閃爍（視覺提示：它正在接近）
    for (const lamp of W.lamps) {
      if (lamp.area !== 'A1' || !lamp.on) continue;
      if (Math.hypot(lamp.x - this.pos.x, lamp.z - this.pos.z) < 7.5) lamp.dimT = t + 0.25;
    }
    this.chimeT -= dt;
    if (this.chimeT <= 0 && this.active) { g.sound.luxChime({ x: this.pos.x, y: 1.8, z: this.pos.z }); this.chimeT = 3 + Math.random() * 4 - this.f * 2; }

    // ---- 收容中：被餵養光源吸引 ----
    if (g.state.flags.lux_lure) {
      this.setState(ST.CONTAINING); this.stopDrain();
      const z = W.zones.lux;
      if (this.dist(z) > 0.5) { if (!this.path || this.repath <= 0) this.goTo(z.x, z.z, null, true); this.follow(dt, this.cfg.speed * 1.2); }
      else this.faceTo(g.player.pos.x, g.player.pos.z, dt, 1);
      return;
    }
    if (!this.active) { this.stopDrain(); return; }

    const P = g.player.pos;
    const [cx, cy] = this.cell();
    const inLight = W.isLitCell(cx, cy);
    const playerLit = W.isLitAt(P.x, P.z);
    const d = this.playerDist();
    const m = this.speedMult;
    const detect = this.cfg.detectRange * (0.7 + 0.6 * this.f);
    const sight = this.cfg.sightRange * (0.7 + 0.6 * this.f);

    // ---- 手電筒逼退 ----
    if (g.state.player.flashlight && g.state.player.battery > 0 && d < this.cfg.repelRange && this.inBeam()) {
      g.beamOnLux = true;
      if (this.state !== ST.ALERT) { this.setState(ST.ALERT); this.path = null; g.sound.luxDrain({ x: this.pos.x, y: 1.8, z: this.pos.z }); g.onLuxRepelled(); }
      this.repelT = this.cfg.repelTime; this.stopDrain();
    }
    if (this.repelT > 0) {
      this.repelT -= dt;
      if (!this.path || this.repath <= 0) {
        // 往遠離玩家的黑暗處撤退
        let best = null, bd = -1;
        for (let k = 0; k < 24; k++) {
          const p = this.randomCell((x, y) => this.passDark(x, y), this.pos, 15); if (!p) continue;
          const dd = Math.hypot(p.x - P.x, p.z - P.z); if (dd > bd) { bd = dd; best = p; }
        }
        if (best) this.goTo(best.x, best.z, (x, y) => this.pass(x, y), true);
      }
      this.follow(dt, this.cfg.chaseSpeed * m * 1.1);
      if (this.repelT <= 0) this.setState(ST.PATROL);
      return;
    }

    // ---- 身處燈光中：撤往最近的黑暗 ----
    if (inLight && this.state !== ST.SEEK) {
      this.stopDrain();
      if (this.f > 0.85) { // 完全失控：直接吞噬頭頂的燈
        const lamp = this.lampCovering(cx, cy); if (lamp) { this.startDrain(lamp); this.setState(ST.SEEK); return; }
      }
      if (!this.path || this.repath <= 0) {
        const p = this.nearestDark(); if (p) this.goTo(p.x, p.z, (x, y) => this.pass(x, y), true);
      }
      this.follow(dt, this.cfg.chaseSpeed * m);
      return;
    }

    // ---- 吞噬燈光中 ----
    if (this.drainLamp) {
      this.setState(ST.SEEK);
      const lamp = this.drainLamp;
      if (!lamp.on) { this.drainLamp = null; this.setState(this.lastSeen ? ST.CHASE : ST.PATROL); return; }
      this.faceTo(lamp.x, lamp.z, dt);
      lamp.drain += dt / (this.cfg.drainTime / (0.6 + 0.8 * this.f));
      if (lamp.drain >= 1) {
        W.setLamp(lamp, false); this.drainLamp = null;
        g.sound.luxDrain({ x: lamp.x, y: 2.8, z: lamp.z });
        g.adjustHunger('lux', -3); // 光能讓它短暫平靜一點
        this.lightBudget--;
        this.setState(this.lastSeen ? ST.CHASE : ST.PATROL);
      }
      return;
    }

    // ---- 感知玩家 ----
    const inArea = this.playerInArea();
    if (inArea && !playerLit && !this.calm && (d < detect || this.canSee(P, sight))) {
      if (this.state !== ST.CHASE) { this.setState(ST.CHASE); this.lightBudget = 2; g.onCreatureNotice('lux'); }
      this.lastSeen = { x: P.x, z: P.z };
    }

    if (this.state === ST.CHASE) {
      if (playerLit || !inArea) {
        // 玩家在光中：只吞噬有限的燈，之後放棄
        if (this.lightBudget <= 0 || !inArea) { this.lastSeen = null; this.setState(ST.PATROL); return; }
      } else this.lastSeen = { x: P.x, z: P.z };
      const tgt = this.lastSeen || P;
      if (!this.path || this.repath <= 0) {
        const ok = this.goTo(tgt.x, tgt.z, (x, y) => this.passDark(x, y), true);
        if (!ok) this.goTo(tgt.x, tgt.z, (x, y) => this.pass(x, y), true);
      }
      if (this.blockedByLight()) return;
      const arrived = this.follow(dt, this.cfg.chaseSpeed * m);
      if (!playerLit) this.tryAttack(true);
      if (arrived && playerLit) { this.lastSeen = null; this.setState(ST.PATROL); }
      return;
    }

    // ---- 巡邏與尋找養分 ----
    this.seekT -= dt * (0.6 + this.f);
    if (this.seekT <= 0) {
      this.seekT = 22 + Math.random() * 10;
      let best = null, bd = 1e9;
      for (const lamp of W.lamps) {
        if (lamp.area !== 'A1' || !lamp.on) continue;
        const dd = Math.hypot(lamp.x - this.pos.x, lamp.z - this.pos.z);
        if (dd < 16 && dd < bd) { bd = dd; best = lamp; }
      }
      if (best) { this.setState(ST.SEEK); this.lightBudget = 1; this.lastSeen = null; this.seekLamp = best; this.goTo(best.x, best.z, (x, y) => this.pass(x, y), true); }
    }
    if (this.state === ST.SEEK && this.seekLamp) {
      if (!this.seekLamp.on) { this.seekLamp = null; this.setState(ST.PATROL); return; }
      if (this.blockedByLight()) return;
      if (this.follow(dt, this.cfg.speed * m)) { this.seekLamp = null; this.setState(ST.PATROL); }
      return;
    }
    if (this.state !== ST.PATROL) this.setState(ST.PATROL);
    this.patrol(dt, (x, y) => !this.game.world.isLitCell(x, y));
  }

  // 下一個路點若在光中：停下吞噬照亮它的燈
  blockedByLight() {
    if (!this.path) return false;
    const W = this.game.world;
    for (let i = this.pathI; i < Math.min(this.path.length, this.pathI + 2); i++) {
      const p = this.path[i]; const x = Math.floor(p.x / CELL), y = Math.floor(p.z / CELL);
      if (W.isLitCell(x, y)) {
        const lamp = this.lampCovering(x, y);
        if (lamp && this.lightBudget > 0) { this.startDrain(lamp); return true; }
        if (!lamp) return false;
        // 沒有預算：放棄
        this.path = null; this.lastSeen = null; this.setState(ST.PATROL); return true;
      }
    }
    return false;
  }

  lampCovering(x, y) {
    const i = y * this.game.layout.W + x; let best = null, bd = 1e9;
    for (const lamp of this.game.world.lamps) {
      if (!lamp.on || !lamp.cells.includes(i)) continue;
      const d = Math.hypot(lamp.x - this.pos.x, lamp.z - this.pos.z); if (d < bd) { bd = d; best = lamp; }
    }
    return best;
  }
  startDrain(lamp) { if (this.drainLamp !== lamp) { this.stopDrain(); this.drainLamp = lamp; lamp.drain = 0.01; } this.setState(ST.SEEK); }
  stopDrain() { if (this.drainLamp) { this.drainLamp.drain = 0; this.drainLamp = null; } }

  nearestDark() {
    let best = null, bd = 1e9;
    for (const [x, y] of this.areaCells) {
      if (this.game.world.isLitCell(x, y)) continue;
      const p = cellCenter(x, y); const d = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  inBeam() {
    const cam = this.game.R.camera; const pl = this.game.player;
    const fx = -Math.sin(pl.yaw) * Math.cos(pl.pitch), fy = Math.sin(pl.pitch), fz = -Math.cos(pl.yaw) * Math.cos(pl.pitch);
    const dx = this.pos.x - cam.position.x, dy = 1.8 - cam.position.y, dz = this.pos.z - cam.position.z;
    const l = Math.hypot(dx, dy, dz); if (l < 0.01) return true;
    const dot = (fx * dx + fy * dy + fz * dz) / l;
    if (dot < Math.cos(this.cfg.repelAngle + 0.6 / l)) return false;
    return this.game.grid.los(cam.position.x, cam.position.z, this.pos.x, this.pos.z);
  }

  animate(dt, t) {
    const sp = 1 + this.f * 1.5 + (this.state === ST.CHASE ? 1.5 : 0) + (this.state === ST.ALERT ? 4 : 0);
    const hover = Math.sin(t * 1.3) * 0.15;
    this.core.position.y = 1.8 + hover; this.halo.position.y = 1.8 + hover;
    const pulse = 0.6 + 0.4 * Math.sin(t * (2 + this.f * 6));
    const calmC = this.contained ? 0x6080ff : 0xb080ff;
    this.coreMat.color.setHex(calmC).multiplyScalar(0.5 + pulse * (0.5 + this.f));
    this.halo.material.opacity = 0.3 + 0.3 * pulse;
    for (const s of this.shards) {
      const u = s.userData; u.a += dt * u.s * sp * 0.6;
      const r = u.r * (this.state === ST.ALERT ? 1.4 : 1) * (1 + 0.1 * Math.sin(t * 3 + u.tilt));
      s.position.set(Math.cos(u.a) * r, 1.8 + hover + u.h * (0.8 + 0.2 * Math.sin(t + u.tilt)), Math.sin(u.a) * r);
      s.rotation.set(u.tilt + t * 0.3 * u.s, u.a, Math.sin(t + u.tilt) * 0.5);
    }
  }
}
