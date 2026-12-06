// =============================================================
// LevelManager：SITE-2100 地下收容基地的固定地圖
// 以格子（每格 3 公尺）定義房間、走廊、門與所有互動物件
// =============================================================
import { CELL } from './config.js';

export const AREAS = {
  A0:   { name: 'A0 囚犯區與行政區', short: 'A0', color: '#8a8f96', style: 'concrete', lamp: 0xd8d4c8 },
  HUB:  { name: '中央走廊', short: '走廊', color: '#6f7b83', style: 'metal', lamp: 0xff3b30 },
  STO:  { name: '儲藏室', short: '儲藏', color: '#7d7461', style: 'concrete', lamp: 0xd8d0b0 },
  MED:  { name: '醫療室', short: '醫療', color: '#7fa39a', style: 'tile', lamp: 0xe0f4ef },
  HID:  { name: '隱藏研究室', short: '???', color: '#5e4b6b', style: 'panel', lamp: 0xb69ad8 },
  EVAC: { name: '撤離平台 B', short: '撤離', color: '#8a7a3a', style: 'metal', lamp: 0xffd36b },
  A1:   { name: 'A1 能源研究區', short: 'A1', color: '#c9a227', style: 'panel', lamp: 0xeef4ff },
  A2:   { name: 'A2 聲音研究區', short: 'A2', color: '#3f6ea8', style: 'foam', lamp: 0xa9c8ff },
  A3:   { name: 'A3 記憶研究區', short: 'A3', color: '#d6d9d2', style: 'tile', lamp: 0xe8ffe8 },
  A4:   { name: 'A4 重度收容區', short: 'A4', color: '#a8452f', style: 'rust', lamp: 0xffa060 },
  A5:   { name: 'A5 中央控制室', short: 'A5', color: '#2fa86a', style: 'panel', lamp: 0x9dffc8 },
  DOOR: { name: '通道', short: '', color: '#555', style: 'metal', lamp: 0xffffff },
};

export const W = 66;
export const H = 50;

export function cellCenter(x, y) {
  return { x: (x + 0.5) * CELL, z: (y + 0.5) * CELL };
}

