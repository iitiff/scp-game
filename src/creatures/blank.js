// =============================================================
// 異常體 003：空白 BLANK
// 規則：依視線追蹤；定期竄改電子資訊（房號、出口指示、地圖、嘟嘟訊息）；
//       玩家使用 A3 電子終端會引起它注意；紙本與地面標線永遠可靠
// =============================================================
import * as THREE from 'three';
import { Creature, ST } from './base.js';
import { makeGlyphTexture } from '../textures.js';

const GLYPHS = ['0', '1', '?', '#', '無', '忘', '空', '∅', '記', '%', '█', '刪'];

export class Blank extends Creature {
  constructor(game) {
    super(game, 'blank', 'A3', [55, 11]);
    this.tamperT = 8; this.whisperT = 2; this.searchT = 0;
  }

  buildModel() {
    const g = this.group;
    this.sheetMat = this.game.world.ps1(new THREE.MeshLambertMaterial({ color: 0xf4f4f0, emissive: 0x8a8a86, side: THREE.DoubleSide }));
    this.sheets = [];
    for (let i = 0; i < 34; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.32 + Math.random() * 0.3, 0.42 + Math.random() * 0.35), this.sheetMat);
      const h = 0.4 + Math.random() * 2.0;
      const w = 0.25 + (1 - Math.abs(h - 1.4) / 1.2) * 0.45;
      m.userData = { a: Math.random() * Math.PI * 2, r: Math.random() * w, h, ph: Math.random() * 6, sp: 0.3 + Math.random() };
      g.add(m); this.sheets.push(m);
    }
    this.glyphs = [];
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlyphTexture(GLYPHS[i % GLYPHS.length]), transparent: true, depthWrite: false, color: 0xdddddd }));
      sp.scale.set(0.3, 0.3, 1); sp.userData = { a: Math.random() * 6, r: 0.8 + Math.random() * 0.6, h: 0.6 + Math.random() * 1.8, sp: 0.5 + Math.random() };
      g.add(sp); this.glyphs.push(sp);
    }
  }

  sees() {
    const P = this.player.pos;
    const range = this.cfg.sightRange * (0.7 + 0.6 * this.f);
    if (this.playerDist() < 3.2 && this.game.grid.los(this.pos.x, this.pos.z, P.x, P.z)) return true;
    return this.canSee(P, range * (this.player.crouch ? 0.7 : 1), this.cfg.fov);
  }

  hear(ev) {
    if (this.contained || !this.active || this.game.state.flags.blank_feed) return;
    if (ev.type === 'electronic' && this.dist(ev) < 26) {
      this.lastSeen = { x: ev.x, z: ev.z }; this.setState(ST.INVESTIGATE); this.path = null; this.searchT = 6;
    }
  }

  update(dt, t) {
    this.baseUpdate(dt);
    const g = this.game;
    if (this.contained) { this.setState(ST.CONTAINED); return; }
    if (g.state.flags.blank_feed) {
      this.setState(ST.CONTAINING);
      const z = g.world.zones.blank;
      if (this.dist(z) > 0.5) { if (!this.path || this.repath <= 0) this.goTo(z.x, z.z, null, true); this.follow(dt, this.cfg.speed * 1.4); }
      return;
    }
    if (!this.active) return;

    this.whisperT -= dt;
    if (this.whisperT <= 0) { g.sound.blankWhisper({ x: this.pos.x, y: 1.4, z: this.pos.z }); this.whisperT = 4 + Math.random() * 5; }

    // ---- 竄改電子資訊 ----
    if (this.playerInArea()) {
      this.tamperT -= dt * (0.6 + this.f * 0.9);
      if (this.tamperT <= 0) {
        this.tamperT = this.cfg.tamperInterval * (0.8 + Math.random() * 0.5);
        const ops = ['signs', 'signs', 'dudu', 'map', 'objective', 'screens'];
        g.blankTamper(ops[(Math.random() * ops.length) | 0]);
      }
    }

    const m = this.speedMult;
    if (!this.calm && this.playerInArea() && this.sees()) {
      if (this.state !== ST.CHASE) { this.setState(ST.CHASE); g.onCreatureNotice('blank'); }
      this.lastSeen = { x: this.player.pos.x, z: this.player.pos.z };
    }
    if (!this.calm) this.tryAttack(true);

    if (this.state === ST.CHASE) {
      if (!this.path || this.repath <= 0) this.goTo(this.lastSeen.x, this.lastSeen.z);
      const arrived = this.follow(dt, this.cfg.chaseSpeed * m);
      if (arrived && !this.sees()) { this.setState(ST.INVESTIGATE); this.searchT = 5; }
      return;
    }
    if (this.state === ST.INVESTIGATE && this.lastSeen) {
      if (!this.path || this.repath <= 0) this.goTo(this.lastSeen.x, this.lastSeen.z);
      if (this.follow(dt, this.cfg.speed * m * 1.2)) {
        this.searchT -= dt; this.dir += dt * 1.2;
        if (this.searchT <= 0) { this.lastSeen = null; this.setState(ST.PATROL); }
      }
      return;
    }
    if (this.state !== ST.PATROL) this.setState(ST.PATROL);
    this.patrol(dt);
  }

  onAttack() {
    const g = this.game;
    if (this.player.damage(this.cfg.damage, 'blank')) {
      g.state.player.sanity = Math.max(0, g.state.player.sanity - this.cfg.sanityDamage);
      g.ui.whiteout();
      g.sound.glitch();
    }
  }

  animate(dt, t) {
    const chase = this.state === ST.CHASE ? 1 : 0;
    const k = 0.6 + this.f * 0.8 + chase;
    for (const s of this.sheets) {
      const u = s.userData; u.a += dt * u.sp * k * 0.5;
      const fold = Math.sin(t * u.sp * 2 + u.ph);
      s.position.set(Math.cos(u.a) * u.r, u.h + Math.sin(t + u.ph) * 0.08, Math.sin(u.a) * u.r);
      s.rotation.set(fold * 1.2, u.a + fold, Math.cos(t * u.sp + u.ph) * 0.8);
      // 部分區域突然消失
      if (Math.random() < 0.01 * k) s.visible = !s.visible;
      if (!s.visible && Math.random() < 0.05) s.visible = true;
    }
    for (const gl of this.glyphs) {
      const u = gl.userData; u.a += dt * u.sp;
      gl.position.set(Math.cos(u.a) * u.r, u.h + Math.sin(t * 2 + u.a) * 0.2, Math.sin(u.a) * u.r);
      gl.material.opacity = 0.4 + 0.5 * Math.abs(Math.sin(t * 3 + u.a));
    }
    this.sheetMat.emissive.setScalar(this.contained ? 0.15 : 0.2 + 0.15 * Math.sin(t * 5) * this.f);
  }
}
