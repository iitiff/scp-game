// =============================================================
// 異常體 002：回聲巢 ECHO
// 規則：沒有視覺，完全依聲音追蹤；會鎖定規律的腳步節奏；
//       會在別處重播玩家的聲音；聲音誘餌可轉移它；新聲音可引它入收容室
// =============================================================
import * as THREE from 'three';
import { Creature, ST } from './base.js';
import { CELL } from '../config.js';
import { cellCenter } from '../level.js';

export class Echo extends Creature {
  constructor(game) {
    super(game, 'echo', 'A2', [35, 34]);
    this.heard = null; this.quietT = 0; this.decoyT = 0; this.pulse = 0;
    this.replayT = 6; this.warbleT = 2; this.lingerT = 0;
  }

  buildModel() {
    const g = this.group; this.balls = [];
    const shell = this.game.world.ps1(new THREE.MeshLambertMaterial({ color: 0x8fb0d0, emissive: 0x2a4a68, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
    const inner = new THREE.MeshBasicMaterial({ color: 0x05070a });
    const tissue = this.game.world.ps1(new THREE.MeshLambertMaterial({ color: 0x5a3a48, emissive: 0x3a1422 }));
    this.shellMat = shell;
    const pts = [];
    for (let i = 0; i < 15; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.9;
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0.35 + Math.random() * 1.8, Math.sin(a) * r));
    }
    pts.forEach((p, i) => {
      const s = 0.18 + Math.random() * 0.22;
      const b = new THREE.Group();
      const sh = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 1), shell); b.add(sh);
      const hole = new THREE.Mesh(new THREE.CircleGeometry(s * 0.55, 7), inner); hole.position.z = s * 0.98; b.add(hole);
      b.position.copy(p); b.lookAt(p.x * 3, p.y, p.z * 3);
      b.userData = { base: p.clone(), ph: Math.random() * 6, s };
      g.add(b); this.balls.push(b);
    });
    // 連接組織
    for (let i = 0; i < pts.length; i++) {
      let best = -1, bd = 1e9;
      for (let j = 0; j < pts.length; j++) if (j !== i) { const d = pts[i].distanceTo(pts[j]); if (d < bd && !(j < i && false)) { bd = d; best = j; } }
      const a = pts[i], b = pts[best]; const len = a.distanceTo(b);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, len, 5), tissue);
      tube.position.copy(a).add(b).multiplyScalar(0.5);
      tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      g.add(tube);
    }
  }

  hear(ev) {
    if (this.contained || !this.active) return;
    if (this.game.state.flags.echo_playing) return;
    const a = this.game.grid.areaAt(ev.x, ev.z);
    if (a !== 'A2' && !(a === 'DOOR' && Math.abs(ev.x - 26.5 * CELL) < 2 && Math.abs(ev.z - 26.5 * CELL) < 2)) return;
    const d = this.dist(ev);
    let mult = this.cfg.hearMult * (0.7 + 0.6 * this.f);
    if (ev.byPlayer && ev.type === 'step' && this.player.rhythmLocked()) { mult *= this.cfg.rhythmBoost; this.game.onRhythmLocked(); }
    if (d > ev.r * mult) return;
    this.pulse = 1;
    if (ev.decoy) {
      this.heard = { x: ev.x, z: ev.z }; this.decoyT = 7; this.setState(ST.INVESTIGATE); this.path = null; return;
    }
    if (this.decoyT > 0 && !ev.byPlayer) return;
    if (ev.byPlayer && !this.calm) {
      this.heard = { x: ev.x, z: ev.z }; this.quietT = 0;
      if (d < 9 || this.state === ST.CHASE) {
        if (this.state !== ST.CHASE) { this.setState(ST.CHASE); this.game.onCreatureNotice('echo'); }
      } else if (this.state !== ST.CHASE) this.setState(ST.INVESTIGATE);
      this.path = null;
    }
  }

  update(dt, t) {
    this.baseUpdate(dt);
    const g = this.game;
    this.pulse = Math.max(0, this.pulse - dt * 1.5);
    if (this.contained) { this.setState(ST.CONTAINED); return; }

    // ---- 收容中：被新聲音吸引 ----
    if (g.state.flags.echo_playing) {
      this.setState(ST.CONTAINING);
      const z = g.world.zones.echo;
      if (this.dist(z) > 0.5) { if (!this.path || this.repath <= 0) this.goTo(z.x, z.z, null, true); this.follow(dt, this.cfg.speed * 1.3); }
      this.pulse = 0.7;
      return;
    }
    if (!this.active) return;

    this.warbleT -= dt;
    if (this.warbleT <= 0) { g.sound.echoWarble({ x: this.pos.x, y: 1.2, z: this.pos.z }); this.warbleT = 3 + Math.random() * 5; }

    // ---- 重播玩家聲音 ----
    this.replayT -= dt * (0.6 + this.f);
    if (this.replayT <= 0 && this.playerInArea()) {
      this.replayT = this.cfg.replayInterval + Math.random() * 6;
      this.replay();
    }

    // 接觸攻擊（不論是否聽見）
    if (!this.calm) this.tryAttack(true);
    const m = this.speedMult;

    if (this.decoyT > 0) this.decoyT -= dt;
    if (this.state === ST.CHASE && this.heard) {
      this.quietT += dt;
      if (!this.path || this.repath <= 0) this.goTo(this.heard.x, this.heard.z);
      const arrived = this.follow(dt, this.cfg.chaseSpeed * m);
      if (arrived || this.quietT > 4) { this.setState(ST.INVESTIGATE); this.lingerT = this.cfg.investigateTime; }
      return;
    }
    if (this.state === ST.INVESTIGATE && this.heard) {
      if (!this.path || this.repath <= 0) this.goTo(this.heard.x, this.heard.z);
      if (this.follow(dt, this.cfg.speed * m * 1.25)) {
        this.lingerT -= dt;
        this.dir += dt * 1.5;
        if (this.lingerT <= 0 && this.decoyT <= 0) { this.heard = null; this.setState(ST.PATROL); }
      } else this.lingerT = Math.max(this.lingerT, this.cfg.investigateTime);
      return;
    }
    if (this.state !== ST.PATROL) this.setState(ST.PATROL);
    this.patrol(dt);
  }

  // 在玩家身後的位置重播玩家剛才的腳步聲
  replay() {
    const g = this.game, P = g.player.pos, f = g.player.forward();
    let pos = null;
    for (let k = 7; k >= 3; k--) {
      const x = P.x - f.x * k, z = P.z - f.z * k; const cx = Math.floor(x / CELL), cy = Math.floor(z / CELL);
      if (g.grid.isFloor(cx, cy) && !g.grid.blocked(cx, cy)) { pos = { x, z }; break; }
    }
    if (!pos) { const p = this.randomCell(null, P, 12); if (!p) return; pos = p; }
    const n = 3 + ((Math.random() * 3) | 0);
    for (let i = 0; i < n; i++) g.after(i * 0.52, () => g.sound.footstep('walk', { x: pos.x, y: 0.2, z: pos.z }));
    g.ui.caption(g.player.stillTime > 1 ? '（你停下了……但走廊上仍傳來你的腳步聲）' : '（某處傳來你的腳步聲）', pos);
  }

  animate(dt, t) {
    const amp = 0.05 + this.pulse * 0.25 + this.f * 0.05;
    for (const b of this.balls) {
      const u = b.userData;
      b.position.set(u.base.x + Math.sin(t * 2 + u.ph) * 0.06, u.base.y + Math.sin(t * 1.7 + u.ph) * 0.08, u.base.z + Math.cos(t * 2.3 + u.ph) * 0.06);
      const s = 1 + Math.sin(t * (6 + this.f * 6) + u.ph) * amp;
      b.scale.setScalar(s);
    }
    this.shellMat.emissive.setRGB(0.06 + this.pulse * 0.3, 0.09 + this.pulse * 0.3, 0.16 + this.pulse * 0.4);
    if (this.contained) this.shellMat.emissive.setRGB(0.05, 0.12, 0.2);
  }
}

export { cellCenter };
