// =============================================================
// UIManager：主選單、HUD、物品欄、研究紀錄、地圖、解謎、暫停、結局
// =============================================================
import { DOCS, ITEM_DEFS, CREATURE_INFO, ACHIEVEMENTS, ENDINGS, INTRO_LINES, DEATH_TIPS } from './text.js';
import { DIFFICULTY } from './config.js';
import { AREAS } from './level.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const TEMPLATE = `
<canvas id="game"></canvas>
<div id="fx-vignette"></div><div id="fx-damage"></div><div id="fx-white"></div><div id="fx-noise"></div>
<div id="hud" class="hidden">
  <div id="hud-stats">
    <div class="bar"><span>生命</span><i><b id="b-hp"></b></i></div>
    <div class="bar"><span>體力</span><i><b id="b-st"></b></i></div>
    <div class="bar"><span>手電筒</span><i><b id="b-bat"></b></i></div>
    <div class="bar"><span>理智</span><i><b id="b-san"></b></i></div>
    <div class="bar"><span>嘟嘟</span><i><b id="b-dudu"></b></i></div>
  </div>
  <div id="hud-top"><div id="h-timer">--:--</div><div id="h-contain">收容進度 0/4</div><div id="h-area"></div></div>
  <div id="hud-obj"><div id="o-title"></div><ul id="o-items"></ul></div>
  <div id="h-heart" title="危險程度">♥</div>
  <div id="crosshair"></div>
  <div id="h-scan"><div id="scan-arrow">▲</div><div id="scan-text"></div></div>
  <div id="h-prompt"></div>
  <div id="h-channel"><div id="ch-label"></div><i><b id="ch-bar"></b></i></div>
  <div id="h-dialog"></div>
  <div id="h-toast"></div>
  <div id="h-captions"></div>
  <div id="hotbar"></div>
  <div id="h-flash" class="hidden">🔦</div>
  <div id="h-hint"></div>
</div>
<div id="touch">
  <div id="lookArea"></div>
  <div id="joy"><div id="joyKnob"></div></div>
  <div id="tbtns">
    <button data-act="interact" class="big">互動</button>
    <button data-act="use">使用</button>
    <button data-act="run">跑步</button>
    <button data-act="crouch">蹲下</button>
    <button data-act="flashlight">手電筒</button>
    <button data-act="scan">掃描</button>
  </div>
  <div id="tbtns-top">
    <button data-act="inventory">物品</button>
    <button data-act="journal">研究</button>
    <button data-act="map">地圖</button>
    <button data-act="pause">暫停</button>
  </div>
