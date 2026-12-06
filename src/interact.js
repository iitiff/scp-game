// =============================================================
// ContainmentManager + PuzzleManager：所有互動、收容程序與解謎
// =============================================================
import { HUNGER, CREATURES } from './config.js';
import { ITEM_DEFS } from './text.js';

const EMIT = { alpha: { name: 'α', freq: 640 }, beta: { name: 'β', freq: 470 }, gamma: { name: 'γ', freq: 550 } };
const EMIT_ORDER = ['beta', 'gamma', 'alpha'];
const SAMPLE_NAMES = { machine: '機械運轉聲', water: '水滴聲', signal: '電子通訊訊號' };
const CREATURE_NAMES = { lux: '索光者', echo: '回聲巢', blank: '空白', maw: '永飢者' };

export class Interactions {
  constructor(game) { this.g = game; }
  get s() { return this.g.state; }
  get F() { return this.g.state.flags; }

  doorReqOk(door) {
    const r = door.def.req; if (!r) return true;
    if (r.key) return !!this.s.keys[r.key];
    if (r.flag) return !!this.F[r.flag];
    return true;
  }
  doorReqText(door) {
    const r = door.def.req; if (!r) return '';
    if (r.key) return `需要「${ITEM_DEFS[r.key].name}」`;
    if (r.flag === 'cell_open') return '牢房門鎖仍在運作';
    if (r.flag === 'intro_done') return '封鎖中：先到警衛室取得通行卡';
    if (r.flag === 'control_restored') return '需要先恢復基地控制';
    return '已上鎖';
  }

  // ---------- 提示文字 ----------
  prompt(obj) {
    const g = this.g, s = this.s, F = this.F, Q = s.quest;
    if (obj.door) {
      const d = obj.door;
      if (d.def.kind === 'vent') return d.open ? null : '撬開通風口';
      if (d.def.kind === 'heavy') {
        if (d.eaten) return null;
        return d.open ? `關閉防爆門（${d.def.label}）` : `開啟防爆門（${d.def.label}）`;
      }
      if (d.open) return null;
      if (d.def.kind === 'cell') return this.doorReqOk(d) ? '開門' : null;
      return this.doorReqOk(d) ? `開啟：${d.def.label}` : `${d.def.label}｜${this.doorReqText(d)}`;
    }
    const def = obj.def;
    if (def.type === 'item') return `拾取 ${ITEM_DEFS[def.item].name}`;
    if (def.type === 'doc') return `閱讀並收起：${def.classified ? '機密研究檔案' : '文件'}`;
    if (def.type === 'sample') {
      if (Q['smp_' + def.sample]) return `${SAMPLE_NAMES[def.sample]}（已錄製）`;
      return s.keys.recorder ? `錄製：${SAMPLE_NAMES[def.sample]}（保持靜止）` : `${SAMPLE_NAMES[def.sample]}｜需要聲音錄製器`;
    }
    if (def.type === 'decoy') {
      const cd = g.decoyCd[def.id] || 0;
      const n = { valve: '打開蒸汽閥門', speaker: '啟動廣播喇叭', motor: '啟動備用馬達' }[def.decoy];
      return cd > 0 ? `${n}（冷卻 ${Math.ceil(cd)} 秒）` : `${n}（製造聲音誘餌）`;
    }
    if (def.type !== 'console') return null;
    switch (def.kind) {
      case 'guard': return '使用警衛室通訊器';
      case 'feed': {
        const k = def.creature; const cd = s.feedCd[k] || 0;
        if (s.creatures[k].contained) return '餵養終端（異常體已收容）';
        return cd > 0 ? `餵養終端（冷卻 ${Math.ceil(cd)} 秒）` : `啟動餵養終端：${CREATURE_NAMES[k]}`;
      }
      case 'breaker': { const cd = g.breakerCd; return cd > 0 ? `緊急照明斷路器（冷卻 ${Math.ceil(cd)} 秒）` : '恢復緊急照明'; }
      case 'emitter': {
        const e = EMIT[def.emitter];
        if (def.emitter === 'gamma' && !F.lux_part_installed) return Q.luxpart ? '安裝聚焦模組到發射器 γ' : '發射器 γ｜缺少聚焦模組';
        if (F.lux_emitters_done) return `發射器 ${e.name}（同步完成）`;
        return (F.lux_seq || []).includes(def.emitter) ? `發射器 ${e.name}（已啟動）` : `啟動發射器 ${e.name}（${e.freq} THz）`;
      }
      case 'lux_lure': return F.lux_lure ? '餵養頻率光源（運作中）' : F.lux_emitters_done ? '啟動餵養頻率光源' : '餵養頻率光源｜發射器尚未同步';
      case 'lux_lock': case 'echo_lock': case 'blank_lock': return '啟動收容鎖';
      case 'echo_synth': return Q.newsound ? '聲音合成終端（已完成）' : '使用聲音合成終端';
      case 'echo_play': return F.echo_playing ? `播放中（${Math.ceil(g.echoPlayT)} 秒）` : Q.newsound ? '在收容室播放新聲音' : '收容室播放器｜需要合成聲音';
      case 'blank_mem': return F.blank_mem_done ? '記憶重建終端（已完成）' : '使用記憶重建終端';
      case 'blank_feedsys': return F.blank_feed ? '知識餵養系統（運作中）' : F.blank_mem_done ? '啟動知識餵養系統' : '知識餵養系統｜需要重建的記憶資料';
      case 'maw_gen': return F.maw_gen_fixed ? '重力收容發電機（運作中）' : `修復重力收容發電機（零件 ${Math.min(3, Q.genpart || 0)}/3）`;
      case 'maw_fab': return Q.hdbait || F.maw_bait_placed ? '製造機（已取得誘餌）' : F.maw_gen_fixed ? '製造高密度物質誘餌' : '製造機｜需要發電機供電';
      case 'maw_pad': return F.maw_bait_placed ? '重力平台（誘餌已放置）' : Q.hdbait ? '放置高密度物質誘餌' : '重力平台｜需要高密度物質誘餌';
      case 'maw_field': return g.fieldActive ? `重力場運作中（${Math.ceil(g.fieldT)} 秒）` : g.fieldCd > 0 ? `重力場充能中（${Math.ceil(g.fieldCd)} 秒）` : '啟動重力場';
      case 'maw_lock': return F['maw_lock' + def.lock] ? `收容鎖 ${def.lock}（已鎖定）` : `啟動收容鎖 ${def.lock}`;
      case 'maw_power': return '切斷外部能源';
      case 'central':
        if (!F.control_restored) return '恢復基地控制系統';
        if (this.g.classifiedCount() >= 5 && !F.truth_broadcast) return '對外廣播真相';
        return '中央控制終端';
    }
    return '使用';
  }

