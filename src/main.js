// =============================================================
// 進入點：建立遊戲實例
// =============================================================
import { Game } from './game.js';

function boot() {
  const root = document.getElementById('app');
  try {
    const game = new Game(root);
    // 開發與自動化測試使用（不影響正常遊玩）
    window.__DUDU = game;
  } catch (e) {
    console.error(e);
    root.innerHTML = `<div style="color:#eee;font:16px sans-serif;padding:40px;text-align:center">
      <h2>無法啟動遊戲</h2><p>你的瀏覽器可能不支援 WebGL。請使用最新版 Chrome、Edge、Firefox 或 Safari。</p>
      <pre style="color:#f88;white-space:pre-wrap">${String(e && e.message || e).replace(/</g, '&lt;')}</pre></div>`;
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
