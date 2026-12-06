// =============================================================
// PlayerController：第一人稱移動、視角、體力、腳步聲事件
// =============================================================
import { PLAYER, CELL } from './config.js';
import { AREAS } from './level.js';

export class Player {
  constructor(game) {
    this.game = game;
    this.pos = { x: 0, z: 0 };
    this.yaw = 0; this.pitch = 0;
    this.eye = PLAYER.eye;
    this.crouch = false; this.running = false; this.moving = false;
    this.speed = 0;
    this.stepAcc = 0; this.bob = 0;
    this.staminaLock = false; this.sinceRun = 99;
    this.stepTimes = [];
    this.invuln = 0;
    this.stillTime = 0;
    this.lastArea = null;
  }

  get s() { return this.game.state.player; }

  setPos(x, z, yaw) { this.pos.x = x; this.pos.z = z; if (yaw !== undefined) this.yaw = yaw; this.pitch = 0; }

  forward() { return { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) }; }

  update(dt, input) {
    const g = this.game; const s = this.s;
    // 視角
    const [ldx, ldy] = input.consumeLook();
    const sens = 0.0022 * (g.settings.sensitivity || 1);
    this.yaw -= ldx * sens;
    this.pitch -= ldy * sens * (g.settings.invertY ? -1 : 1);
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch));
    if (g.sanityShake > 0) { this.yaw += (Math.random() - 0.5) * g.sanityShake * dt; }

    // 蹲下
    const wantCrouch = input.crouchHeld || input.crouchToggled;
    if (!wantCrouch && this.crouch) {
      // 站起前確認上方空間（本遊戲無低矮通道，直接站起）
      this.crouch = false;
    } else if (wantCrouch) this.crouch = true;

    // 移動
    const mv = input.moveVector();
    const mag = Math.hypot(mv.x, mv.y);
    this.moving = mag > 0.1;
    const wantRun = input.running && this.moving && !this.crouch && mv.y < 0.3;
    if (s.stamina <= 0.5) this.staminaLock = true;
    if (this.staminaLock && s.stamina >= PLAYER.staminaMinToRun) this.staminaLock = false;
    this.running = wantRun && !this.staminaLock;
    let sp = this.crouch ? PLAYER.crouchSpeed : this.running ? PLAYER.runSpeed : PLAYER.walkSpeed;
    if (s.hp < 30) sp *= 0.85;
    sp *= mag > 1 ? 1 : mag;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // 前方 = (-sin, -cos)，右方 = (cos, -sin)
    const dx = (-sin * -mv.y + cos * mv.x) * sp * dt;
    const dz = (-cos * -mv.y + -sin * mv.x) * sp * dt;
    const ox = this.pos.x, oz = this.pos.z;
    g.grid.moveCircle(this.pos, dx, dz, PLAYER.radius);
    const moved = Math.hypot(this.pos.x - ox, this.pos.z - oz);
    this.speed = moved / Math.max(dt, 1e-4);

    // 體力
    if (this.running && moved > 0.001) { s.stamina = Math.max(0, s.stamina - PLAYER.staminaDrain * dt * (s.sanity < 30 ? 1.3 : 1)); this.sinceRun = 0; }
    else { this.sinceRun += dt; if (this.sinceRun > PLAYER.staminaDelay) s.stamina = Math.min(PLAYER.maxStamina, s.stamina + PLAYER.staminaRegen * dt); }

    // 腳步
    if (moved > 0.0005) {
      this.stillTime = 0;
      this.stepAcc += moved;
      const stepLen = this.crouch ? PLAYER.stepLenCrouch : this.running ? PLAYER.stepLenRun : PLAYER.stepLenWalk;
      this.bob += moved * (Math.PI * 2 / (stepLen * 2));
      if (this.stepAcc >= stepLen) { this.stepAcc -= stepLen; this.step(); }
    } else { this.stillTime += dt; }

    // 鏡頭
    const targetEye = this.crouch ? PLAYER.crouchEye : PLAYER.eye;
    this.eye += (targetEye - this.eye) * Math.min(1, dt * 10);
    const bobAmt = this.moving ? (this.running ? 0.07 : this.crouch ? 0.02 : 0.04) : 0;
    const cam = g.R.camera;
    cam.position.set(this.pos.x, this.eye + Math.sin(this.bob) * bobAmt, this.pos.z);
    cam.rotation.set(this.pitch, this.yaw, Math.sin(this.bob * 0.5) * bobAmt * 0.15);
    if (this.invuln > 0) this.invuln -= dt;

    // 區域變化
    const a = g.grid.areaAt(this.pos.x, this.pos.z);
    if (a && a !== this.lastArea) { const prev = this.lastArea; this.lastArea = a; g.onAreaEnter(a, prev); }
  }

  step() {
    const g = this.game;
    const kind = this.crouch ? 'crouch' : this.running ? 'run' : 'walk';
    const a = g.grid.areaAt(this.pos.x, this.pos.z) || 'DOOR';
    const st = AREAS[a].style;
    const surface = st === 'metal' || st === 'rust' ? 'metal' : st === 'foam' ? 'foam' : 'concrete';
    g.sound.footstep(kind, null, surface);
    const r = kind === 'run' ? PLAYER.noiseRun : kind === 'crouch' ? PLAYER.noiseCrouch : PLAYER.noiseWalk;
    const now = g.time;
    this.stepTimes.push(now); if (this.stepTimes.length > 8) this.stepTimes.shift();
    g.noise({ x: this.pos.x, z: this.pos.z, r, type: 'step', kind, surface, byPlayer: true });
  }

  // 腳步節奏是否規律（回聲巢會鎖定）
  rhythmLocked() {
    const t = this.stepTimes; if (t.length < 6) return false;
    if (this.game.time - t[t.length - 1] > 1.2) return false;
    const iv = []; for (let i = 1; i < t.length; i++) iv.push(t[i] - t[i - 1]);
    const m = iv.reduce((a, b) => a + b, 0) / iv.length;
    const dev = Math.max(...iv.map(v => Math.abs(v - m))) / m;
    return dev < 0.12 && !this.crouch;
  }

  cell() { return [Math.floor(this.pos.x / CELL), Math.floor(this.pos.z / CELL)]; }

  damage(amount, source) {
    const s = this.s; const g = this.game;
    if (this.invuln > 0 || g.godMode) return false;
    s.hp = Math.max(0, s.hp - amount);
    g.stats.damageTaken += amount;
    this.invuln = PLAYER.invulnAfterHit;
    g.sound.hurt(); g.ui.flashDamage();
    if (s.hp <= 0) g.die(source);
    return true;
  }
}