</div>
<div id="screen" class="hidden"></div>
<div id="achv-pop"></div>
`;

export class UIManager {
  constructor(game, root) {
    this.g = game; this.root = root;
    root.innerHTML = TEMPLATE;
    this.screen = $('#screen'); this.hud = $('#hud');
    this.dialogQ = []; this.dialogT = 0; this.toastT = 0; this.captions = [];
    this.lastHud = {};
  }

  // ================= 通用畫面 =================
  show(html, cls = '') {
    this.screen.className = cls; this.screen.innerHTML = html; this.screen.classList.remove('hidden');
    this.screen.scrollTop = 0;
    this.screen.querySelectorAll('button').forEach(b => b.addEventListener('click', () => this.g.sound.click()));
  }
  hide() { this.screen.classList.add('hidden'); this.screen.innerHTML = ''; }
  get open() { return !this.screen.classList.contains('hidden'); }
  on(sel, fn) { const el = this.screen.querySelector(sel); if (el) el.addEventListener('click', fn); }

  // ================= 主選單 =================
  mainMenu() {
    this.hud.classList.add('hidden');
    const g = this.g; const has = g.saves.hasSave();
    const corrupt = g.saves.load().error === 'corrupt';
    this.show(`
      <div class="menu">
        <div class="logo"><small>嘟嘟 GAME</small><h1>最後一名收容員</h1><p class="sub">SITE-2100｜異常收容局 ACB</p></div>
        <div class="btns">
          <button id="m-new">新遊戲</button>
          <button id="m-cont" ${has ? '' : 'disabled'}>繼續遊戲</button>
          <button id="m-best">異常生物圖鑑</button>
          <button id="m-ach">成就</button>
          <button id="m-set">設定</button>
          <button id="m-cred">製作資訊</button>
        </div>
        ${corrupt ? '<p class="warn">偵測到損壞的存檔，已無法讀取。開始新遊戲將覆蓋它。</p>' : ''}
        ${!g.saves.available ? '<p class="warn">此瀏覽器無法使用本地儲存：可以遊玩，但無法存檔。</p>' : ''}
        ${g.achievements.meta.bestTime ? `<p class="dim">最快通關：${fmtTime(g.achievements.meta.bestTime)}</p>` : ''}
        <p class="dim tiny">建議配戴耳機遊玩。電腦：點擊畫面鎖定滑鼠｜手機：請橫向持握</p>
      </div>`, 'bg-menu');
    this.on('#m-new', () => this.newGameScreen());
    this.on('#m-cont', () => g.continueGame());
    this.on('#m-best', () => this.bestiary(() => this.mainMenu()));
    this.on('#m-ach', () => this.achievementsScreen(() => this.mainMenu()));
    this.on('#m-set', () => this.settingsScreen(() => this.mainMenu()));
    this.on('#m-cred', () => this.credits());
  }

  newGameScreen() {
    const g = this.g;
    this.show(`
      <div class="panel narrow">
        <h2>新遊戲</h2>
        <label>收容人員姓名<input id="ng-name" maxlength="12" placeholder="請輸入你的名字" autocomplete="off"></label>
        <div class="diff">
          ${Object.entries(DIFFICULTY).map(([k, d]) => `<label class="opt"><input type="radio" name="diff" value="${k}" ${k === 'normal' ? 'checked' : ''}><b>${d.name}</b><small>倒數 ${d.time / 60} 分鐘｜怪物速度 ${Math.round(d.speed * 100)}%｜${k === 'hard' ? '無檢查點' : '有檢查點'}</small></label>`).join('')}
        </div>
        ${g.saves.hasSave() ? '<p class="warn">開始新遊戲會覆蓋目前的存檔。</p>' : ''}
        <div class="row"><button id="ng-back" class="ghost">返回</button><button id="ng-go">開始</button></div>
      </div>`, 'bg-menu');
    const inp = $('#ng-name'); inp.focus();
    this.on('#ng-back', () => this.mainMenu());
    const go = () => {
      const name = (inp.value || '').trim().replace(/[<>]/g, '') || '無名氏';
      const diff = this.screen.querySelector('input[name=diff]:checked').value;
      g.newGame(name, diff);
    };
    this.on('#ng-go', go);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  }

  intro(onDone) {
    let i = 0;
    const touch = this.g.input.isTouch;
    const render = () => {
      if (i < INTRO_LINES.length) {
        this.show(`<div class="intro"><p class="fade">${esc(INTRO_LINES[i])}</p><button id="in-next">${i < INTRO_LINES.length - 1 ? '繼續' : '……'}</button><button id="in-skip" class="ghost">略過</button></div>`, 'bg-black');
        this.on('#in-next', () => { i++; render(); });
        this.on('#in-skip', () => { i = INTRO_LINES.length; render(); });
      } else {
        this.show(`<div class="panel narrow controls">
          <h2>基本操作</h2>
          ${touch ? `<p>左側搖桿：移動｜右側滑動：視角</p><p>按鈕：互動、使用物品、跑步、蹲下、手電筒、嘟嘟掃描</p><p>上方：物品欄、研究紀錄、地圖、暫停</p>`
          : `<table><tr><td>WASD／方向鍵</td><td>移動</td></tr><tr><td>滑鼠</td><td>視角（點擊畫面鎖定）</td></tr><tr><td>E</td><td>互動／拾取</td></tr><tr><td>Shift</td><td>跑步</td></tr><tr><td>C（切換）／Ctrl（按住）</td><td>蹲下</td></tr><tr><td>F</td><td>手電筒</td></tr><tr><td>左鍵</td><td>使用選取物品</td></tr><tr><td>1–6／滾輪</td><td>選擇物品</td></tr><tr><td>G</td><td>丟棄選取物品</td></tr><tr><td>Tab／J／M</td><td>物品欄／研究紀錄／地圖</td></tr><tr><td>Q</td><td>嘟嘟掃描（消耗能量）</td></tr><tr><td>Esc</td><td>暫停</td></tr></table>`}
          <p class="dim">閱讀文件、開啟選單與暫停時，銷毀倒數會停止。</p>
          <button id="in-start">開始遊戲</button></div>`, 'bg-black');
        this.on('#in-start', () => onDone());
      }
    };
    render();
  }

  credits() {
    this.show(`<div class="panel">
      <h2>製作資訊</h2>
      <p><b>嘟嘟 GAME：最後一名收容員</b></p>
      <p>原創世界觀、角色、異常生物、關卡與程序化美術／音效。所有貼圖以 Canvas 即時繪製，所有音效以 Web Audio API 即時合成，不含任何外部素材。</p>
      <h3>第三方程式庫</h3>
      <p>three.js（MIT License）— Copyright © 2010-2026 three.js authors</p>
      <pre class="lic">Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.</pre>
      <button id="c-back">返回</button></div>`, 'bg-menu');
    this.on('#c-back', () => this.mainMenu());
  }

  bestiary(back) {
    const meta = this.g.achievements.meta.bestiary || {};
    const cards = Object.entries(CREATURE_INFO).map(([k, c]) => {
      const lv = meta[k] || 0;
      if (!lv) return `<div class="card locked"><h3>？？？</h3><p>尚未遭遇</p></div>`;
      return `<div class="card"><h3>${c.name}</h3><p class="dim">危險等級 ${c.level}</p>
        <p><b>原始 AI：</b>${c.ai}</p><p><b>餵養需求：</b>${c.food}</p>
        ${lv >= 2 ? `<p><b>變異原因：</b>${c.cause}</p><p><b>外觀：</b>${c.look}</p><p><b>生存規則：</b>${c.rule}</p>` : '<p class="dim">閱讀研究檔案以取得完整資訊</p>'}</div>`;
    }).join('');
    this.show(`<div class="panel wide"><h2>異常生物圖鑑</h2><div class="cards">${cards}</div><button id="b-back">返回</button></div>`, back === null ? '' : 'bg-menu');
    this.on('#b-back', back);
  }

  achievementsScreen(back) {
    const m = this.g.achievements.meta;
    const list = ACHIEVEMENTS.map(a => `<div class="ach ${m.achievements[a.id] ? 'on' : ''}"><b>${m.achievements[a.id] ? '★' : '☆'} ${a.name}</b><small>${a.desc}</small></div>`).join('');
    const endings = ['true', 'hidden', 'normal', 'fail'].map(k => `<span class="tag ${m.endings[k] ? 'on' : ''}">${m.endings[k] ? ENDINGS[k].title : '？？？'}</span>`).join('');
    this.show(`<div class="panel wide"><h2>成就</h2><div class="achs">${list}</div><h3>已解鎖結局</h3><div>${endings}</div>
      <p class="dim">最快通關：${m.bestTime ? fmtTime(m.bestTime) : '—'}</p><button id="a-back">返回</button></div>`, 'bg-menu');
    this.on('#a-back', back);
  }

  settingsScreen(back) {
    const g = this.g, s = g.settings;
    const slider = (id, label, v, min = 0, max = 1, step = 0.05) => `<label class="set">${label}<input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${v}"><output>${Math.round(v * (max > 5 ? 1 : 100))}${max > 5 ? '' : '%'}</output></label>`;
    const tog = (id, label, v) => `<label class="set tog">${label}<input type="checkbox" id="${id}" ${v ? 'checked' : ''}></label>`;
    this.show(`<div class="panel narrow"><h2>設定</h2>
      ${slider('s-master', '整體音量', s.master)}${slider('s-sfx', '音效音量', s.sfx)}${slider('s-music', '背景音量', s.music)}
      ${tog('s-mute', '靜音', s.muted)}
      ${slider('s-sens', '視角靈敏度', s.sensitivity, 0.2, 3, 0.1)}
      ${tog('s-inv', '反轉 Y 軸', s.invertY)}
      ${slider('s-fov', '視野（FOV）', s.fov, 55, 95, 1)}
      <label class="set">畫質<select id="s-q"><option value="auto">自動</option><option value="low">低（手機）</option><option value="medium">中</option><option value="high">高</option></select></label>
      ${tog('s-jit', 'PS1 頂點抖動', s.jitter)}
      ${tog('s-sub', '重要聲音字幕／視覺提示', s.subtitles)}
      <button id="s-back">返回</button></div>`, back === null ? '' : 'bg-menu');
    $('#s-q').value = s.quality;
    const upd = () => {
      s.master = +$('#s-master').value; s.sfx = +$('#s-sfx').value; s.music = +$('#s-music').value;
      s.muted = $('#s-mute').checked; s.sensitivity = +$('#s-sens').value; s.invertY = $('#s-inv').checked;
      s.fov = +$('#s-fov').value; s.jitter = $('#s-jit').checked; s.subtitles = $('#s-sub').checked;
      const q = $('#s-q').value; const qChanged = q !== s.quality; s.quality = q;
      this.screen.querySelectorAll('.set').forEach(l => { const i = l.querySelector('input[type=range]'), o = l.querySelector('output'); if (i && o) o.textContent = i.max > 5 ? i.value : Math.round(i.value * 100) + '%'; });
      g.applySettings(qChanged);
    };
    this.screen.querySelectorAll('input,select').forEach(el => el.addEventListener('input', upd));
    this.on('#s-back', back);
  }

  // ================= 遊戲中選單 =================
  pauseMenu() {
    const g = this.g;
    this.show(`<div class="panel narrow"><h2>暫停</h2>
      <p class="dim">${esc(g.state.name)}｜${DIFFICULTY[g.state.difficulty].name}｜剩餘 ${fmtTime(g.state.timeLeft)}</p>
      <div class="btns">
        <button id="p-res">繼續</button>
        <button id="p-best">異常生物圖鑑</button>
        <button id="p-set">設定</button>
        ${g.diff.checkpoints && g.saves.hasSave() ? '<button id="p-load">讀取檢查點</button>' : ''}
        <button id="p-restart">重新開始</button>
        <button id="p-menu" class="ghost">回主選單</button>
      </div>
      <p class="dim tiny">進度會在進入新區域與完成收容時自動存檔。</p></div>`);
    this.on('#p-res', () => g.resume());
    this.on('#p-best', () => this.bestiary(() => this.pauseMenu()));
    this.on('#p-set', () => this.settingsScreen(() => this.pauseMenu()));
    this.on('#p-load', () => g.continueGame());
    this.on('#p-restart', () => this.confirm('確定要重新開始嗎？目前的進度將會遺失。', () => g.newGame(g.state.name, g.state.difficulty), () => this.pauseMenu()));
    this.on('#p-menu', () => this.confirm('回到主選單？（最近一次自動存檔會保留）', () => g.toMenu(), () => this.pauseMenu()));
  }

  confirm(text, yes, no) {
    this.show(`<div class="panel narrow"><p>${esc(text)}</p><div class="row"><button id="cf-no" class="ghost">取消</button><button id="cf-yes">確定</button></div></div>`);
    this.on('#cf-yes', yes); this.on('#cf-no', no);
  }

  inventory() {
    const g = this.g, s = g.state;
    const slots = s.slots.map((it, i) => `<div class="slot ${i === s.selected ? 'sel' : ''}" data-i="${i}">${it ? `<b>${ITEM_DEFS[it].name}</b><small>${ITEM_DEFS[it].desc}</small><div class="row"><button data-use="${i}">使用</button><button data-drop="${i}" class="ghost">丟棄</button></div>` : '<span class="dim">（空）</span>'}</div>`).join('');
    const keys = Object.keys(s.keys).filter(k => s.keys[k]).map(k => `<li><b>${ITEM_DEFS[k].name}</b><small>${ITEM_DEFS[k].desc}</small></li>`).join('') || '<li class="dim">無</li>';
    const quest = Object.entries(s.quest).filter(([, v]) => v).map(([k, v]) => `<li><b>${ITEM_DEFS[k].name}${typeof v === 'number' ? ` ×${v}` : ''}</b><small>${ITEM_DEFS[k].desc}</small></li>`).join('') || '<li class="dim">無</li>';
    this.show(`<div class="panel wide"><h2>物品欄</h2>
      <h3>一般物品（${s.slots.filter(Boolean).length}/6）</h3><div class="slots">${slots}</div>
      <div class="cols"><div><h3>裝備與通行權限</h3><ul class="list">${keys}</ul></div><div><h3>任務道具</h3><ul class="list">${quest}</ul></div></div>
      <button id="iv-close">關閉（Tab）</button></div>`);
    this.screen.querySelectorAll('[data-use]').forEach(b => b.addEventListener('click', () => { g.useSlot(+b.dataset.use); this.inventory(); }));
    this.screen.querySelectorAll('[data-drop]').forEach(b => b.addEventListener('click', () => { g.dropSlot(+b.dataset.drop); this.inventory(); }));
    this.screen.querySelectorAll('.slot').forEach(el => el.addEventListener('click', () => { s.selected = +el.dataset.i; }));
    this.on('#iv-close', () => g.closeModal());
  }

  journal(selected = null) {
    const g = this.g, s = g.state;
    const docs = s.docs.map(k => `<button class="doclink ${k === selected ? 'sel' : ''}" data-doc="${k}">${DOCS[k].classified ? '🔒 ' : ''}${esc(DOCS[k].title)}</button>`).join('') || '<p class="dim">尚未取得任何文件</p>';
    const body = selected ? this.docHtml(selected) : '<p class="dim">選擇左側文件閱讀</p>';
    this.show(`<div class="panel wide"><h2>研究紀錄 <small class="dim">（機密檔案 ${g.classifiedCount()}/5）</small></h2>
      <div class="journal"><div class="doclist">${docs}</div><div class="docview">${body}</div></div>
      <div class="row"><button id="j-best" class="ghost">異常生物圖鑑</button><button id="j-close">關閉（J）</button></div></div>`);
    this.screen.querySelectorAll('[data-doc]').forEach(b => b.addEventListener('click', () => this.journal(b.dataset.doc)));
    this.on('#j-close', () => g.closeModal());
    this.on('#j-best', () => this.bestiary(() => this.journal(selected)));
  }

  docHtml(key) {
    const d = DOCS[key]; const body = esc(d.body.replaceAll('{NAME}', this.g.state.name));
    return `<div class="doc ${d.type}"><h3>${esc(d.title)}</h3><pre>${body}</pre></div>`;
  }

  reader(key, onClose) {
    this.show(`<div class="panel reader">${this.docHtml(key)}<button id="r-close">收起（已加入研究紀錄）</button></div>`);
    this.on('#r-close', onClose);
  }

  map(glitch) {
    const g = this.g;
    this.show(`<div class="panel wide map"><h2>基地地圖 ${glitch ? '<span class="warn">⚠ 資料損毀：地圖可能不正確</span>' : ''}</h2>
      <canvas id="mapc"></canvas>
      <div class="legend">${['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].map(a => `<span><i style="background:${AREAS[a].color}"></i>${AREAS[a].name}</span>`).join('')}<span><i style="background:#f33"></i>你的位置</span><span><i style="background:#0f8"></i>目前目標</span></div>
      <button id="mp-close">關閉（M）</button></div>`);
    this.on('#mp-close', () => g.closeModal());
    g.drawMap($('#mapc'), glitch);
  }

  // 順序解謎（聲音合成／記憶重建）
  orderPuzzle(cfg) {
    const g = this.g; g.openModal('puzzle');
    let order = [];
    const render = (msg = '', ok = null) => {
      const items = cfg.items.map(it => `<button class="pz ${order.includes(it.id) ? 'used' : ''}" data-id="${it.id}" ${order.includes(it.id) ? 'disabled' : ''}><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</button>`).join('');
      const slots = [0, 1, 2].map(i => `<div class="pzslot">${i + 1}. ${order[i] ? esc(cfg.items.find(x => x.id === order[i]).label) : '＿＿＿'}</div>`).join('');
      this.show(`<div class="panel narrow puzzle ${cfg.electronic ? 'electronic' : ''}"><h2>${esc(cfg.title)}</h2><pre class="desc">${esc(cfg.desc)}</pre>
        <div class="pzitems">${items}</div><div class="pzslots">${slots}</div>
        ${msg ? `<p class="${ok ? 'good' : 'warn'}">${esc(msg)}</p>` : ''}
        <div class="row"><button id="pz-clear" class="ghost">清除</button><button id="pz-ok" ${order.length === 3 && ok !== true ? '' : 'disabled'}>確認</button><button id="pz-close" class="ghost">${ok ? '完成' : '離開'}</button></div></div>`);
      this.screen.querySelectorAll('.pz').forEach(b => b.addEventListener('click', () => { if (order.length < 3) { order.push(b.dataset.id); g.sound.click(); render(); } }));
      this.on('#pz-clear', () => { order = []; render(); });
      this.on('#pz-ok', () => { const r = cfg.onSubmit(order.slice()); if (!r.ok) order = []; render(r.msg, r.ok); });
      this.on('#pz-close', () => g.closeModal());
    };
    render();
  }

  death(cause, canLoad) {
    const tips = DEATH_TIPS[cause] || DEATH_TIPS.generic;
    const names = { lux: '被索光者吞沒在黑暗中', echo: '被回聲巢找到', blank: '被空白抹除', maw: '被永飢者吞噬', trap: '觸電身亡（3-07 高壓電）', timeout: '銷毀倒數結束' };
    this.hud.classList.add('hidden');
    this.show(`<div class="panel narrow death"><h1>你死了</h1><p class="cause">${names[cause] || '死亡'}</p>
      <div class="tips">${tips.map(t => `<p>💡 ${esc(t)}</p>`).join('')}</div>
      <div class="btns">${canLoad ? '<button id="d-load">讀取檢查點</button>' : ''}<button id="d-restart">重新開始</button><button id="d-menu" class="ghost">主選單</button></div>
      ${!canLoad && this.g.state.difficulty === 'hard' ? '<p class="dim">困難模式沒有檢查點。</p>' : ''}</div>`, 'bg-red');
    this.on('#d-load', () => this.g.continueGame());
    this.on('#d-restart', () => this.g.newGame(this.g.state.name, this.g.state.difficulty));
    this.on('#d-menu', () => this.g.toMenu());
  }

  ending(type, stats, onDone) {
    const E = ENDINGS[type]; let i = 0;
    this.hud.classList.add('hidden');
    const step = () => {
      if (i < E.lines.length) {
        this.show(`<div class="intro"><p class="fade">${esc(E.lines[i].replaceAll('{NAME}', this.g.state.name))}</p><button id="e-next">繼續</button></div>`, type === 'fail' ? 'bg-red' : 'bg-black');
        this.on('#e-next', () => { i++; step(); });
      } else {
        this.show(`<div class="panel narrow ending"><h1>${E.title}</h1>
          <table class="stats"><tr><td>收容員</td><td>${esc(this.g.state.name)}</td></tr><tr><td>難度</td><td>${DIFFICULTY[this.g.state.difficulty].name}</td></tr>
          <tr><td>通關時間</td><td>${fmtTime(stats.elapsed)}</td></tr><tr><td>收容進度</td><td>${stats.contained}/4</td></tr>
          <tr><td>受到傷害</td><td>${Math.round(stats.damage)}</td></tr><tr><td>機密檔案</td><td>${stats.classified}/5</td></tr></table>
          ${type === 'normal' ? '<p class="dim">提示：指揮官並不是唯一的出口。</p>' : ''}
          ${type === 'true' ? '<p class="dim">提示：收集全部 5 份機密研究檔案，並在中央終端廣播，可以解鎖隱藏結局。</p>' : ''}
          <div class="btns"><button id="e-again">再玩一次</button><button id="e-menu" class="ghost">主選單</button></div></div>`, 'bg-menu');
        this.on('#e-again', () => this.g.newGame(this.g.state.name, this.g.state.difficulty));
        this.on('#e-menu', () => this.g.toMenu());
        if (onDone) onDone();
      }
    };
    step();
  }

  // ================= HUD =================
  showHud(v) { this.hud.classList.toggle('hidden', !v); }

  updateHud(dt) {
    const g = this.g, s = g.state, p = s.player;
    const set = (id, v) => { const el = document.getElementById(id); if (el && this.lastHud[id] !== v) { el.style.width = v + '%'; this.lastHud[id] = v; } };
    set('b-hp', Math.round(p.hp)); set('b-st', Math.round(p.stamina)); set('b-bat', Math.round(p.battery));
    set('b-san', Math.round(p.sanity)); set('b-dudu', Math.round(p.dudu));
    const timer = s.countdown ? fmtTime(s.timeLeft) : '--:--';
    this.text('h-timer', `自毀倒數 ${timer}`);
    $('#h-timer').classList.toggle('urgent', s.countdown && s.timeLeft < 120);
    this.text('h-contain', `收容進度 ${g.mission.containedCount()}/4`);
    const a = g.player.lastArea; this.text('h-area', a && AREAS[a] && a !== 'DOOR' ? AREAS[a].name : '');
    $('#h-flash').classList.toggle('hidden', !p.flashlight);
    // 危險心跳
    const hd = $('#h-heart'); const d = g.danger;
    hd.style.opacity = d > 0.08 ? 0.35 + d * 0.65 : 0.12; hd.style.color = d > 0.5 ? '#ff3030' : d > 0.15 ? '#ff9050' : '#888';
    hd.style.transform = `scale(${1 + d * 0.4 * (0.5 + 0.5 * Math.sin(g.time * (4 + d * 10)))})`;
    // 暈影
    const vig = Math.max(d * 0.8, (100 - p.hp) / 160, p.sanity < 40 ? (40 - p.sanity) / 60 : 0);
    $('#fx-vignette').style.opacity = vig.toFixed(2);
    $('#fx-noise').style.opacity = (p.sanity < 35 ? (35 - p.sanity) / 70 : 0) + (g.blankGlitchT > 0 ? 0.3 : 0);
    // 對話
    if (this.dialogT > 0) { this.dialogT -= dt; if (this.dialogT <= 0) this.nextDialog(); }
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) $('#h-toast').classList.remove('on'); }
    // 字幕
    for (const c of this.captions) c.t -= dt;
    if (this.captions.some(c => c.t <= 0)) { this.captions = this.captions.filter(c => c.t > 0); this.renderCaptions(); }
  }
  text(id, v) { if (this.lastHud[id] !== v) { document.getElementById(id).textContent = v; this.lastHud[id] = v; } }

  setObjective(obj, hints, glitch = false) {
    const o = $('#hud-obj');
    const title = glitch ? scramble(obj.title) : obj.title;
    $('#o-title').textContent = title;
    $('#o-items').innerHTML = hints === 'minimal' ? '' : obj.items.map(it => `<li class="${it.done ? 'done' : ''}">${it.done ? '✔' : '□'} ${esc(glitch ? scramble(it.text) : it.text)}</li>`).join('');
    o.classList.toggle('glitch', glitch);
  }

  setPrompt(text) { const el = $('#h-prompt'); const v = text ? `<kbd>${this.g.input.isTouch ? '互動' : 'E'}</kbd> ${esc(text)}` : ''; if (this.lastHud.prompt !== v) { el.innerHTML = v; this.lastHud.prompt = v; } }
  setChannel(label, k) {
    const el = $('#h-channel');
    if (label == null) { el.classList.remove('on'); return; }
    el.classList.add('on'); $('#ch-label').textContent = label; $('#ch-bar').style.width = Math.round(k * 100) + '%';
  }

  hotbar() {
    const s = this.g.state;
    $('#hotbar').innerHTML = s.slots.map((it, i) => `<div class="hb ${i === s.selected ? 'sel' : ''}"><span>${i + 1}</span>${it ? `<b style="color:${ITEM_DEFS[it].color}">${ITEM_DEFS[it].name}</b>` : ''}</div>`).join('');
  }

  say(speaker, text, opts = {}) {
    this.dialogQ.push({ speaker, text, corrupt: opts.corrupt, dur: opts.dur || Math.min(9, 2.5 + text.length * 0.09) });
    if (this.dialogT <= 0) this.nextDialog();
  }
  nextDialog() {
    const el = $('#h-dialog'); const d = this.dialogQ.shift();
    if (!d) { el.classList.remove('on'); return; }
    const cls = d.speaker.includes('指揮官') ? 'cmd' : d.speaker === '嘟嘟' ? 'dudu' : 'sys';
    el.className = 'on ' + cls + (d.corrupt ? ' corrupt' : '');
    el.innerHTML = `<b>${esc(d.speaker)}</b><span>${esc(d.text)}</span>`;
    this.dialogT = d.dur;
    this.g.sound.typing();
  }
  clearDialog() { this.dialogQ = []; this.dialogT = 0; $('#h-dialog').classList.remove('on'); }

  toast(text) { const el = $('#h-toast'); el.textContent = text; el.classList.add('on'); this.toastT = 3.2; }

  caption(text, pos) {
    if (!this.g.settings.subtitles) return;
    let dir = '';
    if (pos) {
      const P = this.g.player.pos; const ang = Math.atan2(-(pos.x - P.x), -(pos.z - P.z)) - this.g.player.yaw;
      const a = ((ang % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      dir = Math.abs(a) < 0.6 ? '前方' : Math.abs(a) > 2.5 ? '後方' : a > 0 ? '左側' : '右側';
    }
    this.captions.push({ text: dir ? `[${dir}] ${text}` : text, t: 3.5 });
    if (this.captions.length > 3) this.captions.shift();
    this.renderCaptions();
  }
  renderCaptions() { $('#h-captions').innerHTML = this.captions.map(c => `<div>${esc(c.text)}</div>`).join(''); }

  scan(text, angle) {
    const el = $('#h-scan'); el.classList.add('on');
    $('#scan-text').textContent = text;
    $('#scan-arrow').style.transform = `rotate(${angle}rad)`;
    $('#scan-arrow').style.visibility = angle == null ? 'hidden' : 'visible';
    clearTimeout(this.scanTO); this.scanTO = setTimeout(() => el.classList.remove('on'), 4500);
  }

  hint(text) { const el = $('#h-hint'); el.textContent = text; el.classList.toggle('on', !!text); }

  flashDamage() { const el = $('#fx-damage'); el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
  whiteout() { const el = $('#fx-white'); el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }

  achievement(a) {
    const el = $('#achv-pop'); el.innerHTML = `<b>★ 成就解鎖</b><span>${esc(a.name)}</span>`;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec)); const m = Math.floor(sec / 60), s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function scramble(t) {
  const G = '▓░█#?%@空無忘';
  return [...t].map(c => Math.random() < 0.3 ? G[(Math.random() * G.length) | 0] : c).join('');
}
