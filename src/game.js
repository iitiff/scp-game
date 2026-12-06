// =============================================================
// GameEngine：遊戲主循環、狀態管理、各系統協調
// =============================================================
import * as THREE from 'three';
import { DIFFICULTY, HUNGER, PLAYER, CREATURES, CELL, SAVE_VERSION } from './config.js';
import { buildLayout, CHECKPOINTS, cellCenter, AREAS } from './level.js';
import { World } from './world.js';
import { Renderer } from './renderer.js';
import { InputManager } from './input.js';
import { SoundSystem } from './sound.js';
import { Player } from './player.js';
import { UIManager } from './ui.js';
import { SaveManager, AchievementManager } from './save.js';
import { MissionManager } from './mission.js';
import { Interactions } from './interact.js';
import { DOCS, ITEM_DEFS } from './text.js';
import { Lux } from './creatures/lux.js';
import { Echo } from './creatures/echo.js';
import { Blank } from './creatures/blank.js';
import { Maw } from './creatures/maw.js';
import { ST } from './creatures/base.js';

const CREATURE_KEYS = ['lux', 'echo', 'blank', 'maw'];
const NEXT_KEY = { lux: 'L2', echo: 'L3', blank: 'L4', maw: 'LC' };
const CNAME = { lux: '索光者', echo: '回聲巢', blank: '空白', maw: '永飢者' };

export function freshState(name, difficulty) {
  const d = DIFFICULTY[difficulty] || DIFFICULTY.normal;
  const creatures = {};
  for (const k of CREATURE_KEYS) creatures[k] = { hunger: HUNGER.initial, contained: false };
  creatures.maw.growth = 0;
  return {
    version: SAVE_VERSION, name, difficulty, timeLeft: d.time, elapsed: 0, countdown: false,
    player: { hp: 100, stamina: 100, sanity: 100, battery: 100, dudu: 100, flashlight: false },
    checkpoint: 'start', slots: [null, null, null, null, null, null], selected: 0,
    keys: {}, quest: {}, docs: [], flags: {}, picked: {}, doors: {}, eaten: {}, visited: {},
    creatures, feedCd: {}, explored: '',
    stats: { damageTaken: 0, echoDetected: false, duduZero: false, memoryFails: 0, deaths: 0 },
  };
}

export class Game {
  constructor(root) {
    this.saves = new SaveManager();
    this.settings = this.saves.loadSettings();
    this.ui = new UIManager(this, root);
    this.achievements = new AchievementManager((a) => this.ui.achievement(a));
    this.canvas = document.getElementById('game');
    this.R = new Renderer(this.canvas, this.settings);
    this.input = new InputManager(this.canvas, this.settings);
    this.input.setupTouch(document.getElementById('touch'));
    this.input.onUnlock = () => { if (this.mode === 'playing') { this.pause(); this.unlockPauseAt = performance.now(); } };
    this.sound = new SoundSystem(this.settings);
    this.mission = new MissionManager(this);
    this.ia = new Interactions(this);
    this.mode = 'menu'; this.time = 0; this.running = false;
    this.danger = 0; this.shake = 0; this.sanityShake = 0;
    this.lastT = performance.now();
    const unlockAudio = () => this.sound.init();
    window.addEventListener('pointerdown', unlockAudio); window.addEventListener('keydown', unlockAudio);
    window.addEventListener('blur', () => { if (this.mode === 'playing') this.pause(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.mode === 'playing') this.pause(); });
    this.ui.mainMenu();
    requestAnimationFrame((t) => this.loop(t));
  }

  get diff() { return DIFFICULTY[this.state?.difficulty] || DIFFICULTY.normal; }
  get stats() { return this.state.stats; }

  // ================= 遊戲流程 =================
  newGame(name, difficulty) {
    this.sound.init();
    const st = freshState(name, difficulty);
    this.saves.clear();
    this.achievements.meta.runs++; this.achievements.persist();
    this.teardown();
    this.state = st;
    this.ui.intro(() => {
      this.startWorld(st, true);
      this.saveCheckpoint('start', true);
    });
  }

  continueGame() {
    this.sound.init();
    const r = this.saves.load();
    if (!r.state) {
      this.ui.mainMenu();
      this.ui.toast(r.error === 'corrupt' ? '存檔已損壞，無法讀取' : '沒有可讀取的存檔');
      return;
    }
    this.teardown();
    this.startWorld(r.state, false);
    this.ui.toast('已讀取檢查點');
  }

  toMenu() {
    this.teardown();
    this.mode = 'menu'; this.input.enabled = false; this.input.releaseLock();
    this.ui.showHud(false); this.ui.mainMenu();
  }

  teardown() {
    this.running = false;
    if (this.world) { this.world.dispose(); this.world = null; }
    this.sound.stopAllLoops(); this.sound.setAmbient(0);
    this.ui.clearDialog();
    this.timers = [];
  }

  startWorld(state, isNew) {
    this.state = state;
    // 修正暫時性狀態（讀檔時重設，避免不一致）
    const F = state.flags;
    F.echo_playing = false;
    if (!state.creatures.maw.contained) { F.maw_lock1 = F.maw_lock2 = F.maw_lock3 = false; F.maw_locked = false; }
    if (state.creatures.lux.contained) F.lux_lure = false;
    state.player.stamina = Math.max(state.player.stamina, 60);

    this.layout = buildLayout();
    this.world = new World(this.layout, state, this.R);
    this.grid = this.world.grid;
    this.R.attach(this.world.scene);
    this.player = new Player(this);
    const cp = CHECKPOINTS[state.checkpoint] || CHECKPOINTS.start;
    const p = cellCenter(cp.x, cp.y);
    this.player.setPos(p.x, p.z, cp.yaw);
    this.creatures = { lux: new Lux(this), echo: new Echo(this), blank: new Blank(this), maw: new Maw(this) };
    for (const k of CREATURE_KEYS) if (state.creatures[k].contained) this.creatures[k].contain();
    this.baits = []; this.timers = [];
    this.fieldActive = false; this.fieldT = 0; this.fieldCd = 0; this.echoPlayT = 0; this.breakerCd = 0;
    this.decoyCd = {}; this.channel = null; this.blankGlitchT = 0; this.mapGlitchT = 0; this.objGlitchT = 0; this.screenGlitchT = 0;
    this.lureLoop = null; this.echoLoop = null; this.fieldLoop = null; this.genLoop = null;
    this.noticeCd = {}; this.heartT = 0; this.ambT = 5; this.alarmT = 3; this.whisperT = 10; this.drip = 0; this.signalT = 0;
    this.screenT = 0; this.objT = 0; this.trapWarned = false; this.focus = null;
    this.explored = new Uint8Array(this.layout.W * this.layout.H);
    if (state.explored) for (let i = 0; i < state.explored.length && i < this.explored.length; i++) this.explored[i] = state.explored.charCodeAt(i) === 49 ? 1 : 0;
    this.hdBaitMesh = null;

    if (F.lux_lure && !state.creatures.lux.contained) this.startLure();
    if (F.maw_gen_fixed) { const gen = this.world.byId.maw_gen; gen.active = true; this.startGenLoop(gen); }
    if (F.maw_bait_placed) this.showHdBait(true);
    if (F.lux_seq) for (const e of F.lux_seq) { const o = this.world.byId['emit_' + e]; if (o) o.active = true; }
    if (state.creatures.blank.contained) this.restoreSigns();
    if (F.control_restored) this.world.bigScreen.set(['SITE-2100 中央監控', '基地控制：已恢復', '自毀程序：無法取消'], '#6dffb0');
    for (const i of [1, 2, 3]) if (F['maw_lock' + i]) { const o = this.world.byId['maw_lock' + i]; if (o?.lever) o.lever.rotation.x = 1.2; }
    // 環境聲源
    const sm = this.world.byId.smp_machine;
    if (sm && this.sound.ready) this.machineLoop = this.sound.loop('machine', { x: sm.x, y: 1, z: sm.z }, 0.12);
    this.sound.setAmbient(0.5);

    this.updateScreens(); this.refreshObjective(); this.ui.hotbar();
    this.ui.showHud(true); this.ui.hide();
    this.mode = 'playing'; this.running = true; this.input.enabled = true; this.input.clear();
    this.input.requestLock();
    this.player.update(0, this.input);
    if (isNew) this.introScript();
    else this.say('嘟嘟', state.countdown ? `我們回到了檢查點。自毀倒數還剩 ${Math.ceil(state.timeLeft / 60)} 分鐘。` : '我們回到了檢查點。');
  }

