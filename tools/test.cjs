// =============================================================
// 自動化測試：以真實遊戲系統（移動、碰撞、門禁、解謎介面、怪物 AI）
// 從起始牢房一路玩到結局，並測試存檔、怪物機制、離線、手機操作等
// 執行：npm run build && npm test
// =============================================================
const { chromium, devices } = require('playwright');
const path = require('path');

const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const results = [];
let currentSuite = '';
function ok(name, cond, detail = '') { results.push({ suite: currentSuite, name, pass: !!cond, detail }); console.log(`${cond ? '✅' : '❌'} [${currentSuite}] ${name}${detail ? ' — ' + detail : ''}`); }

// 注入頁面的測試輔助函式
const HELPERS = () => {
  const g = window.__DUDU; const CELL = 3;
  const cc = (x, y) => ({ x: (x + 0.5) * CELL, z: (y + 0.5) * CELL });
  const log = [];
  function face(x, z) { const p = g.player.pos; g.player.yaw = Math.atan2(-(x - p.x), -(z - p.z)); g.player.pitch = 0; }
  function closeUi() { const b = document.querySelector('#r-close,#pz-close,#iv-close,#j-close,#mp-close'); if (b) b.click(); else g.closeModal(); }
  function sim(sec, until) {
    const n = Math.ceil(sec / 0.05);
    for (let i = 0; i < n; i++) {
      if (g.mode === 'modal') closeUi();
      if (g.mode !== 'playing') return g.mode;
      g.step(0.05);
      if (until && until()) return true;
    }
    return false;
  }
  function walkTo(tx, ty, final = null, stopDist = 0.45, maxSec = 150) {
    const G = g.grid;
    const pass = (x, y) => {
      if (!G.isFloor(x, y)) return false;
      const d = G.doorAt.get(y * G.W + x); if (!d || d.isPassable()) return true;
      return g.ia.doorReqOk(d) || d.def.kind === 'heavy' || d.def.kind === 'vent';
    };
    const [sx, sy] = g.player.cell();
    const p = G.findPath(sx, sy, tx, ty, pass, 50000);
    if (!p) throw new Error(`沒有路徑可到 (${tx},${ty})`);
    const target = final || cc(tx, ty);
    let i = Math.min(1, p.length - 1), t = 0, lastCheck = 0, last = { ...g.player.pos };
    try {
      g.input.keys.add('KeyW');
      while (true) {
        if (g.mode === 'modal') closeUi();
        if (g.mode !== 'playing') throw new Error('模式變為 ' + g.mode);
        const isLast = i >= p.length - 1;
        if (!isLast) {
          const [cx, cy] = p[i]; const d = G.doorAt.get(cy * G.W + cx);
          if (d && !d.isPassable()) {
            g.input.keys.delete('KeyW'); face(d.mesh.position.x, d.mesh.position.z);
            g.ia.door(d); sim(d.def.kind === 'vent' ? 2 : 1.3);
            if (!d.isPassable()) throw new Error('門無法開啟：' + d.id);
            log.push('開門 ' + d.id);
            g.input.keys.add('KeyW');
          }
        }
        const wp = isLast ? target : cc(p[i][0], p[i][1]);
        face(wp.x, wp.z);
        g.step(0.05); t += 0.05;
        const pd = Math.hypot(wp.x - g.player.pos.x, wp.z - g.player.pos.z);
        if (isLast && pd < stopDist) break;
        if (!isLast && pd < 1.0) i++;
        if (t - lastCheck > 1.2) {
          if (Math.hypot(g.player.pos.x - last.x, g.player.pos.z - last.z) < 0.25) { if (isLast && pd < 1.6) break; g.player.yaw += (Math.random() - 0.5) * 2.5; for (let k = 0; k < 8; k++) g.step(0.05); }
          last = { ...g.player.pos }; lastCheck = t;
        }
        if (t > maxSec) throw new Error(`走路逾時：目標 (${tx},${ty})，目前 ${g.player.cell()}`);
      }
    } finally { g.input.keys.delete('KeyW'); }
    return t;
  }
  // 走到物件旁、面向它，透過真正的互動焦點系統按下 E
  function use(id, opts = {}) {
    const o = g.world.byId[id]; if (!o) throw new Error('找不到物件 ' + id);
    walkTo(Math.floor(o.x / CELL), Math.floor(o.z / CELL), { x: o.x, z: o.z }, opts.dist || 1.5);
    face(o.x, o.z); g.updateFocus();
    if (g.focus !== o) {
      // 嘗試從稍微不同的角度
      for (let k = 0; k < 8 && g.focus !== o; k++) { g.player.yaw += 0.15 * (k % 2 ? -k : k); g.updateFocus(); }
      face(o.x, o.z); g.updateFocus();
    }
    const focused = g.focus === o;
    const prompt = focused ? g.ia.prompt(o) : null;
    if (focused) { g.input.actions.push('interact'); g.step(0.05); }
    else { g.ia.interact(o); }
    if (opts.channel) sim(opts.channel + 0.4);
    return { focused, prompt };
  }
  function click(sel) { const el = document.querySelector(sel); if (!el) throw new Error('找不到按鈕 ' + sel); el.click(); }
  function puzzle(order) {
    for (const id of order) click(`.pz[data-id="${id}"]`);
    click('#pz-ok');
    const msg = document.querySelector('#screen p.good, #screen p.warn');
    return msg ? msg.textContent : '';
  }
  function st() { const s = g.state; return { mode: g.mode, cell: g.player.cell(), hp: s.player.hp, time: s.timeLeft, keys: Object.keys(s.keys).filter(k => s.keys[k]), contained: Object.fromEntries(Object.entries(s.creatures).map(([k, v]) => [k, v.contained])) }; }
  window.T = { g, cc, face, sim, walkTo, use, click, puzzle, st, closeUi, log };
};

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...opts });
  const page = await ctx.newPage();
  page.errors = [];
  page.requests = [];
  page.on('pageerror', e => page.errors.push(e.message + ' @ ' + (e.stack || '').split('\n')[1]));
  page.on('console', m => { if (m.type() === 'error') page.errors.push('console: ' + m.text()); });
  page.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) page.requests.push(r.url()); });
  await page.goto(URL);
  await page.waitForTimeout(300);
  return page;
}