  // ---------- 執行互動 ----------
  interact(obj) {
    const g = this.g;
    if (obj.door) return this.door(obj.door);
    const def = obj.def;
    if (def.type === 'item') return this.pickItem(obj);
    if (def.type === 'doc') return this.pickDoc(obj);
    if (def.type === 'sample') return this.sample(obj);
    if (def.type === 'decoy') return this.decoy(obj);
    if (def.type === 'console') {
      g.noise({ x: obj.x, z: obj.z, r: 6, type: 'console', byPlayer: true });
      if (g.grid.areaAt(obj.x, obj.z) === 'A3') g.noise({ x: obj.x, z: obj.z, r: 26, type: 'electronic', byPlayer: true });
      const fn = this['c_' + def.kind]; if (fn) fn.call(this, obj);
    }
  }

  door(d) {
    const g = this.g;
    if (d.def.kind === 'vent') {
      g.startChannel({ duration: 1.5, label: '撬開通風口……', onDone: () => { d.open = true; d.t = 1; d.mesh.visible = false; this.s.doors[d.id] = 'open'; g.sound.door(null, false); g.say('嘟嘟', '通風口後面……有一間沒登記的房間。'); } });
      return;
    }
    if (d.def.kind === 'heavy') {
      if (d.open) {
        // 不能把自己或怪物夾在門裡
        if (g.cellOccupied(d.def.x, d.def.y)) { g.toast('門口有東西擋住了'); return; }
        d.open = false; this.s.doors[d.id] = false;
      } else { d.open = true; this.s.doors[d.id] = 'open'; }
      g.sound.door({ x: d.mesh.position.x, y: 1.5, z: d.mesh.position.z }, true);
      g.noise({ x: d.mesh.position.x, z: d.mesh.position.z, r: 9, type: 'door', byPlayer: true });
      return;
    }
    if (d.open) return;
    if (!this.doorReqOk(d)) { g.sound.denied(); g.toast(this.doorReqText(d)); return; }
    this.openDoor(d);
  }
  openDoor(d) {
    const g = this.g;
    d.open = true; this.s.doors[d.id] = 'open';
    g.sound.door({ x: d.mesh.position.x, y: 1.5, z: d.mesh.position.z });
    g.noise({ x: d.mesh.position.x, z: d.mesh.position.z, r: 11, type: 'door', byPlayer: true });
  }

