// =============================================================
// MissionManager：依目前進度產生任務目標、收容檢查清單與嘟嘟掃描目標
// =============================================================

export class MissionManager {
  constructor(game) { this.game = game; }
  get s() { return this.game.state; }
  get F() { return this.game.state.flags; }

  stage() {
    const s = this.s, F = this.F, C = s.creatures;
    if (!F.cell_open) return 'wake';
    if (!s.keys.flashlight) return 'flashlight';
    if (!s.keys.L1) return 'L1';
    if (!C.lux.contained) return 'lux';
    if (!C.echo.contained) return 'echo';
    if (!C.blank.contained) return 'blank';
    if (!C.maw.contained) return 'maw';
    if (!F.control_restored) return 'control';
    if (!s.keys.PASS) return 'office';
    return 'escape';
  }

  containedCount() { const C = this.s.creatures; return ['lux', 'echo', 'blank', 'maw'].filter(k => C[k].contained).length; }

  // 回傳 { title, items: [{text, done}] }
  objective() {
    const s = this.s, F = this.F, Q = s.quest, st = this.stage();
    const hasDoc = (id) => s.docs.includes(id);
    switch (st) {
      case 'wake': return { title: '保持冷靜……', items: [] };
      case 'flashlight': return { title: '取得牢房內的手電筒', items: [] };
      case 'L1': return { title: '前往警衛室，取得第 1 級通行卡', items: [] };
      case 'lux': return { title: '收容索光者（A1 能源研究區）', items: [
        { text: '閱讀研究檔案（能源實驗室）', done: hasDoc('lux') },
        { text: '安裝發射器 γ 的零件', done: !!F.lux_part_installed },
        { text: `依正確順序啟動發射器（${(F.lux_seq || []).length}/3）`, done: !!F.lux_emitters_done },
        { text: '啟動餵養頻率光源', done: !!F.lux_lure },
        { text: '索光者進入收容範圍後啟動收容鎖', done: false },
      ] };
      case 'echo': {
        const n = ['smp_machine', 'smp_water', 'smp_signal'].filter(k => Q[k]).length;
        return { title: '收容回聲巢（A2 聲音研究區）', items: [
          { text: '取得聲音錄製器', done: !!s.keys.recorder },
          { text: `錄製三種聲音（${n}/3）`, done: n === 3 },
          { text: '在合成室合成新聲音', done: !!Q.newsound },
          { text: '在收容室播放新聲音', done: !!F.echo_playing },
          { text: '回聲巢進入收容範圍後啟動收容鎖', done: false },
        ] };
      }
      case 'blank': {
        const n = ['mem1', 'mem2', 'mem3'].filter(hasDoc).length;
        return { title: '收容空白（A3 記憶研究區）', items: [
          { text: `找到紙本記憶紀錄（${n}/3）`, done: n === 3 },
          { text: '在 3-04 完成記憶重建', done: !!F.blank_mem_done },
          { text: '啟動知識餵養系統（收容室）', done: !!F.blank_feed },
          { text: '空白進入收容範圍後啟動收容鎖', done: false },
        ] };
      }
      case 'maw': {
        const locks = [1, 2, 3].filter(i => F['maw_lock' + i]).length;
        return { title: '收容永飢者（A4 重度收容區）', items: [
          { text: `收集發電機零件（${Math.min(3, Q.genpart || 0)}/3）`, done: (Q.genpart || 0) >= 3 || !!F.maw_gen_fixed },
          { text: '修復重力收容發電機', done: !!F.maw_gen_fixed },
          { text: '製造高密度物質誘餌', done: !!Q.hdbait || !!F.maw_bait_placed },
          { text: '將誘餌放上重力平台', done: !!F.maw_bait_placed },
          { text: '永飢者進入範圍後啟動重力場', done: this.game.fieldActive || !!F.maw_locked },
          { text: `啟動三道收容鎖（${locks}/3）`, done: !!F.maw_locked },
          { text: '切斷外部能源（主走廊南端）', done: false },
        ] };
      }
      case 'control': return { title: '前往 A5 中央控制室，恢復基地控制', items: [] };
      case 'office': return { title: '指揮官命令：前往撤離平台 B', items: [
        { text: '（嘟嘟）先去指揮官辦公室看看', done: false },
      ] };
      case 'escape': return { title: '從維修豎井逃離基地', items: [
        { text: F.truth_broadcast ? '真相已對外廣播' : '（可選）收集全部機密檔案並於中央終端廣播', done: !!F.truth_broadcast },
      ] };
    }
    return { title: '', items: [] };
  }

  // 嘟嘟掃描：下一個目標的物件 id
  scanTarget() {
    const s = this.s, F = this.F, Q = s.quest, st = this.stage();
    const has = (id) => s.docs.includes(id);
    const picked = (id) => s.picked[id];
    switch (st) {
      case 'flashlight': return 'i_flashlight';
      case 'L1': return 'i_L1';
      case 'lux':
        if (!has('lux')) return 'doc_lux';
        if (!F.lux_part_installed && !Q.luxpart) return 'i_luxpart';
        if (!F.lux_part_installed) return 'emit_gamma';
        if (!F.lux_emitters_done) { const order = ['emit_beta', 'emit_gamma', 'emit_alpha']; return order[(F.lux_seq || []).length]; }
        if (!F.lux_lure) return 'lux_lure';
        return 'lux_lock';
      case 'echo':
        if (!s.keys.recorder) return 'i_recorder';
        for (const k of ['machine', 'water', 'signal']) if (!Q['smp_' + k]) return 'smp_' + k;
        if (!Q.newsound) return 'echo_synth';
        if (!F.echo_playing) return 'echo_play';
        return 'echo_lock';
      case 'blank':
        for (const [d, id] of [['mem1', 'mem_1'], ['mem2', 'mem_2'], ['mem3', 'mem_3']]) if (!has(d)) return id;
        if (!F.blank_mem_done) return 'blank_mem';
        if (!F.blank_feed) return 'blank_feed';
        return 'blank_lock';
      case 'maw':
        if (!F.maw_gen_fixed) { for (const id of ['i_gen1', 'i_gen2', 'i_gen3']) if (!picked(id)) return id; return 'maw_gen'; }
        if (!Q.hdbait && !F.maw_bait_placed) return 'maw_fab';
        if (!F.maw_bait_placed) return 'maw_pad';
        if (!this.game.fieldActive && !F.maw_locked) return 'maw_field';
        if (!F.maw_locked) { for (const i of [1, 2, 3]) if (!F['maw_lock' + i]) return 'maw_lock' + i; }
        return 'maw_power';
      case 'control': return 'central';
      case 'office': return 'i_pass';
      case 'escape': return 'exit_secret';
    }
    return null;
  }
}