export function buildLayout() {
  const tile = new Uint8Array(W * H);        // 0 = 牆, 1 = 地板
  const area = new Array(W * H).fill(null);
  const doors = [];
  const entities = [];
  const signs = [];
  const lines = [];
  const idx = (x, y) => y * W + x;

  const rect = (x, y, w, h, a) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      tile[idx(i, j)] = 1; area[idx(i, j)] = a;
    }
  };
  const floor = (x, y, a) => rect(x, y, 1, 1, a);
  const door = (id, x, y, o) => {
    tile[idx(x, y)] = 1; area[idx(x, y)] = o.area || 'DOOR';
    doors.push({ id, x, y, req: o.req || null, label: o.label || '', kind: o.kind || 'secure',
      destructible: !!o.destructible, color: o.color || '#c9a227', sub: o.sub || '' });
  };
  // 實體：x, y 為格座標；ox/oy 為格內偏移（-0.5 ~ 0.5）
  const ent = (o) => { entities.push(o); return o; };
  const item = (id, it, x, y, o = {}) => ent({ id, type: 'item', item: it, x, y, ...o });
  const doc = (id, d, x, y, o = {}) => ent({ id, type: 'doc', doc: d, x, y, ...o });
  const con = (id, kind, x, y, o = {}) => ent({ id, type: 'console', kind, x, y, ...o });
  const sign = (x, y, dir, text, o = {}) => signs.push({ x, y, dir, text, ...o });

  // ---------------- A0 囚犯區與行政區 ----------------
  rect(2, 24, 11, 1, 'A0');
  rect(2, 20, 3, 3, 'A0');
  door('d_cell1', 3, 23, { area: 'A0', kind: 'cell', req: { flag: 'cell_open' }, label: '牢房 01' });
  rect(6, 20, 3, 3, 'A0');
  door('d_cell2', 7, 23, { area: 'A0', kind: 'cell', req: { flag: 'cell_open' }, label: '牢房 02' });
  rect(10, 19, 3, 4, 'A0'); floor(11, 23, 'A0');
  rect(3, 26, 6, 3, 'A0'); floor(5, 25, 'A0');
  door('d_a0', 13, 24, { req: { flag: 'intro_done' }, label: '中央走廊', sub: '封鎖解除後開放', color: '#8a8f96' });

  item('i_flashlight', 'flashlight', 3, 20, { ox: 0.25 });
  doc('doc_appoint', 'appoint', 2, 22, { oy: 0.2 });
  item('i_bat_c2', 'battery', 7, 21);
  doc('doc_diary', 'diary', 8, 20);
  item('i_L1', 'L1', 11, 19, { oy: 0.1 });
  con('c_guard', 'guard', 12, 21, { ox: 0.15 });
  item('i_med_g', 'medkit', 10, 22);
  doc('doc_manual', 'manual', 3, 27);
  item('i_chip_a0', 'chip', 8, 28);
  doc('doc_acb', 'acb', 8, 26);
  sign(3, 23, 's', '牢房 01'); sign(7, 23, 's', '牢房 02');
  sign(11, 23, 's', '警衛室'); sign(5, 25, 'n', '行政辦公室');

  // ---------------- 中央走廊與附屬房間 ----------------
  rect(14, 23, 40, 3, 'HUB');
  rect(16, 19, 4, 3, 'STO'); floor(17, 22, 'STO');
  door('d_vent', 17, 18, { area: 'HID', kind: 'vent', label: '通風口' });
  floor(17, 17, 'HID'); rect(16, 14, 4, 3, 'HID');
  rect(16, 27, 4, 3, 'MED'); floor(17, 26, 'MED');
  rect(36, 19, 3, 3, 'EVAC');
  door('d_evac', 37, 22, { req: { flag: 'control_restored' }, label: '撤離平台 B', sub: '基地控制恢復後開放', color: '#ffd36b' });

  sign(17, 22, 's', '儲藏室'); sign(17, 26, 'n', '醫療室');
  item('i_bat_s1', 'battery', 16, 19);
  item('i_bat_s2', 'battery', 19, 21, { supply: 'plus' });
  item('i_chip_s', 'chip', 19, 19);
  item('i_scrap_s', 'scrap', 16, 21, { supply: 'easy' });
  doc('doc_vent', 'ventnote', 18, 21);
  item('i_med_m1', 'medkit', 16, 27);
  item('i_med_m2', 'medkit', 19, 29, { supply: 'plus' });
  item('i_bat_m', 'battery', 18, 29);
  item('i_med_m3', 'medkit', 16, 29, { supply: 'easy' });
  item('i_chip_h', 'chip', 30, 25, { oy: 0.3 });
  doc('cf_5', 'cf5', 18, 15, { classified: true });
  item('i_med_hid', 'medkit', 16, 14);
  item('i_bat_hid', 'battery', 19, 16);
  ent({ id: 'exit_evac', type: 'exit', ending: 'normal', x: 37, y: 20, r: 1.6 });

  // ---------------- A1 能源研究區（索光者）----------------
  door('d_a1', 26, 22, { req: { key: 'L1' }, label: 'A1 能源研究區', sub: '需要第 1 級權限', color: '#c9a227' });
  rect(26, 3, 1, 19, 'A1');
  rect(22, 15, 3, 4, 'A1'); floor(25, 16, 'A1');            // 發射器 α 室
  rect(28, 14, 5, 4, 'A1'); floor(27, 15, 'A1');            // 發射器 β 室
  rect(22, 10, 16, 1, 'A1');                                // 東西走廊
  rect(22, 5, 3, 4, 'A1'); floor(23, 9, 'A1');              // 能源實驗室
  rect(34, 12, 4, 4, 'A1'); floor(35, 11, 'A1');            // 發射器 γ 室
  rect(29, 3, 8, 6, 'A1'); floor(32, 9, 'A1');              // 收容室

  doc('doc_lux', 'lux', 22, 5);
  item('i_luxpart', 'luxpart', 24, 8);
  con('emit_alpha', 'emitter', 22, 17, { emitter: 'alpha' });
  con('emit_beta', 'emitter', 32, 16, { emitter: 'beta' });
  con('emit_gamma', 'emitter', 37, 14, { emitter: 'gamma' });
  con('lux_lure', 'lux_lure', 30, 4);
  con('lux_lock', 'lux_lock', 30, 7);
  con('lux_breaker', 'breaker', 37, 10);
  con('feed_lux', 'feed', 22, 10, { creature: 'lux' });
  ent({ id: 'zone_lux', type: 'zone', creature: 'lux', x: 34, y: 5, r: 1.35 * CELL });
  item('i_bat_a1a', 'battery', 24, 15);
  item('i_bat_a1b', 'battery', 30, 14, { supply: 'plus' });
  item('i_med_a1', 'medkit', 36, 15);
  doc('cf_1', 'cf1', 29, 17, { classified: true });
  sign(25, 16, 'e', '發射器 α'); sign(27, 15, 'w', '發射器 β');
  sign(35, 11, 'n', '發射器 γ'); sign(23, 9, 's', '能源實驗室');
  sign(32, 9, 's', '收容室 LUX');

  // ---------------- A2 聲音研究區（回聲巢）----------------
  door('d_a2', 26, 26, { req: { key: 'L2' }, label: 'A2 聲音研究區', sub: '需要第 2 級權限', color: '#3f6ea8' });
  rect(26, 27, 1, 17, 'A2');
  rect(22, 29, 3, 4, 'A2'); floor(25, 30, 'A2');            // 聲音實驗室
  rect(28, 28, 6, 4, 'A2'); floor(27, 29, 'A2');            // 機械室
  rect(22, 37, 16, 1, 'A2');                                // 東西走廊
  rect(22, 39, 3, 4, 'A2'); floor(23, 38, 'A2');            // 滲水室
  rect(34, 33, 4, 3, 'A2'); floor(35, 36, 'A2');            // 通訊室
  rect(28, 39, 4, 3, 'A2'); floor(29, 38, 'A2');            // 合成室
  rect(33, 39, 5, 6, 'A2'); floor(35, 38, 'A2');            // 收容室

  item('i_recorder', 'recorder', 22, 29);
  doc('doc_echo', 'echo', 24, 32);
  con('feed_echo', 'feed', 22, 31, { creature: 'echo' });
  ent({ id: 'smp_machine', type: 'sample', sample: 'machine', x: 33, y: 28 });
  ent({ id: 'smp_water', type: 'sample', sample: 'water', x: 22, y: 42 });
  ent({ id: 'smp_signal', type: 'sample', sample: 'signal', x: 37, y: 35 });
  con('echo_synth', 'echo_synth', 28, 41);
  con('echo_play', 'echo_play', 33, 39);
  con('echo_lock', 'echo_lock', 33, 41);
  ent({ id: 'zone_echo', type: 'zone', creature: 'echo', x: 36, y: 43, r: 1.3 * CELL });
  ent({ id: 'decoy_valve', type: 'decoy', decoy: 'valve', x: 22, y: 37 });
  ent({ id: 'decoy_speaker', type: 'decoy', decoy: 'speaker', x: 37, y: 37 });
  ent({ id: 'decoy_motor', type: 'decoy', decoy: 'motor', x: 26, y: 43 });
  item('i_bat_a2', 'battery', 29, 31);
  item('i_med_a2a', 'medkit', 24, 40);
  item('i_med_a2b', 'medkit', 37, 33, { supply: 'plus' });
  item('i_chip_a2', 'chip', 30, 41);
  doc('cf_2', 'cf2', 24, 42, { classified: true });
  sign(25, 30, 'e', '聲音實驗室'); sign(27, 29, 'w', '機械室');
  sign(23, 38, 'n', '滲水室'); sign(35, 36, 's', '通訊室');
  sign(29, 38, 'n', '合成室'); sign(35, 38, 'n', '收容室 ECHO');

  // ---------------- A3 記憶研究區（空白）----------------
  door('d_a3', 44, 22, { req: { key: 'L3' }, label: 'A3 記憶研究區', sub: '需要第 3 級權限', color: '#d6d9d2' });
  rect(44, 3, 1, 19, 'A3');
  rect(40, 7, 16, 1, 'A3');
  rect(40, 15, 16, 1, 'A3');
  rect(55, 7, 1, 9, 'A3');
  rect(40, 17, 3, 4, 'A3'); floor(43, 18, 'A3');            // 3-01
  rect(46, 17, 4, 4, 'A3'); floor(45, 18, 'A3');            // 3-02
  rect(40, 9, 3, 5, 'A3'); floor(43, 11, 'A3');             // 3-03
  rect(46, 9, 4, 5, 'A3'); floor(45, 11, 'A3');             // 3-04（記憶重建終端）
  rect(51, 9, 3, 5, 'A3'); floor(52, 8, 'A3');              // 3-05
  rect(40, 2, 3, 4, 'A3'); floor(41, 6, 'A3');              // 3-06
  rect(51, 17, 4, 4, 'A3'); floor(52, 16, 'A3');            // 3-07（高壓電陷阱）
  rect(47, 1, 6, 5, 'A3'); floor(49, 6, 'A3');              // 收容室

  doc('doc_blank', 'blank', 40, 9);
  doc('mem_1', 'mem1', 40, 20, { paper: true });
  doc('mem_2', 'mem2', 40, 2, { paper: true });
  doc('mem_3', 'mem3', 53, 13, { paper: true });
  con('blank_mem', 'blank_mem', 49, 11);
  con('blank_feed', 'blank_feedsys', 52, 2);
  con('blank_lock', 'blank_lock', 47, 4);
  con('feed_blank', 'feed', 49, 20, { creature: 'blank' });
  ent({ id: 'zone_blank', type: 'zone', creature: 'blank', x: 50, y: 2, r: 1.3 * CELL });
  for (let j = 17; j <= 20; j++) for (let i = 51; i <= 54; i++) {
    if (!(i === 52 && j === 17)) ent({ id: `trap_${i}_${j}`, type: 'trap', x: i, y: j });
  }
  item('i_bat_a3', 'battery', 42, 13);
  item('i_med_a3', 'medkit', 46, 20);
  item('i_chip_a3', 'chip', 48, 9);
  item('i_med_a3b', 'medkit', 42, 17, { supply: 'plus' });
  doc('cf_3', 'cf3', 42, 5, { classified: true });
  // 電子房號（可被空白竄改）
  sign(43, 18, 'e', '3-01', { electronic: true, room: '3-01' });
  sign(45, 18, 'w', '3-02', { electronic: true, room: '3-02' });
  sign(43, 11, 'e', '3-03', { electronic: true, room: '3-03' });
  sign(45, 11, 'w', '3-04', { electronic: true, room: '3-04' });
  sign(52, 8, 'n', '3-05', { electronic: true, room: '3-05' });
  sign(41, 6, 's', '3-06', { electronic: true, room: '3-06' });
  sign(52, 16, 'n', '3-07', { electronic: true, room: '3-07' });
  sign(49, 6, 's', '收容室 BLANK', { electronic: true, room: '收容室' });
  // 電子出口指示（可被竄改）：face 為看板面向的方向
  sign(44, 15, 'face_n', '出口 ↓ 直走', { electronic: true, exit: true, fake: '出口 → 右轉' });
  sign(44, 7, 'face_n', '出口 ↓ 直走', { electronic: true, exit: true, fake: '出口 → 右轉' });
  sign(53, 15, 'face_w', '出口 ← 往回走', { electronic: true, exit: true, fake: '出口 ↓ 進入 3-07' });
  // 實體地面標記（永遠可靠）
  lines.push({ from: [44, 21], to: [45, 11], color: '#e8c33a', label: '黃線：記憶重建終端 3-04' });
  lines.push({ from: [44, 21], to: [49, 6], color: '#4aa3ff', label: '藍線：收容室' });
  lines.push({ from: [52, 16], to: [44, 21], color: '#ff4040', label: '紅線：出口' });

  // ---------------- A4 重度收容區（永飢者）----------------
  door('d_a4', 44, 26, { req: { key: 'L4' }, label: 'A4 重度收容區', sub: '需要第 4 級權限', color: '#a8452f' });
  rect(44, 27, 1, 19, 'A4');
  rect(40, 33, 16, 1, 'A4');
  rect(40, 41, 16, 1, 'A4');
  rect(55, 33, 1, 9, 'A4');
  rect(40, 33, 1, 9, 'A4');
  rect(41, 28, 2, 3, 'A4');                                 // 維修避難所（強化門）
  door('d_bunker', 43, 29, { area: 'A4', kind: 'heavy', label: '維修避難所', sub: '強化防爆門', color: '#6a6a6a' });
  rect(46, 28, 3, 3, 'A4');                                 // 避難室 S1（可被吞噬）
  door('d_s1', 45, 29, { area: 'A4', kind: 'heavy', destructible: true, label: '避難室 S1', color: '#8a5a3a' });
  rect(46, 35, 4, 4, 'A4'); floor(45, 36, 'A4');            // 重力發電機室
  rect(51, 35, 3, 4, 'A4'); floor(52, 34, 'A4');            // 製造實驗室
  rect(41, 43, 2, 3, 'A4');                                 // 避難室 S2（可被吞噬）
  door('d_s2', 42, 42, { area: 'A4', kind: 'heavy', destructible: true, label: '避難室 S2', color: '#8a5a3a' });
  rect(51, 43, 3, 3, 'A4'); floor(52, 42, 'A4');            // 零件倉庫
  rect(46, 43, 4, 4, 'A4'); floor(45, 44, 'A4'); floor(48, 42, 'A4'); // 重力收容區

  doc('doc_maw', 'maw', 41, 28);
  item('i_med_a4a', 'medkit', 42, 28);
  item('i_gen1', 'genpart', 42, 30);
  item('i_scrap1', 'scrap', 41, 30);
  item('i_gen2', 'genpart', 41, 45);
  item('i_gen3', 'genpart', 53, 45);
  item('i_scrap2', 'scrap', 53, 43);
  item('i_scrap3', 'scrap', 51, 36, { supply: 'plus' });
  item('i_bat_a4', 'battery', 46, 38);
  item('i_med_a4b', 'medkit', 51, 45, { supply: 'plus' });
  doc('cf_4', 'cf4', 46, 30, { classified: true });
  con('feed_maw', 'feed', 48, 30, { creature: 'maw' });
  con('maw_gen', 'maw_gen', 49, 37);
  con('maw_fab', 'maw_fab', 53, 37);
  con('maw_pad', 'maw_pad', 47, 44, { ox: 0.5, oy: 0.5, noCollide: true });
  con('maw_field', 'maw_field', 46, 46);
  con('maw_lock1', 'maw_lock', 46, 43, { lock: 1 });
  con('maw_lock2', 'maw_lock', 49, 43, { lock: 2 });
  con('maw_lock3', 'maw_lock', 49, 46, { lock: 3 });
  con('maw_power', 'maw_power', 44, 45);
  ent({ id: 'zone_maw', type: 'zone', creature: 'maw', x: 47, y: 44, ox: 0.5, oy: 0.5, r: 1.2 * CELL });
  const edibles = [[50, 33], [40, 37], [55, 37], [47, 41], [44, 31], [52, 41], [48, 38], [53, 35], [41, 33]];
  edibles.forEach(([x, y], i) => ent({ id: `edible_${i}`, type: 'edible', x, y }));
  sign(45, 36, 'w', '重力發電機'); sign(52, 34, 'n', '製造實驗室');
  sign(52, 42, 'n', '零件倉庫'); sign(45, 44, 'w', '重力收容區');

  // ---------------- A5 中央控制室 ----------------
  door('d_a5', 54, 24, { req: { key: 'LC' }, label: 'A5 中央控制室', sub: '需要中央控制權限', color: '#2fa86a' });
  rect(55, 24, 1, 1, 'A5');
  rect(56, 21, 6, 7, 'A5');
  rect(63, 21, 2, 3, 'A5');
  door('d_office', 62, 22, { area: 'A5', req: { flag: 'control_restored' }, label: '指揮官辦公室', color: '#2fa86a' });
  rect(63, 26, 2, 3, 'A5');
  door('d_shaft', 62, 27, { area: 'A5', req: { key: 'PASS' }, label: '維修豎井', sub: '需要緊急通行證', color: '#ff4040' });
  con('central', 'central', 61, 24);
  item('i_pass', 'PASS', 64, 21);
  doc('doc_commander', 'commander', 63, 23);
  ent({ id: 'exit_secret', type: 'exit', ending: 'true', x: 64, y: 28, r: 1.4 });

  // ---------------- 起點 ----------------
  const start = { x: 3, y: 21, yaw: Math.PI };

  return { W, H, tile, area, doors, entities, signs, lines, start, idx };
}

// 檢查點位置（進入區域時的自動存檔點）
export const CHECKPOINTS = {
  start: { x: 3, y: 21, yaw: Math.PI },
  hub: { x: 15, y: 24, yaw: -Math.PI / 2 },
  A1: { x: 26, y: 21, yaw: 0 },
  A2: { x: 26, y: 27, yaw: Math.PI },
  A3: { x: 44, y: 21, yaw: 0 },
  A4: { x: 44, y: 27, yaw: Math.PI },
  A5: { x: 55, y: 24, yaw: -Math.PI / 2 },
};