  pickItem(obj) {
    const g = this.g, s = this.s; const it = obj.def.item; const info = ITEM_DEFS[it];
    if (info.kind === 'consumable') {
      const i = s.slots.indexOf(null);
      if (i < 0) { g.sound.denied(); g.toast('物品欄已滿：選取一般物品後按 G 丟棄，或先使用'); return; }
      s.slots[i] = it;
    } else if (info.kind === 'key' || info.kind === 'equip') s.keys[it] = true;
    else if (info.stack) s.quest[it] = (s.quest[it] || 0) + 1;
    else s.quest[it] = true;
    s.picked[obj.id] = true; g.world.removeObj(obj);
    g.sound.pickup();
    g.noise({ x: obj.x, z: obj.z, r: 4, type: 'pickup', byPlayer: true });
    g.toast(`取得：${info.name}`);
    g.onPickup(it, obj);
  }

  pickDoc(obj) {
    const g = this.g, s = this.s; const key = obj.def.doc;
    s.picked[obj.id] = true; g.world.removeObj(obj);
    if (!s.docs.includes(key)) s.docs.push(key);
    g.sound.pickup();
    g.openDoc(key);
  }

  sample(obj) {
    const g = this.g, s = this.s; const k = obj.def.sample;
    if (s.quest['smp_' + k]) { g.toast('這個聲音已經錄好了'); return; }
    if (!s.keys.recorder) { g.sound.denied(); g.toast('需要聲音錄製器（聲音實驗室）'); return; }
    g.startChannel({ duration: 3.2, label: `錄製${SAMPLE_NAMES[k]}中……保持靜止`, still: true, obj,
      onDone: () => { s.quest['smp_' + k] = true; g.sound.sample(k); g.toast(`錄製完成：${SAMPLE_NAMES[k]}`); g.refreshObjective(); } });
  }

  decoy(obj) {
    const g = this.g; const id = obj.def.id;
    if ((g.decoyCd[id] || 0) > 0) { g.toast('設備冷卻中'); return; }
    g.decoyCd[id] = 30;
    const pos = { x: obj.x, y: 1.5, z: obj.z };
    g.sound.decoy(obj.def.decoy, pos);
    for (let i = 0; i < 3; i++) g.after(i * 1.5, () => g.noise({ x: obj.x, z: obj.z, r: 32, type: 'decoy', decoy: true }));
    g.ui.caption('（巨大的聲響迴盪在 A2 走廊）', pos);
    if (obj.wheel) obj.wheel.rotation.x += 2;
  }

  // ---------- 主控台 ----------
  c_guard() {
    const g = this.g;
    if (!this.s.keys.L1) { g.say('嘟嘟', '通訊器沒訊號……通行卡應該在桌上。'); return; }
    g.say('指揮官 O-01', '收容人員，不要浪費時間。前往 A1 能源研究區。');
  }

  c_feed(obj) {
    const g = this.g, s = this.s; const k = obj.def.creature;
    if (s.creatures[k].contained) { g.toast('異常體已收容，不需要餵養'); return; }
    if ((s.feedCd[k] || 0) > 0) { g.sound.denied(); g.toast(`餵養終端冷卻中（${Math.ceil(s.feedCd[k])} 秒）`); return; }
    s.feedCd[k] = HUNGER.feedCooldown;
    g.adjustHunger(k, -HUNGER.feedAmount);
    g.sound.beep(true, { x: obj.x, y: 1, z: obj.z });
    const food = { lux: '光能', echo: '聲音樣本庫', blank: '知識資料', maw: '金屬原料' }[k];
    g.toast(`已輸送${food}。${CREATURE_NAMES[k]}的飢餓值降低（餵養只能暫時穩定，無法完成收容）`);
    this.g.updateScreens();
  }

