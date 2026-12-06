// =============================================================
// InputManager：鍵盤、滑鼠（含指標鎖定與拖曳替代方案）、觸控
// =============================================================

const KEY_ACTIONS = {
  KeyE: 'interact', KeyF: 'flashlight', Tab: 'inventory', KeyJ: 'journal', KeyM: 'map',
  Escape: 'pause', KeyQ: 'scan', KeyG: 'drop', KeyC: 'crouchToggle', KeyP: 'pause',
  Digit1: 'slot1', Digit2: 'slot2', Digit3: 'slot3', Digit4: 'slot4', Digit5: 'slot5', Digit6: 'slot6',
};

export class InputManager {
  constructor(canvas, settings) {
    this.canvas = canvas; this.settings = settings;
    this.keys = new Set();
    this.actions = [];
    this.lookDX = 0; this.lookDY = 0;
    this.joy = { x: 0, y: 0 };
    this.touchRun = false; this.crouchToggled = false;
    this.enabled = false;           // 遊戲進行中才接收操作
    this.dragging = false;
    this.isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    this.lockSupported = 'pointerLockElement' in document && typeof canvas.requestPointerLock === 'function';
    this.lockFailed = false;
    this.onUnlock = null;
    this.progEvents = 0; this.lockPending = false; this.wantUnlocked = false;
    this.bind();
  }

  get locked() { return document.pointerLockElement === this.canvas; }

  requestLock() {
    if (this.isTouch || !this.lockSupported || this.lockFailed) return;
    this.wantUnlocked = false;
    if (this.locked) return;
    this.lockPending = true; this.progEvents++;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => { this.lockPending = false; });
    } catch (e) { this.lockFailed = true; this.lockPending = false; }
  }
  releaseLock() {
    if (this.locked) { this.progEvents++; document.exitPointerLock(); }
    else if (this.lockPending) this.wantUnlocked = true; // 鎖定請求尚未完成：完成後立即解除
  }

  bind() {
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (e.repeat) { this.keys.add(e.code); return; }
      this.keys.add(e.code);
      const a = KEY_ACTIONS[e.code];
      if (a) this.actions.push(a);
      if (e.code === 'ControlLeft' || e.code === 'ControlRight') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); this.joy.x = this.joy.y = 0; });

    document.addEventListener('pointerlockchange', () => {
      // progEvents：尚未收到事件的程式鎖定／解除次數；只要仍有，這次解除就不是玩家按 Esc
      const prog = this.progEvents > 0; if (prog) this.progEvents--;
      if (this.locked) {
        this.lockPending = false;
        if (this.wantUnlocked) { this.wantUnlocked = false; this.progEvents++; document.exitPointerLock(); }
        return;
      }
      if (!prog && this.onUnlock) this.onUnlock();
    });
    document.addEventListener('pointerlockerror', () => { this.lockPending = false; this.wantUnlocked = false; if (this.progEvents > 0) this.progEvents--; });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.isTouch || !this.enabled) return;
      if (this.locked) { if (e.button === 0) this.actions.push('use'); return; }
      // 指標鎖定不可用時：拖曳控制視角
      if (this.lockSupported && !this.lockFailed) this.requestLock();
      this.dragging = true; this.lastX = e.clientX; this.lastY = e.clientY;
    });
    window.addEventListener('mouseup', () => { this.dragging = false; });
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (this.locked) { this.lookDX += e.movementX; this.lookDY += e.movementY; }
      else if (this.dragging) { this.lookDX += (e.clientX - this.lastX) * 1.6; this.lookDY += (e.clientY - this.lastY) * 1.6; this.lastX = e.clientX; this.lastY = e.clientY; }
    });
    window.addEventListener('wheel', (e) => { if (this.enabled) this.actions.push(e.deltaY > 0 ? 'slotNext' : 'slotPrev'); }, { passive: true });
    window.addEventListener('contextmenu', (e) => { if (this.enabled) e.preventDefault(); });
  }

  // ---------------- 觸控 ----------------
  setupTouch(root) {
    if (!this.isTouch) return;
    root.classList.add('touch-on');
    const joyBase = root.querySelector('#joy'), joyKnob = root.querySelector('#joyKnob'), look = root.querySelector('#lookArea');
    let joyId = null, lookId = null, jx = 0, jy = 0, lx = 0, ly = 0;
    const R = 55;
    const prevent = (e) => { if (e.cancelable) e.preventDefault(); };
    joyBase.addEventListener('touchstart', (e) => {
      prevent(e); const t = e.changedTouches[0]; joyId = t.identifier;
      const r = joyBase.getBoundingClientRect(); jx = r.left + r.width / 2; jy = r.top + r.height / 2;
      move(t);
    }, { passive: false });
    const move = (t) => {
      let dx = t.clientX - jx, dy = t.clientY - jy; const d = Math.hypot(dx, dy);
      if (d > R) { dx = dx / d * R; dy = dy / d * R; }
      joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.joy.x = dx / R; this.joy.y = dy / R;
    };
    look.addEventListener('touchstart', (e) => { prevent(e); const t = e.changedTouches[0]; lookId = t.identifier; lx = t.clientX; ly = t.clientY; }, { passive: false });
    window.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyId) move(t);
        if (t.identifier === lookId) { this.lookDX += (t.clientX - lx) * 2.2; this.lookDY += (t.clientY - ly) * 2.2; lx = t.clientX; ly = t.clientY; }
      }
      if (this.enabled) prevent(e);
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyId) { joyId = null; this.joy.x = this.joy.y = 0; joyKnob.style.transform = ''; }
        if (t.identifier === lookId) lookId = null;
      }
    };
    window.addEventListener('touchend', end); window.addEventListener('touchcancel', end);
    root.querySelectorAll('[data-act]').forEach((b) => {
      b.addEventListener('touchstart', (e) => {
        prevent(e); e.stopPropagation();
        const a = b.dataset.act;
        if (a === 'run') { this.touchRun = !this.touchRun; b.classList.toggle('on', this.touchRun); }
        else if (a === 'crouch') { this.actions.push('crouchToggle'); }
        else this.actions.push(a);
      }, { passive: false });
    });
    // 阻止雙指縮放
    document.addEventListener('gesturestart', prevent, { passive: false });
  }

  // 每幀讀取
  moveVector() {
    let x = 0, y = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    x += this.joy.x; y += this.joy.y;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    return { x, y };
  }
  get running() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchRun; }
  get crouchHeld() { return this.keys.has('ControlLeft') || this.keys.has('ControlRight'); }
  consumeLook() { const r = [this.lookDX, this.lookDY]; this.lookDX = this.lookDY = 0; return r; }
  consumeActions() { const a = this.actions; this.actions = []; return a; }
  clear() { this.actions = []; this.lookDX = this.lookDY = 0; this.keys.clear(); }
}
