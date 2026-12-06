// =============================================================
// SaveManager：localStorage 存檔（含版本管理與損壞處理）
// AchievementManager：成就與通關紀錄（獨立於單局存檔）
// =============================================================
import { SAVE_KEY, META_KEY, SETTINGS_KEY, SAVE_VERSION, DEFAULT_SETTINGS } from './config.js';
import { ACHIEVEMENTS } from './text.js';

function storageOk() {
  try { const k = '__dudu_test__'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return true; } catch (e) { return false; }
}

export class SaveManager {
  constructor() { this.available = storageOk(); this.lastError = null; }

  save(state) {
    if (!this.available) return false;
    try {
      const data = { v: SAVE_VERSION, savedAt: Date.now(), state };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      return true;
    } catch (e) { this.lastError = e; return false; }
  }

  // 回傳 { state } 或 { error }；不會拋出例外
  load() {
    if (!this.available) return { error: 'unavailable' };
    let raw;
    try { raw = localStorage.getItem(SAVE_KEY); } catch (e) { return { error: 'unavailable' }; }
    if (!raw) return { error: 'none' };
    try {
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || !data.state) throw new Error('bad');
      const st = this.migrate(data);
      if (!this.validate(st)) throw new Error('invalid');
      return { state: st };
    } catch (e) { return { error: 'corrupt' }; }
  }

  migrate(data) {
    // 版本管理：目前只有 v1；未來版本在此轉換
    if (data.v !== SAVE_VERSION) throw new Error('version');
    return data.state;
  }

  validate(s) {
    const okNum = (n) => typeof n === 'number' && isFinite(n);
    if (!s || typeof s.name !== 'string' || !s.player || !s.flags || !s.creatures) return false;
    if (!okNum(s.timeLeft) || !okNum(s.player.hp) || !Array.isArray(s.slots) || s.slots.length !== 6) return false;
    for (const k of ['lux', 'echo', 'blank', 'maw']) if (!s.creatures[k] || !okNum(s.creatures[k].hunger)) return false;
    return true;
  }

  hasSave() { return this.load().state != null; }
  clear() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }

  loadSettings() {
    try { const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); return { ...DEFAULT_SETTINGS, ...(s || {}) }; }
    catch (e) { return { ...DEFAULT_SETTINGS }; }
  }
  saveSettings(s) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (e) {} }
}

export class AchievementManager {
  constructor(onUnlock) {
    this.onUnlock = onUnlock;
    this.meta = { achievements: {}, endings: {}, bestTime: null, bestiary: {}, runs: 0 };
    try { const m = JSON.parse(localStorage.getItem(META_KEY) || 'null'); if (m && typeof m === 'object') this.meta = { ...this.meta, ...m }; } catch (e) {}
  }
  persist() { try { localStorage.setItem(META_KEY, JSON.stringify(this.meta)); } catch (e) {} }
  has(id) { return !!this.meta.achievements[id]; }
  unlock(id) {
    if (this.has(id)) return;
    const a = ACHIEVEMENTS.find(x => x.id === id); if (!a) return;
    this.meta.achievements[id] = Date.now(); this.persist();
    if (this.onUnlock) this.onUnlock(a);
  }
  seeCreature(key) { if (!this.meta.bestiary[key]) { this.meta.bestiary[key] = 1; this.persist(); } }
  learnCreature(key) { this.meta.bestiary[key] = 2; this.persist(); }
  recordEnding(type, time) {
    this.meta.endings[type] = (this.meta.endings[type] || 0) + 1;
    if (type !== 'fail' && (this.meta.bestTime == null || time < this.meta.bestTime)) this.meta.bestTime = time;
    this.persist();
  }
}
