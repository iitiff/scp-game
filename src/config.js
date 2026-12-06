// =============================================================
// 全域設定：所有遊戲平衡數值集中於此，方便後續調整
// =============================================================

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'dudu_game_save_v1';
export const META_KEY = 'dudu_game_meta_v1';
export const SETTINGS_KEY = 'dudu_game_settings_v1';

// 地圖尺寸
export const CELL = 3;          // 每格公尺數
export const WALL_H = 3.2;      // 牆高

// 玩家數值
export const PLAYER = {
  radius: 0.32,
  eye: 1.62,
  crouchEye: 1.0,
  walkSpeed: 3.3,
  runSpeed: 5.9,
  crouchSpeed: 1.6,
  maxHp: 100,
  maxStamina: 100,
  staminaDrain: 17,      // 每秒跑步消耗
  staminaRegen: 13,      // 每秒恢復
  staminaDelay: 0.9,     // 停止跑步後多久開始恢復
  staminaMinToRun: 15,   // 體力耗盡後需恢復至此才可再跑
  flashlightDrain: 100 / 170, // 每秒消耗百分比（約 170 秒用完）
  flashlightBeamDrainMult: 2.2, // 照射索光者時的額外消耗倍率
  duduDrain: 100 / 600,  // 每秒消耗百分比
  duduScanCost: 15,
  invulnAfterHit: 1.4,
  interactRange: 2.6,
  interactAngle: 0.75,   // 弧度
  // 步伐長度（公尺），用於腳步聲及聲音事件
  stepLenWalk: 1.7,
  stepLenRun: 2.3,
  stepLenCrouch: 1.2,
  // 聲音事件強度（可被聽見的半徑，公尺）
  noiseWalk: 9,
  noiseRun: 19,
  noiseCrouch: 2.8,
  noiseDoor: 11,
  noisePickup: 4,
  noiseConsole: 6,
  // 理智值
  sanityDarkDrain: 0.55,
  sanityCreatureDrain: 1.6,
  sanityRegen: 0.6,
  // 物品效果
  medkitHeal: 50,
  batteryCharge: 100,
  chipCharge: 50,
};

// 異常生物飢餓
export const HUNGER = {
  initial: 65,
  ratePerMin: 1.3,       // 普通難度下每分鐘上升
  feedAmount: 25,
  feedCooldown: 60,      // 餵養終端冷卻秒數
  stages: [
    { max: 29, name: '穩定', key: 'stable' },
    { max: 59, name: '不穩定', key: 'unstable' },
    { max: 84, name: '攻擊性', key: 'aggressive' },
    { max: 100, name: '完全失控', key: 'rampage' },
  ],
};

// 各異常生物基本數值
export const CREATURES = {
  lux: {
    name: '索光者 LUX', speed: 2.4, chaseSpeed: 3.4, radius: 0.6,
    damage: 22, attackCooldown: 2.4, attackRange: 1.5,
    detectRange: 11, sightRange: 18,
    drainTime: 2.6,        // 熄滅一盞燈所需秒數
    repelAngle: 0.26,      // 手電筒照射判定角度（弧度）
    repelRange: 13,
    repelTime: 3.2,
    lightRadius: 5.2,      // 燈光照亮半徑
  },
  echo: {
    name: '回聲巢 ECHO', speed: 2.0, chaseSpeed: 3.9, radius: 0.7,
    damage: 28, attackCooldown: 2.6, attackRange: 1.6,
    hearMult: 1.0, investigateTime: 5,
    rhythmBoost: 1.5,      // 腳步節奏被鎖定時的聽力加成
    replayInterval: 9,
  },
  blank: {
    name: '空白 BLANK', speed: 1.9, chaseSpeed: 3.1, radius: 0.6,
    damage: 20, sanityDamage: 18, attackCooldown: 2.6, attackRange: 1.5,
    sightRange: 15, fov: 2.1, tamperInterval: 18,
  },
  maw: {
    name: '永飢者 MAW', speed: 2.3, chaseSpeed: 3.7, radius: 0.95,
    damage: 38, attackCooldown: 3.0, attackRange: 2.2,
    sightRange: 22, hearRange: 7, eatTime: 3.2, doorEatTime: 4.5,
    growthPerSec: 0.0011, growthPerEat: 0.07, maxScale: 1.75,
    baitTime: 6,
    fieldDuration: 35,     // 重力場維持秒數
    fieldRecharge: 12,
  },
};

// 難度
// 補給數量：由 level.js 物品的 supply 標記決定（plus＝簡單／普通才有，easy＝只有簡單才有）
export const DIFFICULTY = {
  easy:   { name: '簡單', time: 25 * 60, speed: 0.8, hunger: 0.7, hints: 'detailed', checkpoints: true },
  normal: { name: '普通', time: 20 * 60, speed: 1.0, hunger: 1.0, hints: 'normal',   checkpoints: true },
  hard:   { name: '困難', time: 15 * 60, speed: 1.3, hunger: 1.5, hints: 'minimal',  checkpoints: false },
};

// 畫質
export const QUALITY = {
  low:    { scale: 0.38, lights: 5, fogFar: 24 },
  medium: { scale: 0.55, lights: 7, fogFar: 30 },
  high:   { scale: 0.8,  lights: 9, fogFar: 34 },
};

export const DEFAULT_SETTINGS = {
  master: 0.8,
  sfx: 0.9,
  music: 0.6,
  muted: false,
  sensitivity: 1.0,
  invertY: false,
  quality: 'auto',
  jitter: true,
  subtitles: true,
  fov: 72,
};