  c_breaker(obj) {
    const g = this.g;
    if (g.breakerCd > 0) { g.sound.denied(); g.toast(`斷路器冷卻中（${Math.ceil(g.breakerCd)} 秒）`); return; }
    g.breakerCd = 40;
    let n = 0;
    for (const lamp of g.world.lamps) if (lamp.area === 'A1' && !lamp.broken && !lamp.on) { g.world.setLamp(lamp, true); n++; }
    g.sound.door({ x: obj.x, y: 1.5, z: obj.z }, true); g.sound.spark({ x: obj.x, y: 2, z: obj.z });
    g.toast(n ? `緊急照明恢復（${n} 盞）` : '所有燈光都已經亮著');
  }

  c_emitter(obj) {
    const g = this.g, F = this.F, Q = this.s.quest; const e = obj.def.emitter;
    if (e === 'gamma' && !F.lux_part_installed) {
      if (!Q.luxpart) { g.sound.denied(); g.toast('發射器 γ 缺少聚焦模組。研究檔案提到零件在能源實驗室。'); return; }
      g.startChannel({ duration: 1.8, label: '安裝聚焦模組……', onDone: () => { F.lux_part_installed = true; Q.luxpart = false; g.sound.beep(true); g.toast('發射器 γ 已修復'); g.updateScreens(); g.refreshObjective(); } });
      return;
    }
    if (F.lux_emitters_done) { g.toast('三座發射器已同步'); return; }
    const seq = F.lux_seq || (F.lux_seq = []);
    if (seq.includes(e)) { g.toast('這座發射器已啟動'); return; }
    if (!F.lux_part_installed) {
      // 允許先啟動其他發射器，但 γ 未修好時無法完成
    }
    seq.push(e);
    const ok = seq.every((x, i) => x === EMIT_ORDER[i]);
    if (!ok) {
      F.lux_seq = [];
      g.sound.denied(); g.sound.spark({ x: obj.x, y: 2, z: obj.z });
      g.toast('光頻衝突！順序錯誤，三座發射器全部重設');
      g.say('嘟嘟', '研究檔案說要依「光頻由低至高」……看看每座發射器面板上的數字。');
      g.stats.emitterFails = (g.stats.emitterFails || 0) + 1;
    } else {
      g.sound.beep(true, { x: obj.x, y: 1, z: obj.z });
      g.toast(`發射器 ${EMIT[e].name} 啟動（${seq.length}/3）`);
      if (seq.length === 3) { F.lux_emitters_done = true; g.say('嘟嘟', '三座發射器同步了！收容室的餵養光源可以啟動了。'); g.sound.success(); }
    }
    g.updateScreens(); g.refreshObjective();
  }

  c_lux_lure() {
    const g = this.g, F = this.F;
    if (F.lux_lure) { g.toast('餵養光源運作中'); return; }
    if (!F.lux_emitters_done) { g.sound.denied(); g.toast('發射器尚未同步，無法供能'); return; }
    F.lux_lure = true; g.startLure();
    g.say('嘟嘟', '紫金色的光……它被吸引過來了！離開它的路線，等它進入圓圈再啟動收容鎖！');
    g.refreshObjective();
  }

  lockContain(key, flagOk, notReadyText) {
    const g = this.g; const c = g.creatures[key];
    if (!flagOk) { g.sound.denied(); g.toast(notReadyText); return; }
    if (!c.inZone()) { g.sound.denied(); g.toast(`${CREATURE_NAMES[key]}尚未進入收容範圍`); return; }
    g.containCreature(key);
  }
  c_lux_lock() { this.lockContain('lux', this.F.lux_lure, '尚未啟動餵養頻率光源'); }
  c_echo_lock() { this.lockContain('echo', this.F.echo_playing, '收容室尚未播放新聲音'); }
  c_blank_lock() { this.lockContain('blank', this.F.blank_feed, '知識餵養系統尚未啟動'); }