async function startGame(page, name = '測試員', diff = 'normal') {
  await page.click('#m-new'); await page.fill('#ng-name', name);
  await page.check(`input[name=diff][value=${diff}]`);
  await page.click('#ng-go');
  await page.click('#in-skip'); await page.click('#in-start');
  await page.waitForTimeout(200);
  await page.evaluate(HELPERS);
  await page.evaluate(() => { T.g.manualStep = true; });
}

async function run() {
  const browser = await chromium.launch({ args: ARGS });

  // =========================================================
  currentSuite = '完整通關';
  {
    const page = await newPage(browser);
    ok('主選單顯示', await page.isVisible('#m-new'));
    await startGame(page);
    const r = await page.evaluate(() => {
      const out = {}; const g = T.g;
      g.godMode = true; // 只為了驗證路線可完成；怪物機制另外測試
      T.sim(9);
      out.cellOpen = !!g.state.flags.cell_open && g.world.doorById.d_cell1.isPassable();
      out.flash = T.use('i_flashlight'); out.hasFlash = !!g.state.keys.flashlight;
      g.input.actions.push('flashlight'); g.step();
      out.flashOn = g.state.player.flashlight;
      out.L1 = T.use('i_L1'); out.countdown = g.state.countdown; out.intro = !!g.state.flags.intro_done;
      return out;
    });
    ok('序章：牢房門斷電開啟', r.cellOpen);
    ok('拾取手電筒（透過互動焦點）', r.hasFlash && r.flash.focused, r.flash.prompt);
    ok('手電筒可開啟', r.flashOn);
    ok('取得第 1 級通行卡並啟動倒數', r.countdown && r.intro && r.L1.focused);

    // ---- A1 索光者 ----
    const a1 = await page.evaluate(() => {
      const g = T.g, F = g.state.flags, o = {};
      T.walkTo(26, 21); o.inA1 = g.player.lastArea;
      o.doc = T.use('doc_lux'); T.closeUi(); o.docRead = g.state.docs.includes('lux');
      o.part = T.use('i_luxpart'); o.hasPart = !!g.state.quest.luxpart;
      T.use('emit_gamma', { channel: 1.8 }); o.installed = !!F.lux_part_installed;
      T.use('emit_alpha'); o.wrongReset = (F.lux_seq || []).length === 0; // 錯誤順序：α 先啟動
      T.use('emit_beta'); T.use('emit_gamma'); T.use('emit_alpha');
      o.emitDone = !!F.lux_emitters_done;
      T.use('lux_lure'); o.lure = !!F.lux_lure;
      const lux = g.creatures.lux;
      T.walkTo(30, 8);
      o.reached = T.sim(90, () => lux.inZone());
      T.use('lux_lock');
      o.contained = g.state.creatures.lux.contained; o.L2 = !!g.state.keys.L2;
      o.save = JSON.parse(localStorage.getItem('dudu_game_save_v1') || 'null');
      return o;
    });
    ok('進入 A1', a1.inA1 === 'A1');
    ok('閱讀研究檔案 LUX', a1.docRead && a1.doc.focused);
    ok('取得並安裝發射器零件', a1.hasPart && a1.installed);
    ok('錯誤順序會重設發射器', a1.wrongReset);
    ok('正確順序（β→γ→α）完成同步', a1.emitDone);
    ok('啟動餵養光源', a1.lure);
    ok('索光者被餵養光源吸引進入收容範圍', a1.reached === true);
    ok('收容索光者並取得第 2 級通行卡', a1.contained && a1.L2);
    ok('收容後自動存檔', a1.save && a1.save.state.creatures.lux.contained && a1.save.state.checkpoint === 'A1');

    // ---- A2 回聲巢 ----
    const a2 = await page.evaluate(() => {
      const g = T.g, F = g.state.flags, Q = g.state.quest, o = {};
      T.use('i_recorder'); o.rec = !!g.state.keys.recorder;
      T.use('doc_echo'); T.closeUi();
      for (const s of ['smp_machine', 'smp_water', 'smp_signal']) T.use(s, { channel: 3.2 });
      o.samples = ['machine', 'water', 'signal'].every(k => Q['smp_' + k]);
      T.use('echo_synth');
      o.wrongMsg = T.puzzle(['machine', 'water', 'signal']);
      o.rightMsg = T.puzzle(['water', 'signal', 'machine']);
      T.click('#pz-close'); o.newsound = !!Q.newsound;
      T.use('echo_play'); o.playing = !!F.echo_playing;
      const echo = g.creatures.echo;
      T.walkTo(33, 40);
      o.reached = T.sim(70, () => echo.inZone());
      T.use('echo_lock');
      o.contained = g.state.creatures.echo.contained; o.L3 = !!g.state.keys.L3;
      return o;
    });
    ok('取得聲音錄製器', a2.rec);
    ok('錄製三種聲音（需保持靜止）', a2.samples);
    ok('錯誤的合成順序被拒絕', /已有此組合/.test(a2.wrongMsg), a2.wrongMsg);
    ok('正確合成新聲音', a2.newsound, a2.rightMsg);
    ok('回聲巢被新聲音吸引進入收容範圍', a2.playing && a2.reached === true);
    ok('收容回聲巢並取得第 3 級通行卡', a2.contained && a2.L3);

    // ---- A3 空白 ----
    const a3 = await page.evaluate(() => {
      const g = T.g, F = g.state.flags, o = {};
      T.walkTo(44, 20); T.sim(5);
      o.signsTampered = g.world.signs.some(s => s.def.electronic && s.shown !== s.def.text);
      T.use('doc_blank'); T.closeUi();
      for (const id of ['mem_1', 'mem_2', 'mem_3']) { T.use(id); T.closeUi(); }
      o.mems = ['mem1', 'mem2', 'mem3'].every(d => g.state.docs.includes(d));
      T.use('blank_mem');
      o.msg = T.puzzle(['1C9', '7F2', 'B40']); T.click('#pz-close');
      o.memDone = !!F.blank_mem_done;
      T.use('blank_feed'); o.feed = !!F.blank_feed;
      const b = g.creatures.blank;
      T.walkTo(47, 4, null, 0.45);
      o.reached = T.sim(70, () => b.inZone());
      T.use('blank_lock');
      o.contained = g.state.creatures.blank.contained; o.L4 = !!g.state.keys.L4;
      o.signsRestored = g.world.signs.every(s => s.shown === s.def.text);
      return o;
    });
    ok('空白竄改電子看板', a3.signsTampered);
    ok('收集三份紙本記憶紀錄', a3.mems);
    ok('記憶重建（依紙本日期）成功', a3.memDone, a3.msg);
    ok('空白被知識餵養系統吸引進入收容範圍', a3.feed && a3.reached === true);
    ok('收容空白並取得第 4 級通行卡', a3.contained && a3.L4);
    ok('收容後看板恢復正確', a3.signsRestored);

    // ---- A4 永飢者 ----
    const a4 = await page.evaluate(() => {
      const g = T.g, F = g.state.flags, Q = g.state.quest, o = {};
      T.use('doc_maw'); T.closeUi();
      for (const id of ['i_gen1', 'i_gen2', 'i_gen3']) T.use(id);
      o.parts = Q.genpart;
      T.use('maw_gen', { channel: 3.5 }); o.gen = !!F.maw_gen_fixed;
      T.use('maw_fab', { channel: 2.5 }); o.bait = !!Q.hdbait;
      T.use('maw_pad'); o.placed = !!F.maw_bait_placed;
      const m = g.creatures.maw;
      T.walkTo(46, 46);
      o.fieldEarly = g.ia.prompt(g.world.byId.maw_field);
      o.reached = T.sim(120, () => m.inZone());
      T.use('maw_field'); o.field = g.fieldActive && m.held;
      for (const i of [1, 2, 3]) T.use('maw_lock' + i);
      o.locked = !!F.maw_locked;
      o.fieldLeft = g.fieldT;
      T.use('maw_power', { channel: 2.0 });
      o.contained = g.state.creatures.maw.contained; o.LC = !!g.state.keys.LC;
      return o;
    });
    ok('收集 3 個發電機零件', a4.parts === 3);
    ok('修復重力發電機', a4.gen);
    ok('製造並放置高密度物質誘餌', a4.bait && a4.placed);
    ok('永飢者被誘餌吸引進入重力場', a4.reached === true);
    ok('重力場束縛永飢者', a4.field);
    ok('重力場時間內完成三道收容鎖', a4.locked, `剩餘 ${a4.fieldLeft?.toFixed(1)} 秒`);
    ok('切斷能源完成收容，取得中央控制權限', a4.contained && a4.LC);

    // ---- A5 結局 ----
    const a5 = await page.evaluate(() => {
      const g = T.g, F = g.state.flags, o = {};
      T.use('central', { channel: 2.5 });
      o.restored = !!F.control_restored;
      for (let i = 0; i < 60 && g.mode === 'playing'; i++) g.step(0.05);
      o.killModal = g.mode === 'modal' && !!document.querySelector('#r-close');
      T.closeUi(); o.seen = !!F.killlist_seen;
      T.use('i_pass'); o.pass = !!g.state.keys.PASS;
      o.timeLeft = g.state.timeLeft;
      try { T.walkTo(64, 28, null, 0.4); } catch (e) { if (g.mode !== 'ending') throw e; }
      T.sim(1);
      o.mode = g.mode;
      o.endingShown = !!document.querySelector('#screen .intro, #screen .ending');
      o.text = document.querySelector('#screen').innerText.slice(0, 40);
      return o;
    });
    ok('恢復基地控制', a5.restored);
    ok('顯示機密銷毀名單', a5.killModal && a5.seen);
    ok('取得緊急通行證', a5.pass);
    ok('從維修豎井逃離 → 真結局', a5.mode === 'ending' && a5.endingShown, a5.text);
    ok('在倒數內完成（普通難度）', a5.timeLeft > 0, `剩餘 ${Math.floor(a5.timeLeft / 60)} 分 ${Math.floor(a5.timeLeft % 60)} 秒`);
    ok('通關後存檔清除', await page.evaluate(() => localStorage.getItem('dudu_game_save_v1') === null));
    ok('無頁面錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
    ok('離線：無任何外部網路請求', page.requests.length === 0, page.requests.slice(0, 3).join(', '));
    await page.context().close();
  }

  // =========================================================
  currentSuite = '存檔';
  {
    const page = await newPage(browser);
    await startGame(page);
    await page.evaluate(() => { const g = T.g; g.godMode = true; T.sim(9); T.use('i_flashlight'); T.use('i_L1'); T.use('i_bat_c2'); T.walkTo(20, 24); });
    const before = await page.evaluate(() => ({ save: !!localStorage.getItem('dudu_game_save_v1'), cp: JSON.parse(localStorage.getItem('dudu_game_save_v1')).state.checkpoint }));
    ok('進入新區域自動存檔', before.save && before.cp === 'hub', before.cp);
    await page.reload(); await page.waitForTimeout(300);
    ok('重新開啟後可選擇繼續遊戲', await page.isEnabled('#m-cont'));
    await page.click('#m-cont'); await page.waitForTimeout(300);
    await page.evaluate(HELPERS);
    const after = await page.evaluate(() => ({ st: T.st(), slots: T.g.state.slots, area: T.g.player.lastArea, flags: T.g.state.flags }));
    ok('讀檔後恢復通行卡與道具', after.st.keys.includes('L1') && after.st.keys.includes('flashlight') && after.slots.includes('battery'));
    ok('讀檔後位置在檢查點（中央走廊）', after.area === 'HUB', JSON.stringify(after.st.cell));
    ok('讀檔後倒數持續', after.flags.intro_done === true);
    // 損壞的存檔
    await page.evaluate(() => localStorage.setItem('dudu_game_save_v1', '{broken json'));
    await page.reload(); await page.waitForTimeout(300);
    const corrupt = await page.evaluate(() => ({ cont: document.querySelector('#m-cont').disabled, warn: document.body.innerText.includes('損壞') }));
    ok('損壞的存檔不會讓遊戲無法啟動', corrupt.cont && corrupt.warn);
    await page.evaluate(() => localStorage.setItem('dudu_game_save_v1', JSON.stringify({ v: 1, state: { name: 'x' } })));
    await page.reload(); await page.waitForTimeout(300);
    ok('格式不完整的存檔被拒絕', await page.evaluate(() => document.querySelector('#m-cont').disabled));
    // 已收容的怪物不會重生
    await page.evaluate(() => localStorage.clear());
    await page.reload(); await page.waitForTimeout(200);
    await startGame(page);
    const re = await page.evaluate(() => {
      const g = T.g; g.godMode = true;
      g.state.creatures.lux.contained = true; g.state.keys.L1 = g.state.keys.L2 = g.state.keys.flashlight = true;
      g.state.flags.intro_done = g.state.flags.cell_open = true; g.state.countdown = true;
      g.saveCheckpoint('A1', true);
      return true;
    });
    await page.reload(); await page.waitForTimeout(300);
    await page.click('#m-cont'); await page.waitForTimeout(300); await page.evaluate(HELPERS);
    const re2 = await page.evaluate(() => { const g = T.g; g.manualStep = true; T.sim(5); const l = g.creatures.lux; return { state: l.state, inZone: l.inZone(), contained: l.contained }; });
    ok('已收容的怪物讀檔後留在收容室', re && re2.contained && re2.inZone && re2.state === '已收容', JSON.stringify(re2));
    ok('無頁面錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
    await page.context().close();
  }

  // =========================================================
  currentSuite = '怪物機制';
  {
    const page = await newPage(browser);
    await startGame(page);
    const r = await page.evaluate(() => {
      const g = T.g, o = {}; g.godMode = true;
      const S = g.state; S.flags.cell_open = S.flags.intro_done = true; S.keys.L1 = S.keys.L2 = S.keys.L3 = S.keys.L4 = S.keys.flashlight = true;
      // ---- 索光者：黑暗中追蹤、燈光阻擋、手電筒逼退 ----
      const lux = g.creatures.lux;
      T.walkTo(26, 13);
      for (const lamp of g.world.lamps) if (lamp.area === 'A1') g.world.setLamp(lamp, false); // 全暗
      lux.pos.x = 26.5 * 3; lux.pos.z = 8.5 * 3;
      T.sim(3);
      o.luxChase = lux.state === '追蹤';
      const d0 = lux.playerDist(); T.sim(1.5); o.luxCloser = lux.playerDist() < d0;
      // 手電筒照射
      g.state.player.flashlight = true; g.state.player.battery = 100;
      T.face(lux.pos.x, lux.pos.z); g.player.pitch = Math.atan2(1.8 - g.player.eye, lux.playerDist());
      T.sim(0.2); o.luxRepelled = lux.state === '警戒';
      T.sim(4); g.state.player.flashlight = false;
      // 燈光：恢復斷路器後站在燈下
      g.breakerCd = 0; T.use('lux_breaker');
      o.lampsBack = g.world.lamps.filter(l => l.area === 'A1' && l.on).length;
      T.walkTo(36, 10);
      o.playerLit = g.world.isLitAt(g.player.pos.x, g.player.pos.z);
      let hitsBefore = 0; const dmg = g.player.damage.bind(g.player); g.player.damage = (a, s) => { hitsBefore++; return false; };
      lux.pos.x = 26.5 * 3; lux.pos.z = 12.5 * 3; lux.setState('巡邏'); lux.lastSeen = null;
      T.sim(10);
      o.luxHitsInLight = hitsBefore; g.player.damage = dmg;
      // ---- 回聲巢：跑步被聽見，蹲下安靜 ----
      const echo = g.creatures.echo;
      T.walkTo(26, 34);
      echo.pos.x = 26.5 * 3; echo.pos.z = 41.5 * 3; echo.setState('巡邏'); echo.heard = null; echo.path = null;
      g.player.crouch = true; g.input.crouchToggled = true;
      const quietHeard = []; T.face(26.5 * 3, 29 * 3); g.input.keys.add('KeyW'); T.sim(1.5); g.input.keys.delete('KeyW');
      o.echoQuiet = echo.state !== '追蹤' && echo.state !== '調查';
      g.input.crouchToggled = false; g.player.crouch = false;
      T.face(26.5 * 3, 42 * 3); g.input.keys.add('KeyW'); g.input.keys.add('ShiftLeft'); T.sim(1.0); g.input.keys.delete('KeyW'); g.input.keys.delete('ShiftLeft');
      o.echoHeard = echo.state === '追蹤' || echo.state === '調查';
      // 聲音誘餌
      echo.setState('巡邏'); echo.heard = null;
      g.decoyCd = {}; T.use('decoy_speaker');
      T.sim(4);
      o.echoDecoy = echo.heard && Math.hypot(echo.heard.x - g.world.byId.decoy_speaker.x, echo.heard.z - g.world.byId.decoy_speaker.z) < 1;
      // ---- 空白：竄改、紙本不變 ----
      T.walkTo(44, 18);
      const blank = g.creatures.blank;
      g.blankTamper('signs');
      o.exitFaked = g.world.signs.filter(s => s.def.exit).every(s => s.shown === s.def.fake);
      g.blankTamper('dudu'); o.duduCorrupt = document.querySelector('#h-dialog').className.includes('corrupt') || g.ui.dialogQ.some(d => d.corrupt);
      o.paperIntact = !!g.world.byId.mem_1 && g.world.byId.mem_1.def.doc === 'mem1';
      blank.pos.x = 44.5 * 3; blank.pos.z = 14.5 * 3; blank.dir = 0; blank.setState('巡邏');
      blank.dir = Math.atan2(g.player.pos.x - blank.pos.x, g.player.pos.z - blank.pos.z);
      T.sim(0.5); o.blankSees = blank.state === '追蹤';
      // 陷阱：高壓電會造成傷害
      g.godMode = false; const hp0 = g.state.player.hp;
      T.walkTo(52, 16); g.player.pos.x = 52.5 * 3; g.player.pos.z = 18.5 * 3; T.sim(0.5);
      o.trapDmg = hp0 - g.state.player.hp; g.state.player.hp = 100; g.godMode = true;
      g.player.pos.x = 52.5 * 3; g.player.pos.z = 15.5 * 3;
      // ---- 永飢者：吞噬廢料、強化門不可破壞、可破壞門會被吞噬 ----
      const maw = g.creatures.maw;
      T.walkTo(44, 30);
      const s0 = maw.cs.growth;
      const edible = g.world.edibles.find(e => !e.removed);
      maw.pos.x = edible.x + 1; maw.pos.z = edible.z; maw.startEat({ kind: 'edible', obj: edible, x: edible.x, z: edible.z }, 0.1);
      T.sim(0.5); o.mawAte = edible.removed && maw.cs.growth > s0;
      // 躲進維修避難所（強化門）
      T.walkTo(41, 29);
      const bunker = g.world.doorById.d_bunker;
      if (bunker.open) { T.face(bunker.mesh.position.x, bunker.mesh.position.z); g.ia.door(bunker); T.sim(1.5); }
      o.bunkerClosed = !bunker.isPassable();
      maw.pos.x = 44.5 * 3; maw.pos.z = 31.5 * 3; maw.setState('追蹤'); maw.lastSeen = { x: g.player.pos.x, z: g.player.pos.z }; maw.path = null;
      g.state.creatures.maw.hunger = 90;
      T.sim(12);
      o.bunkerSafe = !bunker.eaten && !g.state.doors.d_bunker;
      // 可破壞的 S1 門
      g.ia.door(bunker); T.sim(1.5);
      T.walkTo(47, 29);
      const s1 = g.world.doorById.d_s1;
      if (s1.open) { T.face(s1.mesh.position.x, s1.mesh.position.z); g.ia.door(s1); T.sim(1.5); }
      o.s1Closed = !s1.isPassable();
      maw.pos.x = 44.5 * 3; maw.pos.z = 31.5 * 3; maw.setState('追蹤'); maw.lastSeen = { x: g.player.pos.x, z: g.player.pos.z }; maw.path = null; maw.eatTarget = null;
      T.sim(20, () => s1.eaten);
      o.s1Eaten = s1.eaten;
      o.keyItemsSafe = !g.world.edibles.some(e => e.def.item);
      // ---- 飢餓系統 ----
      const h0 = g.state.creatures.echo.hunger; T.sim(10); o.hungerRises = g.state.creatures.echo.hunger > h0;
      g.state.feedCd = {}; T.walkTo(48, 29); const hm = g.state.creatures.maw.hunger; T.use('feed_maw'); o.feedLowers = g.state.creatures.maw.hunger <= hm - 24;
      T.use('feed_maw'); o.feedCooldown = g.state.creatures.maw.hunger > hm - 30;
      return o;
    });
    ok('索光者追蹤黑暗中的玩家', r.luxChase && r.luxCloser);
    ok('手電筒照射逼退索光者', r.luxRepelled);
    ok('斷路器恢復照明', r.lampsBack > 5, `${r.lampsBack} 盞`);
    ok('站在燈光下不會被索光者攻擊', r.playerLit && r.luxHitsInLight === 0, `受到 ${r.luxHitsInLight} 次攻擊`);
    ok('蹲下移動不會被回聲巢聽見', r.echoQuiet);
    ok('跑步會被回聲巢聽見', r.echoHeard);
    ok('聲音誘餌吸引回聲巢', r.echoDecoy);
    ok('空白竄改出口指示', r.exitFaked);
    ok('空白竄改嘟嘟訊息', r.duduCorrupt);
    ok('紙本紀錄不受影響', r.paperIntact);
    ok('空白以視線發現玩家', r.blankSees);
    ok('3-07 高壓電造成傷害', r.trapDmg > 3, `${r.trapDmg?.toFixed(1)} 點`);
    ok('永飢者吞噬廢料堆並成長', r.mawAte);
    ok('強化門無法被永飢者破壞', r.bunkerClosed && r.bunkerSafe);
    ok('可破壞的防爆門會被吞噬', r.s1Closed && r.s1Eaten);
    ok('飢餓值隨時間上升', r.hungerRises);
    ok('餵養終端降低飢餓值且有冷卻', r.feedLowers && r.feedCooldown);
    ok('無頁面錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
    await page.context().close();
  }

  // =========================================================
  currentSuite = '失敗與結局';
  {
    const page = await newPage(browser);
    await startGame(page);
    const d = await page.evaluate(() => { const g = T.g; T.sim(9); T.use('i_flashlight'); T.use('i_L1'); T.walkTo(20, 24); g.player.invuln = 0; g.player.damage(200, 'maw'); return { mode: g.mode, html: document.querySelector('#screen').innerText }; });
    ok('生命值歸零觸發死亡畫面', d.mode === 'dead' && d.html.includes('你死了'));
    ok('死亡畫面顯示死因與生存提示', d.html.includes('永飢者') && d.html.includes('💡'));
    await page.click('#d-load'); await page.waitForTimeout(300); await page.evaluate(HELPERS);
    ok('死亡後可讀取檢查點', await page.evaluate(() => T.g.mode === 'playing' && T.g.state.player.hp === 100));
    const p = await page.evaluate(() => { const g = T.g; g.manualStep = false; const t0 = g.state.timeLeft; g.pause(); return { t0, mode: g.mode }; });
    await page.waitForTimeout(1500);
    const p2 = await page.evaluate(() => T.g.state.timeLeft);
    ok('暫停時倒數停止', p.mode === 'paused' && Math.abs(p2 - p.t0) < 0.01);
    await page.evaluate(() => T.g.resume());
    const doc = await page.evaluate(() => { const g = T.g; g.manualStep = true; g.openDoc('manual'); const t0 = g.state.timeLeft; for (let i = 0; i < 40; i++) g.step(0.05); return { t0, t1: g.state.timeLeft, mode: g.mode }; });
    ok('閱讀文件時倒數停止', doc.mode === 'modal' && doc.t0 === doc.t1);
    const to = await page.evaluate(() => { const g = T.g; T.closeUi(); g.state.timeLeft = 0.2; T.sim(1); return { mode: g.mode, txt: document.querySelector('#screen').innerText }; });
    ok('倒數歸零觸發失敗結局', to.mode === 'ending' && to.txt.includes('倒數歸零'));
    // 普通結局
    await page.click('#e-next').catch(() => {});
    await page.goto(URL); await page.waitForTimeout(200);
    await startGame(page);
    const n = await page.evaluate(() => { const g = T.g; g.godMode = true; for (const k of ['lux', 'echo', 'blank', 'maw']) { g.state.creatures[k].contained = true; g.creatures[k].contain(); } g.state.keys.flashlight = g.state.keys.L1 = g.state.keys.LC = true; g.state.flags.cell_open = g.state.flags.intro_done = true; g.state.countdown = true;
      for (const id of ['d_cell1']) g.ia.openDoor(g.world.doorById[id]);
      T.use('central', { channel: 2.5 }); T.sim(2); T.closeUi(); try { T.walkTo(37, 20, null, 0.4); } catch (e) { if (g.mode !== 'ending') throw e; } T.sim(1); return { mode: g.mode, txt: document.querySelector('#screen').innerText }; });
    ok('前往撤離平台 B → 普通結局', n.mode === 'ending' && n.txt.includes('撤離平台'), n.txt.slice(0, 30));
    ok('無頁面錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
    await page.context().close();
  }

  // =========================================================
  currentSuite = '隱藏結局與難度';
  {
    const page = await newPage(browser);
    await startGame(page, '困難測試', 'hard');
    const h = await page.evaluate(() => {
      const g = T.g, S = g.state, F = S.flags, o = {}; g.godMode = true;
      o.timeLeft = S.timeLeft;
      T.sim(9); T.use('i_flashlight'); T.use('i_L1'); T.walkTo(20, 24);
      o.noSave = localStorage.getItem('dudu_game_save_v1') === null;
      // 已收容四隻怪物（路線另外測試），在此實際走去收集五份機密檔案
      for (const k of ['lux', 'echo', 'blank', 'maw']) { S.creatures[k].contained = true; g.creatures[k].contain(); }
      S.keys.L2 = S.keys.L3 = S.keys.L4 = S.keys.LC = true;
      for (const id of ['cf_5', 'cf_1', 'cf_2', 'cf_3', 'cf_4']) { T.use(id); T.closeUi(); }
      o.classified = g.classifiedCount();
      T.use('central', { channel: 2.5 });
      for (let i = 0; i < 60 && g.mode === 'playing'; i++) g.step(0.05);
      T.closeUi();
      o.prompt = g.ia.prompt(g.world.byId.central);
      T.use('central', { channel: 4 }); o.broadcast = !!F.truth_broadcast;
      T.use('i_pass');
      try { T.walkTo(64, 28, null, 0.4); } catch (e) { if (g.mode !== 'ending') throw e; }
      T.sim(1);
      o.mode = g.mode; o.txt = document.querySelector('#screen').innerText.slice(0, 60);
      o.meta = JSON.parse(localStorage.getItem('dudu_game_meta_v1') || '{}');
      return o;
    });
    ok('困難難度倒數為 15 分鐘', Math.round(h.timeLeft) === 15 * 60, `${h.timeLeft}`);
    ok('困難難度不建立檢查點存檔', h.noSave);
    ok('五份機密檔案皆可取得（含通風管隱藏房間）', h.classified === 5, `${h.classified}/5`);
    ok('中央控制台提供廣播真相選項', /廣播/.test(h.prompt || ''), h.prompt);
    ok('廣播真相後從豎井離開 → 隱藏結局', h.broadcast && h.mode === 'ending' && /真相|廣播/.test(h.txt), h.txt.replace(/\n/g, ' '));
    ok('結局與成就記錄到本地', h.meta && h.meta.endings && h.meta.endings.hidden && Object.keys(h.meta.achievements || {}).length > 0, JSON.stringify(h.meta.endings));
    ok('無頁面錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
    await page.context().close();
  }

  // =========================================================
  currentSuite = '物品欄與介面';
  {
    const page = await newPage(browser);
    await startGame(page);
    const r = await page.evaluate(() => {
      const g = T.g, s = g.state, o = {}; g.godMode = true; T.sim(9);
      s.slots = ['battery', 'battery', 'medkit', 'chip', 'scrap', 'battery'];
      T.use('i_bat_c2'); o.fullBlocked = !s.picked.i_bat_c2 && !!g.world.byId.i_bat_c2 && !g.world.byId.i_bat_c2.removed;
      s.selected = 0; g.input.actions.push('drop'); g.step(); o.dropped = s.slots[0] === null;
      T.use('i_bat_c2'); o.pickedAfter = !!s.picked.i_bat_c2;
      s.player.hp = 40; s.selected = 2; g.input.actions.push('use'); g.step(); o.healed = s.player.hp === 90;
      g.input.actions.push('inventory'); g.step(); o.invOpen = g.mode === 'modal' && !!document.querySelector('.slots');
      T.closeUi(); g.input.actions.push('journal'); g.step(); o.journal = !!document.querySelector('.journal'); T.closeUi();
      g.input.actions.push('map'); g.step(); o.map = !!document.querySelector('#mapc'); T.closeUi();
      s.player.dudu = 100; g.input.actions.push('scan'); g.step(); o.scan = s.player.dudu < 100 && document.querySelector('#h-scan').classList.contains('on');
      o.buttons = [...document.querySelectorAll('#screen button')].length;
      return o;
    });
    ok('物品欄滿時無法拾取，不會遺失物品', r.fullBlocked);
    ok('可丟棄一般物品後再拾取', r.dropped && r.pickedAfter);
    ok('醫療包恢復 50 點生命', r.healed);
    ok('物品欄、研究紀錄、地圖可開啟', r.invOpen && r.journal && r.map);
    ok('嘟嘟掃描消耗能量並指示方向', r.scan);
    // 主選單各頁面
    await page.goto(URL); await page.waitForTimeout(200);
    for (const [btn, back, label] of [['#m-best', '#b-back', '圖鑑'], ['#m-ach', '#a-back', '成就'], ['#m-set', '#s-back', '設定'], ['#m-cred', '#c-back', '製作資訊']]) {
      await page.click(btn); const v = await page.isVisible(back); await page.click(back);
      ok(`主選單「${label}」可開啟並返回`, v && await page.isVisible('#m-new'));
    }
    await page.click('#m-set'); await page.selectOption('#s-q', 'low'); await page.click('#s-back');
    ok('設定會保存到本地', await page.evaluate(() => JSON.parse(localStorage.getItem('dudu_game_settings_v1')).quality === 'low'));
    ok('無頁面錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
    await page.context().close();
  }

  // =========================================================
  currentSuite = '手機操作';
  {
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
    const page = await ctx.newPage(); page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message));
    await page.goto(URL); await page.waitForTimeout(300);
    await page.tap('#m-new'); await page.fill('#ng-name', '手機'); await page.tap('#ng-go'); await page.tap('#in-skip'); await page.tap('#in-start');
    await page.waitForTimeout(300);
    const t = await page.evaluate(() => ({ touch: document.querySelector('#touch').classList.contains('touch-on'), visible: getComputedStyle(document.querySelector('#joy')).display !== 'none', mode: window.__DUDU.mode }));
    ok('觸控控制顯示', t.touch && t.visible && t.mode === 'playing');
    const mv = await page.evaluate(async () => {
      const g = window.__DUDU; g.manualStep = true; for (let i = 0; i < 200; i++) g.step(0.05); // 等待牢房門開啟
      const joy = document.querySelector('#joy'); const r = joy.getBoundingClientRect();
      const mk = (type, x, y) => { const t = new Touch({ identifier: 7, target: joy, clientX: x, clientY: y }); const ev = new TouchEvent(type, { touches: [t], changedTouches: [t], bubbles: true, cancelable: true }); (type === 'touchstart' ? joy : window).dispatchEvent(ev); };
      const p0 = { ...g.player.pos };
      g.player.yaw = Math.PI; // 面向牢房門
      mk('touchstart', r.left + r.width / 2, r.top + r.height / 2); mk('touchmove', r.left + r.width / 2, r.top);
      for (let i = 0; i < 20; i++) g.step(0.05);
      mk('touchend', r.left + r.width / 2, r.top);
      const moved = Math.hypot(g.player.pos.x - p0.x, g.player.pos.z - p0.z);
      const btn = document.querySelector('[data-act="flashlight"]'); g.state.keys.flashlight = true;
      const t = new Touch({ identifier: 9, target: btn, clientX: 1, clientY: 1 });
      btn.dispatchEvent(new TouchEvent('touchstart', { touches: [t], changedTouches: [t], bubbles: true, cancelable: true }));
      g.step(0.05);
      return { moved, flash: g.state.player.flashlight };
    });
    ok('虛擬搖桿可移動', mv.moved > 1, mv.moved.toFixed(2) + ' 公尺');
    ok('觸控按鈕可操作（手電筒）', mv.flash);
    ok('無頁面錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // =========================================================
  currentSuite = '長時間與效能';
  {
    const page = await newPage(browser);
    await startGame(page);
    const r = await page.evaluate(() => {
      const g = T.g; g.godMode = true; T.sim(9);
      const S = g.state; S.keys.L1 = S.keys.L2 = S.keys.L3 = S.keys.L4 = S.keys.flashlight = true; S.flags.intro_done = true;
      const mem = () => ({ geo: g.R.gl.info.memory.geometries, tex: g.R.gl.info.memory.textures, prog: g.R.gl.info.programs.length });
      // 在各區域來回走動兩輪，模擬長時間遊玩；每個點都實際繪製一次。
      // three.js 只在物件第一次被繪製時才上傳 GPU，所以比較「第一輪後」與「第二輪後」
      const route = [[26, 15], [26, 24], [26, 35], [26, 24], [44, 15], [44, 24], [44, 38], [44, 24], [20, 24]];
      const pass = () => { for (const [x, y] of route) { T.walkTo(x, y); g.R.render(); } return mem(); };
      // 預熱：關閉視錐剔除並顯示全部物件繪製一次，讓所有既有資源先上傳
      const saved = []; g.world.scene.traverse(o => { saved.push([o, o.frustumCulled, o.visible]); o.frustumCulled = false; o.visible = true; });
      g.R.render(); for (const [o, f, v] of saved) { o.frustumCulled = f; o.visible = v; }
      const info0 = pass(); const info1 = pass();
      const t0 = performance.now(); for (let i = 0; i < 200; i++) g.step(0.05); const upd = (performance.now() - t0) / 200;
      return { info0, info1, upd, elapsed: S.elapsed, baits: g.baits.length, timers: g.timers.length };
    });
    ok('長時間遊玩後幾何體／貼圖數量穩定', r.info1.geo - r.info0.geo <= 2 && r.info1.tex - r.info0.tex <= 2 && r.info1.prog === r.info0.prog, `${JSON.stringify(r.info0)} → ${JSON.stringify(r.info1)}（遊戲時間 ${Math.round(r.elapsed)} 秒）`);
    ok('遊戲邏輯更新耗時低（每幀）', r.upd < 4, r.upd.toFixed(2) + ' ms');
    ok('計時器與誘餌不會累積', r.timers < 10 && r.baits === 0, `timers=${r.timers}`);
    // 在同一位置重新讀取世界多次，確認資源有釋放
    const re = await page.evaluate(async () => {
      const g = T.g; const mem = () => ({ geo: g.R.gl.info.memory.geometries, tex: g.R.gl.info.memory.textures });
      const out = [];
      for (let i = 0; i < 4; i++) { g.teardown(); g.startWorld(JSON.parse(JSON.stringify(g.state)), false); g.manualStep = true; g.R.render(); out.push(mem()); }
      return out;
    });
    ok('重複讀檔不會累積 GPU 資源', re[3].geo <= re[0].geo && re[3].tex <= re[0].tex, JSON.stringify(re));
    ok('無頁面錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
    await page.context().close();
  }

  await browser.close();
  const failed = results.filter(r => !r.pass);
  console.log(`\n結果：${results.length - failed.length}/${results.length} 通過`);
  require('fs').writeFileSync(path.resolve(__dirname, '..', 'test-results.json'), JSON.stringify(results, null, 2));
  process.exit(failed.length ? 1 : 0);
}

run().catch(e => { console.error('測試中止：', e); process.exit(2); });