  introScript() {
    const n = this.state.name;
    this.after(1.2, () => this.say('嘟嘟', `……醒醒！${n}，聽得到嗎？我是嘟嘟，你的輔助 AI。`));
    this.after(5.5, () => {
      this.sound.alarm(0.2); this.sound.sting();
      this.say('系統', '【警告】收容失效。基地進入緊急封鎖。');
      this.state.flags.cell_open = true;
      for (const id of ['d_cell1', 'd_cell2']) this.ia.openDoor(this.world.doorById[id]);
      this.shake = 0.4;
    });
    this.after(8, () => this.say('嘟嘟', '牢房門鎖斷電了！床邊有一支手電筒，先拿著。（靠近後按 E）'));
    this.after(9, () => this.refreshObjective());
  }

  after(sec, fn) { this.timers.push({ t: sec, fn }); }

  // 自動化測試用：以固定時間步長推進遊戲（manualStep 模式）
  step(dt = 0.05) {
    if (this.mode !== 'playing') return;
    this.time += dt;
    this.handleActions(this.input.consumeActions());
    if (this.mode === 'playing') this.update(dt);
    if (this.world) this.world.update(dt, this.time);
  }

  // ================= 主循環 =================
  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.05, (now - this.lastT) / 1000); this.lastT = now;
    if (!this.world) return;
    const acts = this.input.consumeActions();
    if (this.manualStep) { this.input.actions.push(...acts); }
    else if (this.mode === 'playing') {
      this.time += dt;
      this.handleActions(acts);
      if (this.mode === 'playing') this.update(dt);
    } else if (this.mode === 'modal') {
      for (const a of acts) if (a === this.modalKind || a === 'pause' || (a === 'inventory' && this.modalKind === 'inv')) { this.closeModal(); break; }
    } else if (this.mode === 'paused') {
      for (const a of acts) if (a === 'pause' && performance.now() - (this.unlockPauseAt || 0) > 400) { this.resume(); break; }
    }
    if (this.world) {
      this.world.update(this.mode === 'playing' ? dt : 0, this.time);
      this.R.render();
    }
  }

  handleActions(acts) {
    const s = this.state;
    for (const a of acts) {
      switch (a) {
        case 'interact': if (!this.channel && this.focus) this.ia.interact(this.focus); break;
        case 'flashlight': this.toggleFlashlight(); break;
        case 'inventory': this.openModal('inv'); this.ui.inventory(); return;
        case 'journal': this.openModal('journal'); this.ui.journal(); return;
        case 'map': this.openModal('map'); this.ui.map(this.mapGlitched()); return;
        case 'pause': if (performance.now() - (this.unlockPauseAt || 0) > 400) { this.pause(); return; } break;
        case 'scan': this.duduScan(); break;
        case 'use': this.useSlot(s.selected); break;
        case 'drop': this.dropSlot(s.selected); break;
        case 'crouchToggle': this.input.crouchToggled = !this.input.crouchToggled; break;
        case 'slotNext': s.selected = (s.selected + 1) % 6; this.ui.hotbar(); break;
        case 'slotPrev': s.selected = (s.selected + 5) % 6; this.ui.hotbar(); break;
        default:
          if (a.startsWith('slot')) { s.selected = +a.slice(4) - 1; this.ui.hotbar(); }
      }
    }
  }

  update(dt) {
    const s = this.state, P = s.player, pl = this.player;
    // 計時器
    for (const tm of this.timers) { tm.t -= dt; if (tm.t <= 0 && !tm.done) { tm.done = true; tm.fn(); if (this.mode !== 'playing') break; } }
    this.timers = this.timers.filter(t => !t.done);
    if (this.mode !== 'playing') return;

    // 倒數
    s.elapsed += dt;
    if (s.countdown) {
      s.timeLeft -= dt;
      if (s.timeLeft <= 0) { s.timeLeft = 0; this.endGame('fail'); return; }
    }

    // 玩家
    pl.update(dt, this.input);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt); const k = this.shake * 0.08; this.R.camera.position.x += (Math.random() - 0.5) * k; this.R.camera.position.y += (Math.random() - 0.5) * k; }
    const f = pl.forward();
    this.sound.setListener(pl.pos.x, pl.eye, pl.pos.z, f.x, f.z);
    this.markExplored();

    // 手電筒
    this.beamOnLux = false;
    // 怪物
    for (const k of CREATURE_KEYS) {
      const c = this.creatures[k];
      c.active = !c.contained && c.playerInArea();
      c.update(dt, this.time); c.syncModel(dt, this.time);
      if (!c.contained) s.creatures[k].hunger = Math.min(100, s.creatures[k].hunger + HUNGER.ratePerMin / 60 * dt * this.diff.hunger);
    }
    for (const k in s.feedCd) if (s.feedCd[k] > 0) s.feedCd[k] -= dt;
    if (P.flashlight) {
      P.battery = Math.max(0, P.battery - PLAYER.flashlightDrain * dt * (this.beamOnLux ? PLAYER.flashlightBeamDrainMult : 1));
      if (P.battery <= 0) { P.flashlight = false; this.toast('手電筒沒電了。找電池充電。'); }
    }
    const bat = P.battery; const flick = bat < 15 ? (Math.random() > 0.15 ? 1 : 0.2) : 1;
    this.R.flashlight.intensity = P.flashlight ? 38 * flick : 0;

    // 危險與心跳
    this.danger = Math.max(...CREATURE_KEYS.map(k => this.creatures[k].danger()));
    if (P.dudu <= 0) this.danger *= 0.6; // 嘟嘟沒電時感知較差（仍保留心跳）
    this.heartT -= dt;
    if (this.danger > 0.12 && this.heartT <= 0) { this.sound.heartbeat(0.25 + this.danger * 0.5); this.heartT = 1.25 - this.danger * 0.8; }

    // 理智值
    const lit = this.world.isLitAt(pl.pos.x, pl.pos.z);
    const dark = !lit && !P.flashlight;
    if (dark) P.sanity -= PLAYER.sanityDarkDrain * dt;
    if (this.danger > 0.3) P.sanity -= PLAYER.sanityCreatureDrain * this.danger * dt;
    if (lit && this.danger < 0.1) P.sanity += PLAYER.sanityRegen * dt;
    P.sanity = Math.max(0, Math.min(100, P.sanity));
    this.sanityShake = P.sanity < 25 ? (25 - P.sanity) / 25 * 0.4 : 0;
    if (P.sanity < 40) {
      this.whisperT -= dt;
      if (this.whisperT <= 0) {
        this.whisperT = 6 + Math.random() * 10;
        const a = Math.random() * Math.PI * 2; const pos = { x: pl.pos.x + Math.cos(a) * 4, y: 1.5, z: pl.pos.z + Math.sin(a) * 4 };
        if (Math.random() < 0.5) { this.sound.blankWhisper(pos); this.ui.caption('（有人在耳邊低語）', pos); }
        else { this.sound.footstep('walk', pos); this.sound.footstep('walk', { ...pos, z: pos.z + 0.5 }); this.ui.caption('（幻聽：腳步聲）', pos); }
      }
    }

    // 嘟嘟能量
    P.dudu = Math.max(0, P.dudu - PLAYER.duduDrain * dt);
    if (P.dudu <= 0 && !s.stats.duduZero) { s.stats.duduZero = true; this.toast('嘟嘟能量耗盡：危險警告與掃描暫停（使用能量晶片充電）'); }

    // 陷阱（3-07 高壓電）
    const [cx, cy] = pl.cell();
    for (const tr of this.world.traps) {
      if (tr.def.x === cx && tr.def.y === cy) {
        if (!this.godMode) P.hp -= 16 * dt;
        this.stats.damageTaken += 16 * dt; this.ui.flashDamage();
        if (Math.random() < dt * 4) this.sound.spark({ x: pl.pos.x, y: 0.5, z: pl.pos.z });
        if (!this.trapWarned) { this.trapWarned = true; this.say('嘟嘟', '高壓電！快離開這個房間！'); }
        if (P.hp <= 0) { this.die('trap'); return; }
        break;
      }
    }

    // 出口
    for (const ex of this.world.exits) {
      if (Math.hypot(ex.x - pl.pos.x, ex.z - pl.pos.z) < ex.def.r * CELL * 0.5 + 0.8) {
        if (ex.def.ending === 'normal') { this.endGame('normal'); return; }
        if (ex.def.ending === 'true') { this.endGame(s.flags.truth_broadcast ? 'hidden' : 'true'); return; }
      }
    }

    this.updateMechanics(dt);
    this.updateChannel(dt);
    this.updateFocus();
    this.updateAmbient(dt);

    this.R.updateLights(this.world, pl.pos.x, pl.pos.z, this.time);
    this.ui.updateHud(dt);
    this.objT -= dt; if (this.objT <= 0) { this.objT = 1; this.refreshObjective(); }
    this.screenT -= dt; if (this.screenT <= 0) { this.screenT = 1; this.updateScreens(); this.updateDoorLights(); }
  }

  updateMechanics(dt) {
    const F = this.state.flags, W = this.world;
    if (this.breakerCd > 0) this.breakerCd -= dt;
    for (const k in this.decoyCd) if (this.decoyCd[k] > 0) this.decoyCd[k] -= dt;
    if (this.blankGlitchT > 0) this.blankGlitchT -= dt;
    if (this.mapGlitchT > 0) this.mapGlitchT -= dt;
    if (this.screenGlitchT > 0) this.screenGlitchT -= dt;
    if (this.objGlitchT > 0) { this.objGlitchT -= dt; if (this.objGlitchT <= 0) this.refreshObjective(); }
    const sp = this.R.special;
    sp.intensity = 0;
    // 索光者餵養光源
    if (F.lux_lure && !this.state.creatures.lux.contained) {
      const z = W.zones.lux; const k = 0.5 + 0.5 * Math.sin(this.time * 5);
      sp.position.set(z.x, 2.4, z.z); sp.color.setRGB(1, 0.35 + 0.35 * k, 1 - 0.6 * k); sp.intensity = 10 + 6 * k;
      if (z.bulb) z.bulb.material.color.setRGB(1, 0.5 + 0.4 * k, 1 - 0.7 * k);
    }
    // 回聲巢收容室播放
    if (F.echo_playing) {
      this.echoPlayT -= dt;
      const z = W.zones.echo;
      this.echoPulse = (this.echoPulse || 0) - dt;
      if (this.echoPulse <= 0) { this.echoPulse = 2.2; this.sound.sample('newsound', { x: z.x, y: 2.5, z: z.z }, 0.3); }
      if (this.echoPlayT <= 0) {
        F.echo_playing = false; if (this.echoLoop) { this.echoLoop.stop(); this.echoLoop = null; }
        this.toast('播放結束。可以再次播放新聲音。'); this.refreshObjective();
      }
    }
    // 重力場
    if (this.fieldActive) {
      const z = W.zones.maw; const k = 0.5 + 0.5 * Math.sin(this.time * 9);
      sp.position.set(z.x, 2.5, z.z); sp.color.setRGB(0.3, 0.6 + 0.3 * k, 1); sp.intensity = 9 + 5 * k;
      if (z.ring) z.ring.material.color.setRGB(0.3 * k, 0.6 + 0.4 * k, 1);
      if (!F.maw_locked) {
        this.fieldT -= dt;
        if (this.fieldT <= 0) this.fieldFail();
      }
    } else if (this.fieldCd > 0) this.fieldCd -= dt;
    // 回聲巢區域的環境聲源
    if (this.player.lastArea === 'A2') {
      this.drip -= dt; this.signalT -= dt;
      if (this.drip <= 0) { this.drip = 0.9; const o = W.byId.smp_water; this.sound.sample('water', { x: o.x, y: 1, z: o.z }, 0.15); }
      if (this.signalT <= 0) { this.signalT = 2.5; const o = W.byId.smp_signal; this.sound.sample('signal', { x: o.x, y: 1.5, z: o.z }, 0.2); }
    }
    // 廢金屬誘餌（逾時移除）
    for (const b of this.baits) { b.ttl -= dt; if (b.ttl <= 0 && !b.taken) this.removeBait(b); }
  }

  updateAmbient(dt) {
    this.ambT -= dt;
    if (this.ambT <= 0) { this.ambT = 8 + Math.random() * 12; this.sound.creak(); }
    if (this.state.countdown && this.player.lastArea === 'HUB') {
      this.alarmT -= dt; if (this.alarmT <= 0) { this.alarmT = 4; this.sound.alarm(0.05); }
    }
    if (this.state.countdown && this.state.timeLeft < 60) {
      this.alarmT -= dt; if (this.alarmT <= 0) { this.alarmT = 1.5; this.sound.alarm(0.08); }
    }
  }

  // ================= 互動焦點 =================
  updateFocus() {
    if (this.channel) { this.ui.setPrompt(null); return; }
    const pl = this.player; const f = pl.forward();
    let best = null, bs = 1e9;
    const consider = (obj, x, z, y) => {
      const dx = x - pl.pos.x, dz = z - pl.pos.z; const d = Math.hypot(dx, dz);
      if (d > PLAYER.interactRange) return;
      const ang = Math.acos(Math.max(-1, Math.min(1, (dx * f.x + dz * f.z) / (d || 1))));
      const lim = d < 1.2 ? 1.4 : PLAYER.interactAngle * (this.input.isTouch ? 1.4 : 1);
      if (ang > lim) return;
      const sc = d * (0.6 + ang);
      if (sc < bs) { bs = sc; best = obj; }
    };
    for (const o of this.world.interactables) if (!o.removed) consider(o, o.x, o.z, o.y);
    for (const d of this.world.doors) {
      if (d.eaten) continue;
      if (d.open && d.def.kind !== 'heavy') continue;
      consider({ door: d, x: d.mesh.position.x, z: d.mesh.position.z }, d.mesh.position.x, d.mesh.position.z);
    }
    if (best && !this.grid.los(pl.pos.x, pl.pos.z, best.x, best.z, (x, y) => !this.grid.isFloor(x, y))) best = null;
    let text = best ? this.ia.prompt(best) : null;
    if (!text) best = null;
    this.focus = best;
    this.ui.setPrompt(text);
  }

  startChannel(c) { this.channel = { ...c, t: 0, sx: this.player.pos.x, sz: this.player.pos.z }; }
  updateChannel(dt) {
    const c = this.channel; if (!c) { this.ui.setChannel(null); return; }
    const pl = this.player;
    const moved = Math.hypot(pl.pos.x - c.sx, pl.pos.z - c.sz);
    if ((c.still && (moved > 0.35 || pl.running)) || moved > 2.0) {
      this.channel = null; this.ui.setChannel(null); this.sound.denied(); this.toast(c.still ? '中斷：必須保持靜止' : '中斷：離開太遠'); return;
    }
    c.t += dt; this.ui.setChannel(c.label, c.t / c.duration);
    if (c.t >= c.duration) { this.channel = null; this.ui.setChannel(null); c.onDone(); }
  }

  // ================= 物品 =================
  toggleFlashlight() {
    const P = this.state.player;
    if (!this.state.keys.flashlight) { this.toast('你沒有手電筒'); return; }
    if (!P.flashlight && P.battery <= 0) { this.sound.denied(); this.toast('手電筒沒電了'); return; }
    P.flashlight = !P.flashlight; this.sound.flashlight(P.flashlight);
  }

  useSlot(i) {
    const s = this.state, P = s.player; const it = s.slots[i];
    if (!it) { this.toast('選取的欄位是空的（1–6 選擇物品）'); return; }
    if (it === 'medkit') { if (P.hp >= 100) { this.toast('生命值已滿'); return; } P.hp = Math.min(100, P.hp + PLAYER.medkitHeal); }
    else if (it === 'battery') { if (P.battery >= 99) { this.toast('手電筒電量已滿'); return; } P.battery = PLAYER.batteryCharge; }
    else if (it === 'chip') { if (P.dudu >= 99) { this.toast('嘟嘟能量已滿'); return; } P.dudu = Math.min(100, P.dudu + PLAYER.chipCharge); this.say('嘟嘟', '謝謝！充飽了一點。'); }
    else if (it === 'scrap') { this.placeBait(); }
    s.slots[i] = null; this.sound.pickup(); this.toast(`使用：${ITEM_DEFS[it].name}`); this.ui.hotbar();
  }
  dropSlot(i) {
    const s = this.state; const it = s.slots[i];
    if (!it) { this.toast('選取的欄位是空的'); return; }
    s.slots[i] = null; this.toast(`丟棄：${ITEM_DEFS[it].name}`); this.ui.hotbar();
  }

  placeBait() {
    const pl = this.player; const f = pl.forward();
    const pos = { x: pl.pos.x + f.x * 0.8, z: pl.pos.z + f.z * 0.8 };
    this.grid.moveCircle(pos, 0, 0, 0.3);
    const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25, 0), new THREE.MeshLambertMaterial({ color: 0x8a8070, emissive: 0x201810 }));
    mesh.position.set(pos.x, 0.25, pos.z); this.world.scene.add(mesh);
    this.baits.push({ x: pos.x, z: pos.z, mesh, ttl: 60, taken: false });
    this.sound.mawCrunch({ x: pos.x, y: 0.3, z: pos.z });
    this.noise({ x: pos.x, z: pos.z, r: 14, type: 'bait', byPlayer: false });
  }
  removeBait(b) { b.taken = true; b.ttl = 0; if (b.mesh) { this.world.scene.remove(b.mesh); b.mesh.geometry.dispose(); } this.baits = this.baits.filter(x => x !== b); }

  onPickup(it) {
    const s = this.state;
    if (it === 'flashlight') { this.say('嘟嘟', '按 F 開關手電筒。去警衛室找通行卡：出牢房後往東，走廊北側。'); }
    if (it === 'L1') this.commanderCall();
    if (it === 'recorder') this.say('嘟嘟', '錄製器到手。去機械室、滲水室、通訊室錄聲音，錄的時候要保持靜止。');
    if (it === 'luxpart') this.say('嘟嘟', '這是發射器 γ 的聚焦模組。γ 在東側走廊南邊的房間。');
    if (it === 'genpart') this.toast(`發電機零件 ${s.quest.genpart}/3`);
    if (it === 'PASS') this.say('嘟嘟', '緊急通行證！維修豎井就在控制室東南角。我們走！');
    this.ui.hotbar(); this.refreshObjective();
  }

  commanderCall() {
    const n = this.state.name; const min = Math.round(this.diff.time / 60);
    this.say('指揮官 O-01', `收容人員 ${n}，這裡是指揮官 O-01。`);
    this.say('指揮官 O-01', `所有自動餵養系統停止運作，四隻危險異常生物脫離收容。自毀程序已啟動：${min} 分鐘。`);
    this.say('指揮官 O-01', '這是你重獲自由的唯一機會。重新收容所有異常生物，恢復基地電力，我們就會讓你出去。');
    this.say('嘟嘟', '……我會幫你的。中央走廊在西邊的門外，先去 A1 能源研究區。');
    this.state.flags.intro_done = true; this.state.countdown = true;
    this.sound.alarm(0.15);
    this.refreshObjective();
  }

  openDoc(key) {
    this.openModal('doc');
    const d = DOCS[key];
    if (d.creature) this.achievements.learnCreature(d.creature);
    this.ui.reader(key, () => {
      this.closeModal();
      if (d.classified) {
        const n = this.classifiedCount();
        this.toast(`機密研究檔案 ${n}/5`);
        if (n >= 5) { this.achievements.unlock('truth'); this.say('嘟嘟', '五份機密檔案都在這裡了……中央控制終端可以把它們廣播出去。'); }
      }
      if (key === 'killlist' && !this.state.flags.killlist_seen) this.afterKillList();
      this.refreshObjective();
    });
  }
  classifiedCount() { return this.state.docs.filter(k => DOCS[k] && DOCS[k].classified).length; }

  // ================= 模式切換 =================
  openModal(kind) { this.mode = 'modal'; this.modalKind = kind; this.input.releaseLock(); this.sound.setAmbient(0.25); }
  closeModal() {
    this.ui.hide();
    if (this.mode === 'modal') { this.mode = 'playing'; this.input.clear(); this.input.requestLock(); this.sound.setAmbient(0.5); this.ui.hotbar(); }
  }
  pause() {
    if (this.mode !== 'playing') return;
    this.mode = 'paused'; this.input.releaseLock(); this.sound.suspend();
    this.ui.pauseMenu();
  }
  resume() {
    if (this.mode !== 'paused') return;
    this.ui.hide(); this.mode = 'playing'; this.input.clear(); this.sound.resume(); this.input.requestLock();
  }

  applySettings(qualityChanged) {
    this.saves.saveSettings(this.settings);
    this.sound.applyVolumes();
    this.R.jitterU.value.z = this.settings.jitter ? 1 : 0;
    this.R.camera.fov = this.settings.fov; this.R.camera.updateProjectionMatrix();
    if (qualityChanged) this.R.applyQuality();
  }

  // ================= 事件 =================
  say(speaker, text, opts) { this.ui.say(speaker, text, opts); }
  toast(t) { this.ui.toast(t); }

  noise(ev) {
    if (!this.creatures) return;
    for (const k of CREATURE_KEYS) this.creatures[k].hear(ev);
  }

  adjustHunger(k, d) { const c = this.state.creatures[k]; c.hunger = Math.max(0, Math.min(100, c.hunger + d)); }

  onAreaEnter(a, prev) {
    const s = this.state;
    const first = !s.visited[a]; s.visited[a] = true;
    const cr = { A1: 'lux', A2: 'echo', A3: 'blank', A4: 'maw' }[a];
    if (cr && !s.creatures[cr].contained) this.achievements.seeCreature(cr);
    if (!first) return;
    const lines = {
      HUB: '中央走廊。紅燈在閃……A1 在左手邊北側，其他區域需要更高權限。',
      A1: 'A1 能源研究區……燈好暗。研究檔案應該在西北角的能源實驗室。',
      A2: 'A2 聲音研究區。牆上都是吸音棉……它靠聲音找人。蹲下走（C）會安靜很多。',
      A3: 'A3……我的感測器資料怪怪的。如果看到互相矛盾的資訊，相信紙本和地上的油漆標線。',
      A4: 'A4 重度收容區。它很大，而且一直在變大。左邊的維修避難所是強化門，可以當退路。',
      A5: '中央控制室。主終端在房間東側。',
      HID: '這些檔案……ACB 到底在隱瞞什麼？',
      MED: '醫療室，補給應該在架子上。',
      STO: '儲藏室。北邊的牆上好像有個通風口……',
    };
    if (lines[a] && s.player.dudu > 0) this.say('嘟嘟', lines[a]);
    if (a === 'A3' && !s.creatures.blank.contained) this.after(4, () => this.blankTamper('signs'));
    const cpKey = a === 'HUB' ? 'hub' : CHECKPOINTS[a] ? a : null;
    if (cpKey && (a !== 'HUB' || s.flags.intro_done)) this.saveCheckpoint(cpKey);
  }

  onCreatureNotice(k) {
    if (k === 'echo') this.state.stats.echoDetected = true;
    this.achievements.seeCreature(k);
    if (this.state.player.dudu <= 0) return;
    if ((this.noticeCd[k] || 0) > this.time) return;
    this.noticeCd[k] = this.time + 20;
    const msg = {
      lux: '它在黑暗裡看到你了！快到有燈的地方，或用手電筒照它！',
      echo: '它聽到你了！蹲下（C），別出聲！',
      blank: '它在看你！離開它的視線，躲到轉角後面！',
      maw: '它發現你了！跑！繞環狀走廊或躲進強化門！',
    }[k];
    this.say('嘟嘟', msg);
  }
  onRhythmLocked() {
    if ((this.noticeCd.rhythm || 0) > this.time || this.state.player.dudu <= 0) return;
    this.noticeCd.rhythm = this.time + 40;
    this.say('嘟嘟', '小心，它在學你的腳步節奏……停一下或蹲下，打亂節奏！');
  }
  onLuxRepelled() {
    if ((this.noticeCd.repel || 0) > this.time) return;
    this.noticeCd.repel = this.time + 30;
    this.toast('手電筒照射逼退了索光者（電量消耗加劇）');
  }
  onMawDoor(d) {
    if ((this.noticeCd.door || 0) > this.time) return;
    this.noticeCd.door = this.time + 10;
    this.say('嘟嘟', `它在啃${d.def.label}的防爆門！快準備離開！`);
  }
  eatDoor(d) {
    d.eaten = true; d.open = true; d.t = 1; d.mesh.visible = false;
    this.state.doors[d.id] = 'eaten';
    this.sound.mawCrunch({ x: d.mesh.position.x, y: 1.5, z: d.mesh.position.z });
    this.toast(`永飢者吞噬了${d.def.label}的防爆門！`);
  }
  onHdBaitEaten() {
    this.state.flags.maw_bait_placed = false; this.showHdBait(false);
    this.say('嘟嘟', '誘餌被吃光了！到製造實驗室再做一個。');
    this.refreshObjective();
  }
  showHdBait(v) {
    if (!this.hdBaitMesh) {
      const z = this.world.zones.maw;
      this.hdBaitMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 0), new THREE.MeshLambertMaterial({ color: 0x9090a8, emissive: 0x202040 }));
      this.hdBaitMesh.position.set(z.x, 0.6, z.z); this.world.scene.add(this.hdBaitMesh);
    }
    this.hdBaitMesh.visible = v;
  }

  startLure() {
    const z = this.world.zones.lux;
    if (this.lureLoop) this.lureLoop.stop();
    this.lureLoop = this.sound.loop('lure', { x: z.x, y: 2.5, z: z.z }, 0.06);
  }
  startEchoPlay() {
    const z = this.world.zones.echo;
    if (this.echoLoop) this.echoLoop.stop();
    this.echoLoop = this.sound.loop('newsound', { x: z.x, y: 2.5, z: z.z }, 0.08);
  }
  startGenLoop(obj) { if (this.genLoop) this.genLoop.stop(); this.genLoop = this.sound.loop('generator', { x: obj.x, y: 1, z: obj.z }, 0.15); }

  activateField() {
    const F = this.state.flags;
    this.fieldActive = true; this.fieldT = CREATURES.maw.fieldDuration;
    F.maw_lock1 = F.maw_lock2 = F.maw_lock3 = false;
    for (const i of [1, 2, 3]) { const o = this.world.byId['maw_lock' + i]; if (o?.lever) o.lever.rotation.x = 0; }
    this.creatures.maw.held = true; this.creatures.maw.setState(ST.CONTAINING);
    const z = this.world.zones.maw;
    this.fieldLoop = this.sound.loop('field', { x: z.x, y: 1.5, z: z.z }, 0.3);
    this.say('嘟嘟', `重力場啟動！${CREATURES.maw.fieldDuration} 秒內啟動三道收容鎖！`);
    this.refreshObjective();
  }
  fieldFail() {
    const F = this.state.flags; const m = this.creatures.maw;
    this.fieldActive = false; this.fieldCd = CREATURES.maw.fieldRecharge;
    F.maw_lock1 = F.maw_lock2 = F.maw_lock3 = false;
    for (const i of [1, 2, 3]) { const o = this.world.byId['maw_lock' + i]; if (o?.lever) o.lever.rotation.x = 0; }
    if (this.fieldLoop) { this.fieldLoop.stop(); this.fieldLoop = null; }
    m.held = false; m.lastSeen = { x: this.player.pos.x, z: this.player.pos.z }; m.setState(ST.CHASE);
    this.sound.mawGrowl({ x: m.pos.x, y: 2, z: m.pos.z }, m.scale);
    this.say('嘟嘟', `重力場失效了！它掙脫了！快跑！（${CREATURES.maw.fieldRecharge} 秒後可以再次啟動）`);
    this.refreshObjective();
  }

  containCreature(k) {
    const s = this.state, c = this.creatures[k];
    c.contain();
    if (k === 'lux') { s.flags.lux_lure = false; if (this.lureLoop) { this.lureLoop.stop(); this.lureLoop = null; } }
    if (k === 'echo') { s.flags.echo_playing = false; if (this.echoLoop) { this.echoLoop.stop(); this.echoLoop = null; } }
    if (k === 'blank') { s.flags.blank_feed = false; this.restoreSigns(); this.mapGlitchT = 0; this.objGlitchT = 0; }
    if (k === 'maw') { this.fieldActive = false; if (this.fieldLoop) { this.fieldLoop.stop(); this.fieldLoop = null; } s.flags.maw_bait_placed = false; this.showHdBait(false); }
    const nk = NEXT_KEY[k]; s.keys[nk] = true;
    this.sound.success();
    this.toast(`收容成功：${CNAME[k]}｜取得「${ITEM_DEFS[nk].name}」`);
    const n = this.mission.containedCount();
    const cmd = {
      lux: '索光者收容確認。第 2 級權限已發放，前往 A2 聲音研究區。',
      echo: '回聲巢收容確認。第 3 級權限已發放，前往 A3 記憶研究區。',
      blank: '空白收容確認。第 4 級權限已發放。A4 的那個東西……祝你好運。',
      maw: '永飢者收容確認。中央控制權限已發放。前往 A5 恢復基地控制。',
    }[k];
    this.say('指揮官 O-01', cmd);
    if (k === 'maw') this.say('嘟嘟', '我們做到了……四隻都收容了。去中央控制室吧，在中央走廊最東邊。');
    this.achievements.unlock('first');
    if (k === 'lux') this.achievements.unlock('lux');
    if (k === 'echo' && !s.stats.echoDetected) this.achievements.unlock('silent');
    if (k === 'maw') this.achievements.unlock('maw');
    const area = { lux: 'A1', echo: 'A2', blank: 'A3', maw: 'A4' }[k];
    this.saveCheckpoint(area);
    this.refreshObjective(); this.updateScreens(); this.ui.hotbar();
    void n;
  }

  restoreControl() {
    const F = this.state.flags;
    F.control_restored = true;
    for (const lamp of this.world.lamps) if (!lamp.broken) this.world.setLamp(lamp, true);
    this.world.bigScreen.set(['SITE-2100 中央監控', '基地控制：已恢復', '自毀程序：無法取消'], '#6dffb0');
    this.sound.success();
    this.toast('基地電力與控制系統恢復');
    this.after(1.2, () => this.openDoc('killlist'));
  }
  afterKillList() {
    this.state.flags.killlist_seen = true;
    this.say('指揮官 O-01', '做得好，收容人員。前往撤離平台 B，我們會在那裡接你。');
    this.say('嘟嘟', '……名單上有你的名字。他在說謊。');
    this.say('嘟嘟', '指揮官辦公室現在解鎖了（控制室東北角）。裡面也許有別的出路。');
    this.saveCheckpoint('A5');
  }

  // 空白的資訊竄改
  blankTamper(kind) {
    if (this.state.creatures.blank.contained) return;
    const W = this.world;
    if (kind === 'signs') {
      const rooms = W.signs.filter(s => s.def.room);
      const texts = rooms.map(s => s.def.text).sort(() => Math.random() - 0.5);
      rooms.forEach((s, i) => s.draw(texts[i], Math.random() < 0.4));
      W.signs.filter(s => s.def.exit).forEach(s => s.draw(s.def.fake, Math.random() < 0.3));
      if (this.player.lastArea === 'A3') this.sound.glitch();
    } else if (kind === 'dudu') {
      const fakes = ['目標更新：記憶紀錄在 3-07 室，快進去拿。', '出口在東邊，跟著螢幕上的指示走就對了。', '收容室在 3-07。', '地上的標線是舊的，不用理它。'];
      this.say('嘟嘟', fakes[(Math.random() * fakes.length) | 0], { corrupt: true });
      if (!this.state.flags.blank_warned) {
        this.state.flags.blank_warned = true;
        this.after(5, () => this.say('嘟嘟', '……等等，剛才那句不是我說的！它能竄改我的訊息。相信紙本和地上的標線！'));
      }
    } else if (kind === 'map') { this.mapGlitchT = 25; }
    else if (kind === 'objective') { this.objGlitchT = 6; this.refreshObjective(); }
    else if (kind === 'screens') { this.screenGlitchT = 10; this.updateScreens(); }
    this.blankGlitchT = 0.6;
  }
  restoreSigns() { for (const s of this.world.signs) s.draw(s.def.text, false); }
  mapGlitched() { return this.mapGlitchT > 0 && this.player.lastArea === 'A3'; }

  // ================= 嘟嘟掃描 =================
  duduScan() {
    const P = this.state.player;
    if (P.dudu < PLAYER.duduScanCost) { this.sound.denied(); this.toast('嘟嘟能量不足（需要能量晶片）'); return; }
    P.dudu -= PLAYER.duduScanCost; this.sound.beep(true);
    const id = this.mission.scanTarget();
    let near = null, nd = 1e9;
    for (const k of CREATURE_KEYS) { const c = this.creatures[k]; if (c.active) { const d = c.playerDist(); if (d < nd) { nd = d; near = k; } } }
    const extra = near ? `｜最近的異常反應：${CNAME[near]} ${Math.round(nd)} 公尺` : '';
    const glitched = this.player.lastArea === 'A3' && !this.state.creatures.blank.contained && Math.random() < 0.5;
    if (glitched) { this.ui.scan('訊號受干擾……方向資料可能不正確' + extra, Math.random() * Math.PI * 2); return; }
    const tgt = id && (this.world.byId[id] || this.world.exits.find(e => e.id === id));
    if (!tgt) { this.ui.scan('沒有偵測到目標' + extra, null); return; }
    const pl = this.player; const dx = tgt.x - pl.pos.x, dz = tgt.z - pl.pos.z;
    const ang = Math.atan2(-dx, -dz) - pl.yaw; // 0 = 正前方
    this.ui.scan(`目標距離 ${Math.round(Math.hypot(dx, dz))} 公尺${extra}`, -ang);
  }

  // ================= 主控台螢幕 =================
  updateScreens() {
    if (!this.world) return;
    const s = this.state, F = s.flags, Q = s.quest;
    const glitchA3 = this.screenGlitchT > 0;
    const EM = { alpha: ['α', 640], beta: ['β', 470], gamma: ['γ', 550] };
    for (const o of this.world.interactables) {
      if (!o.screen) continue;
      const k = o.def.kind; let lines = null, color = '#6dffb0', bg = '#04100a';
      const area = this.grid.areaAt(o.x, o.z);
      if (k === 'emitter') {
        const [n, fq] = EM[o.def.emitter]; const on = (F.lux_seq || []).includes(o.def.emitter) || F.lux_emitters_done;
        const broken = o.def.emitter === 'gamma' && !F.lux_part_installed;
        lines = [`光能發射器 ${n}`, `光頻：${fq} THz`, broken ? '狀態：缺少聚焦模組' : on ? '狀態：啟動' : '狀態：待機'];
        if (broken) color = '#ff6060';
        o.active = on; if (o.crystal) o.crystal.material.emissive.setHex(on ? 0x8050ff : 0x000000);
      } else if (k === 'feed') {
        const c = s.creatures[o.def.creature]; const st = HUNGER.stages.find(x => c.hunger <= x.max);
        lines = [`餵養終端：${CNAME[o.def.creature]}`, c.contained ? '狀態：已收容' : `飢餓值：${Math.round(c.hunger)}／100`, c.contained ? '' : `階段：${st.name}`, (s.feedCd[o.def.creature] || 0) > 0 ? `冷卻：${Math.ceil(s.feedCd[o.def.creature])} 秒` : '可以餵養'];
        if (c.hunger >= 85 && !c.contained) color = '#ff6060'; else if (c.hunger >= 60 && !c.contained) color = '#ffc040';
      } else if (k === 'breaker') lines = ['緊急照明斷路器', this.breakerCd > 0 ? `冷卻：${Math.ceil(this.breakerCd)} 秒` : '就緒'];
      else if (k === 'lux_lure') lines = ['餵養頻率光源', F.lux_lure ? '輸出：紫金脈衝' : F.lux_emitters_done ? '就緒' : '等待發射器同步'];
      else if (k === 'lux_lock') lines = ['收容鎖：LUX', s.creatures.lux.contained ? '已收容' : '待命'];
      else if (k === 'echo_synth') lines = ['聲音合成終端', `樣本：${['machine', 'water', 'signal'].filter(x => Q['smp_' + x]).length}/3`, Q.newsound ? '已合成：未聞之聲' : ''];
      else if (k === 'echo_play') lines = ['收容室播放器', F.echo_playing ? `播放中 ${Math.ceil(this.echoPlayT)} 秒` : '待機'];
      else if (k === 'echo_lock') lines = ['隔音收容鎖：ECHO', s.creatures.echo.contained ? '已收容' : '待命'];
      else if (k === 'blank_mem') lines = ['記憶重建終端', F.blank_mem_done ? '重建完成' : '建議順序：', F.blank_mem_done ? '' : '#B40 → #1C9 → #7F2'];
      else if (k === 'blank_feedsys') lines = ['知識餵養系統', F.blank_feed ? '輸出中' : F.blank_mem_done ? '就緒' : '缺少資料'];
      else if (k === 'blank_lock') lines = ['收容鎖：BLANK', s.creatures.blank.contained ? '已收容' : '待命'];
      else if (k === 'maw_gen') lines = ['重力收容發電機', F.maw_gen_fixed ? '運作中' : `損壞｜零件 ${Math.min(3, Q.genpart || 0)}/3`];
      else if (k === 'maw_fab') lines = ['製造機', F.maw_gen_fixed ? '可製造：高密度物質誘餌' : '無電力'];
      else if (k === 'maw_field') lines = ['重力場控制', this.fieldActive ? `運作中 ${F.maw_locked ? '（鎖定）' : Math.ceil(this.fieldT) + ' 秒'}` : this.fieldCd > 0 ? `充能 ${Math.ceil(this.fieldCd)} 秒` : F.maw_gen_fixed ? '就緒' : '無電力'];
      else if (k === 'maw_lock') lines = [`收容鎖 ${o.def.lock}`, F['maw_lock' + o.def.lock] ? '已鎖定' : '未鎖定'];
      else if (k === 'maw_power') lines = ['外部能源斷路器', F.maw_locked ? '可以切斷' : '危險：束縛未完成'];
      else if (k === 'central') lines = ['SITE-2100 中央終端', F.control_restored ? '控制：已恢復' : '控制：離線', `機密檔案：${this.classifiedCount()}/5`];
      else if (k === 'guard') lines = ['警衛室通訊器', s.flags.intro_done ? '線路：指揮官 O-01' : '無訊號'];
      if (!lines) continue;
      if (glitchA3 && area === 'A3') { lines = lines.map(l => l.replace(/[^\s]/g, () => '▓░#?%'[(Math.random() * 5) | 0])); color = '#e0e0e0'; }
      const key = lines.join('|') + color;
      if (o.screenKey !== key) { o.screenKey = key; o.screen.set(lines, color, bg); }
    }
  }

  updateDoorLights() {
    for (const d of this.world.doors) this.world.setDoorLight(d, this.ia.doorReqOk(d));
  }

  refreshObjective() {
    if (!this.state || !this.ui) return;
    const glitch = this.objGlitchT > 0 && this.player?.lastArea === 'A3';
    this.ui.setObjective(this.mission.objective(), this.diff.hints, glitch);
    if (this.diff.hints === 'detailed') {
      const o = this.mission.objective(); const next = o.items.find(i => !i.done);
      this.ui.hint(next ? `提示：${next.text}（按 Q 讓嘟嘟指引方向）` : '');
    } else this.ui.hint('');
  }

  // ================= 地圖 =================
  markExplored() {
    const [cx, cy] = this.player.cell();
    if (cx === this.lastCX && cy === this.lastCY) return;
    this.lastCX = cx; this.lastCY = cy;
    const W = this.layout.W;
    for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) if (this.grid.inside(x, y)) this.explored[y * W + x] = 1;
  }
  serializeExplored() { let s = ''; for (let i = 0; i < this.explored.length; i++) s += this.explored[i] ? '1' : '0'; return s; }

  drawMap(canvas, glitch) {
    const L = this.layout; const S = Math.max(6, Math.min(12, Math.floor(Math.min(window.innerWidth * 0.85 / L.W, window.innerHeight * 0.6 / L.H))));
    canvas.width = L.W * S; canvas.height = L.H * S;
    const c = canvas.getContext('2d');
    c.fillStyle = '#05070a'; c.fillRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
      const i = y * L.W + x; if (!L.tile[i] || !this.explored[i]) continue;
      let dx = 0, dy = 0;
      if (glitch && L.area[i] === 'A3' && Math.random() < 0.25) { dx = ((Math.random() * 3) | 0) - 1; dy = ((Math.random() * 3) | 0) - 1; }
      c.fillStyle = AREAS[L.area[i]]?.color || '#666'; c.globalAlpha = 0.75;
      c.fillRect((x + dx) * S, (y + dy) * S, S - 1, S - 1);
    }
    c.globalAlpha = 1;
    for (const d of this.world.doors) {
      if (!this.explored[d.def.y * L.W + d.def.x]) continue;
      c.fillStyle = d.open ? '#20ff60' : this.ia.doorReqOk(d) ? '#ffc020' : '#ff2020';
      c.fillRect(d.def.x * S + S * 0.25, d.def.y * S + S * 0.25, S * 0.5, S * 0.5);
    }
    // 區域名稱
    c.font = `bold ${Math.max(9, S + 1)}px sans-serif`; c.fillStyle = '#fff'; c.textAlign = 'center';
    const labels = { A0: [6, 27], HUB: [34, 22.6], A1: [30, 12], A2: [30, 35], A3: [48, 13], A4: [48, 39], A5: [59, 20] };
    const names = Object.keys(labels);
    for (const a of names) {
      const [x, y] = labels[a]; const known = this.state.visited[a];
      if (!known) continue;
      let txt = AREAS[a].short; if (glitch && a === 'A3') txt = ['A1', 'A4', '???', 'A3'][(Math.random() * 4) | 0];
      c.fillText(txt, x * S, y * S);
    }
    // 目標
    if (!glitch) {
      const id = this.mission.scanTarget(); const tgt = id && (this.world.byId[id] || this.world.exits.find(e => e.id === id));
      if (tgt && this.explored[Math.floor(tgt.z / CELL) * L.W + Math.floor(tgt.x / CELL)]) { c.fillStyle = '#00ff88'; c.beginPath(); c.arc(tgt.x / CELL * S, tgt.z / CELL * S, S * 0.6, 0, Math.PI * 2); c.fill(); }
    }
    // 玩家
    const px = this.player.pos.x / CELL * S, pz = this.player.pos.z / CELL * S;
    c.save(); c.translate(px, pz); c.rotate(-this.player.yaw);
    c.fillStyle = '#ff3030'; c.beginPath(); c.moveTo(0, -S); c.lineTo(S * 0.6, S * 0.6); c.lineTo(-S * 0.6, S * 0.6); c.fill(); c.restore();
    if (glitch) { for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(255,255,255,${Math.random() * 0.3})`; c.fillRect(Math.random() * canvas.width, Math.random() * canvas.height, Math.random() * 80, 2); } }
  }

  // ================= 存檔、死亡、結局 =================
  saveCheckpoint(key, silent = false) {
    if (!this.diff.checkpoints) return;
    const s = this.state;
    s.checkpoint = key; s.explored = this.serializeExplored();
    const ok = this.saves.save(s);
    if (!silent) this.toast(ok ? '已自動存檔' : '無法存檔（瀏覽器儲存空間不可用）');
  }

  cellOccupied(x, y) {
    const [px, py] = this.player.cell(); if (px === x && py === y) return true;
    for (const k of CREATURE_KEYS) { const c = this.creatures[k]; const [cx, cy] = c.cell(); if (Math.abs(cx - x) <= (k === 'maw' ? 1 : 0) && Math.abs(cy - y) <= (k === 'maw' ? 1 : 0)) return true; }
    return false;
  }

  die(cause) {
    if (this.mode !== 'playing') return;
    this.mode = 'dead'; this.input.enabled = false; this.input.releaseLock();
    this.state.stats.deaths++;
    this.sound.sting(); this.sound.stopAllLoops();
    this.channel = null;
    if (!this.diff.checkpoints) this.saves.clear();
    this.ui.death(cause, this.diff.checkpoints && this.saves.hasSave());
  }

  endGame(type) {
    if (this.mode !== 'playing') return;
    const s = this.state;
    this.mode = 'ending'; this.input.enabled = false; this.input.releaseLock(); this.sound.stopAllLoops();
    if (type === 'fail') { this.sound.sting(); }
    else {
      this.sound.success();
      this.achievements.unlock('free');
      if (s.elapsed < 600) this.achievements.unlock('speed');
      if (!s.stats.duduZero) this.achievements.unlock('dudu');
      if (s.difficulty === 'hard' && s.stats.damageTaken < 0.5) this.achievements.unlock('master');
    }
    this.achievements.recordEnding(type, s.elapsed);
    this.saves.clear();
    this.ui.ending(type, { elapsed: s.elapsed, contained: this.mission.containedCount(), damage: s.stats.damageTaken, classified: this.classifiedCount() });
  }
}