  c_echo_synth() {
    const g = this.g, Q = this.s.quest;
    if (Q.newsound) { g.toast('新聲音已經合成'); return; }
    const n = ['machine', 'water', 'signal'].filter(k => Q['smp_' + k]).length;
    if (n < 3) { g.sound.denied(); g.toast(`需要三種聲音樣本（目前 ${n}/3）`); return; }
    g.ui.orderPuzzle({
      title: '聲音合成終端',
      desc: '依序選擇三段聲音樣本，合成一段回聲巢「從未聽過」的聲音。\n（提示：請參考研究檔案 ECHO 的說明）',
      items: [
        { id: 'machine', label: '機械運轉聲', sub: '低頻｜約 90 Hz' },
        { id: 'water', label: '水滴聲', sub: '中頻｜約 1,800 Hz' },
        { id: 'signal', label: '電子通訊訊號', sub: '高頻｜約 6,500 Hz' },
      ],
      onSubmit: (order) => {
        if (order.join() === 'water,signal,machine') {
          Q.newsound = true; g.sound.sample('newsound'); g.sound.success();
          g.toast('合成完成：「未聞之聲」'); g.refreshObjective();
          return { ok: true, msg: '合成成功！回聲巢的記憶庫中沒有這段聲音。' };
        }
        g.sound.sample('machine'); g.noise({ x: g.player.pos.x, z: g.player.pos.z, r: 14, type: 'console', byPlayer: true });
        return { ok: false, msg: '比對結果：回聲巢的記憶庫中「已有此組合」。播放聲音傳了出去……' };
      },
    });
  }

  c_echo_play(obj) {
    const g = this.g, F = this.F, Q = this.s.quest;
    if (F.echo_playing) { g.toast('正在播放'); return; }
    if (!Q.newsound) { g.sound.denied(); g.toast('需要先在合成室合成新聲音'); return; }
    F.echo_playing = true; g.echoPlayT = 75; g.startEchoPlay();
    g.say('嘟嘟', '它在往這裡移動……蹲低、別出聲。等它進入圓圈。');
    g.refreshObjective();
  }

  c_blank_mem() {
    const g = this.g, s = this.s, F = this.F;
    if (F.blank_mem_done) { g.toast('記憶重建已完成'); return; }
    const n = ['mem1', 'mem2', 'mem3'].filter(d => s.docs.includes(d)).length;
    if (n < 3) { g.sound.denied(); g.toast(`需要三份紙本記憶紀錄（目前 ${n}/3）`); return; }
    g.ui.orderPuzzle({
      title: '記憶重建終端',
      desc: '依正確時間順序輸入三個記憶碎片代碼。\n終端建議順序（資料完整性：未知）：#B40 → #1C9 → #7F2',
      electronic: true,
      items: [
        { id: '7F2', label: '碎片 #7F2', sub: '' },
        { id: '1C9', label: '碎片 #1C9', sub: '' },
        { id: 'B40', label: '碎片 #B40', sub: '' },
      ],
      onSubmit: (order) => {
        if (order.join() === '1C9,7F2,B40') {
          F.blank_mem_done = true; g.sound.success(); g.refreshObjective();
          if (!g.stats.memoryFails) g.achievements.unlock('memory');
          g.toast('記憶重建完成。知識餵養系統可以啟動了。');
          return { ok: true, msg: '重建成功。記憶的時間軸恢復完整。' };
        }
        g.stats.memoryFails = (g.stats.memoryFails || 0) + 1;
        g.noise({ x: g.player.pos.x, z: g.player.pos.z, r: 30, type: 'electronic', byPlayer: true });
        g.sound.glitch();
        return { ok: false, msg: '重建失敗：時間軸矛盾。（空白注意到這台終端了……）\n提示：紙本紀錄上的日期是可靠的。' };
      },
    });
  }

  c_blank_feedsys() {
    const g = this.g, F = this.F;
    if (F.blank_feed) { g.toast('知識餵養系統運作中'); return; }
    if (!F.blank_mem_done) { g.sound.denied(); g.toast('需要先在 3-04 完成記憶重建'); return; }
    F.blank_feed = true; g.sound.beep(true);
    g.say('嘟嘟', '它被新知識吸引過來了……躲到收容鎖旁邊，等它進入圓圈！');
    g.refreshObjective();
  }

  c_maw_gen(obj) {
    const g = this.g, F = this.F, Q = this.s.quest;
    if (F.maw_gen_fixed) { g.toast('重力收容發電機運作中'); return; }
    if ((Q.genpart || 0) < 3) { g.sound.denied(); g.toast(`需要 3 個發電機零件（目前 ${Q.genpart || 0}/3）`); return; }
    g.startChannel({ duration: 3.5, label: '修復發電機中……', obj, onDone: () => {
      F.maw_gen_fixed = true; Q.genpart = 0; obj.active = true;
      g.sound.door({ x: obj.x, y: 1, z: obj.z }, true); g.startGenLoop(obj);
      g.noise({ x: obj.x, z: obj.z, r: 16, type: 'machine', byPlayer: true });
      g.toast('重力收容發電機已修復'); g.updateScreens(); g.refreshObjective();
    } });
  }

  c_maw_fab(obj) {
    const g = this.g, F = this.F, Q = this.s.quest;
    if (Q.hdbait || F.maw_bait_placed) { g.toast('已經有一個高密度物質誘餌'); return; }
    if (!F.maw_gen_fixed) { g.sound.denied(); g.toast('製造機沒有電力：先修復重力收容發電機'); return; }
    g.startChannel({ duration: 2.5, label: '製造高密度物質誘餌……', obj, onDone: () => {
      Q.hdbait = true; g.sound.pickup(); g.noise({ x: obj.x, z: obj.z, r: 15, type: 'machine', byPlayer: true });
      g.toast('取得：高密度物質誘餌'); g.refreshObjective();
    } });
  }

  c_maw_pad() {
    const g = this.g, F = this.F, Q = this.s.quest;
    if (F.maw_bait_placed) { g.toast('誘餌已在平台上'); return; }
    if (!Q.hdbait) { g.sound.denied(); g.toast('需要高密度物質誘餌（製造實驗室）'); return; }
    Q.hdbait = false; F.maw_bait_placed = true; g.showHdBait(true);
    g.say('嘟嘟', '誘餌放好了！快躲開，等它踏進重力場再啟動！');
    g.refreshObjective();
  }

  c_maw_field() {
    const g = this.g, F = this.F;
    if (!F.maw_gen_fixed) { g.sound.denied(); g.toast('發電機尚未修復'); return; }
    if (g.fieldActive) { g.toast('重力場運作中！快啟動收容鎖！'); return; }
    if (g.fieldCd > 0) { g.sound.denied(); g.toast(`重力場充能中（${Math.ceil(g.fieldCd)} 秒）`); return; }
    if (!g.creatures.maw.inZone()) { g.sound.denied(); g.toast('永飢者不在重力場範圍內（未消耗能量）'); return; }
    g.activateField();
  }

  c_maw_lock(obj) {
    const g = this.g, F = this.F; const i = obj.def.lock;
    if (F['maw_lock' + i]) { g.toast('已鎖定'); return; }
    if (!g.fieldActive) { g.sound.denied(); g.toast('收容鎖只能在重力場運作時啟動'); return; }
    F['maw_lock' + i] = true; g.sound.door({ x: obj.x, y: 1, z: obj.z }, true);
    if (obj.lever) obj.lever.rotation.x = 1.2;
    const n = [1, 2, 3].filter(k => F['maw_lock' + k]).length;
    g.toast(`收容鎖 ${i} 已鎖定（${n}/3）`);
    if (n === 3) { F.maw_locked = true; g.say('嘟嘟', '三道鎖都扣上了！去主走廊南端切斷外部能源！'); g.sound.success(); }
    g.refreshObjective();
  }

  c_maw_power() {
    const g = this.g, F = this.F;
    if (!F.maw_locked) { g.sound.denied(); g.toast('收容鎖尚未全部鎖定。現在斷電會讓永飢者失去束縛！'); return; }
    g.startChannel({ duration: 2.0, label: '切斷外部能源……', onDone: () => g.containCreature('maw') });
  }

  c_central() {
    const g = this.g, F = this.F;
    if (!F.control_restored) {
      g.startChannel({ duration: 2.5, label: '恢復基地控制系統……', onDone: () => g.restoreControl() });
      return;
    }
    if (g.classifiedCount() >= 5 && !F.truth_broadcast) {
      g.startChannel({ duration: 4, label: '對外廣播機密檔案……', onDone: () => {
        F.truth_broadcast = true; g.sound.success();
        g.say('嘟嘟', '廣播出去了！現在每一座城市都看得到。快從維修豎井離開！');
        g.refreshObjective();
      } });
      return;
    }
    g.openDoc('killlist');
  }
}

export { CREATURES };
