// =============================================================
// LevelManager（執行期）：由地圖資料建立 3D 場景、門、燈光、互動物件
// =============================================================
import * as THREE from 'three';
import { CELL, WALL_H, CREATURES } from './config.js';
import { AREAS, cellCenter } from './level.js';
import { GridMap } from './grid.js';
import * as TX from './textures.js';
import { ITEM_DEFS } from './text.js';

const tmpM = new THREE.Matrix4();
const tmpC = new THREE.Color();

class Door {
  constructor(def, mesh, light) {
    this.def = def; this.id = def.id; this.mesh = mesh; this.light = light;
    this.open = false; this.t = 0; this.eaten = false; this.locked = true;
    this.baseY = WALL_H / 2;
  }
  isPassable() { return this.eaten || (this.open && this.t > 0.75); }
  update(dt) {
    const target = this.open ? 1 : 0;
    if (this.t !== target) {
      const sp = this.def.kind === 'heavy' ? 1.3 : 1.8;
      this.t += Math.sign(target - this.t) * dt * sp;
      this.t = Math.max(0, Math.min(1, this.t));
      if (this.mesh) this.mesh.position.y = this.baseY + this.t * WALL_H * 0.9;
    }
  }
}

export class World {
  constructor(layout, state, renderer) {
    this.layout = layout; this.state = state; this.R = renderer;
    this.grid = new GridMap(layout);
    this.scene = new THREE.Scene();
    this.doors = []; this.doorById = {};
    this.lamps = []; this.litCount = new Uint8Array(layout.W * layout.H);
    this.interactables = []; this.byId = {};
    this.signs = []; this.traps = []; this.edibles = []; this.zones = {}; this.exits = [];
    this.animated = []; // 每幀更新的視覺動畫
    this.time = 0;
    this.mats = {};
    this.glowCache = {};
    this.build();
  }

  ps1(mat) { return this.R.ps1(mat); }
  glow(color) {
    if (!this.glowCache[color]) this.glowCache[color] = new THREE.SpriteMaterial({ map: TX.makeGlowTexture(color), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    return this.glowCache[color];
  }

  build() {
    const L = this.layout, S = this.scene;
    S.background = new THREE.Color(0x030405);
    S.fog = new THREE.Fog(0x030405, 3, this.R.fogFar);
    this.hemi = new THREE.HemisphereLight(0x7a8a99, 0x1a1410, 0.55);
    S.add(this.hemi);

    const wallTex = TX.makeWallTextures();
    const floorTex = TX.makeFloorTextures();
    this.floorTex = floorTex;

    // ---- 地板（依區域風格分組）----
    const floorGroups = {};
    const ceilCells = [];
    for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
      const i = y * L.W + x; if (!L.tile[i]) continue;
      const a = L.area[i] || 'DOOR'; const st = AREAS[a].style;
      (floorGroups[st] = floorGroups[st] || []).push([x, y, a]);
      ceilCells.push([x, y]);
    }
    const fg = new THREE.PlaneGeometry(CELL, CELL); fg.rotateX(-Math.PI / 2);
    for (const st in floorGroups) {
      const cells = floorGroups[st];
      const mat = this.ps1(new THREE.MeshLambertMaterial({ map: floorTex[st] || floorTex.concrete }));
      const im = new THREE.InstancedMesh(fg, mat, cells.length);
      cells.forEach(([x, y, a], k) => {
        tmpM.makeTranslation((x + 0.5) * CELL, 0, (y + 0.5) * CELL); im.setMatrixAt(k, tmpM);
        tmpC.set(AREAS[a].color).lerp(new THREE.Color(1, 1, 1), 0.72); im.setColorAt(k, tmpC);
      });
      S.add(im);
    }
    const cg = new THREE.PlaneGeometry(CELL, CELL); cg.rotateX(Math.PI / 2);
    const cim = new THREE.InstancedMesh(cg, this.ps1(new THREE.MeshLambertMaterial({ map: floorTex.ceiling })), ceilCells.length);
    ceilCells.forEach(([x, y], k) => { tmpM.makeTranslation((x + 0.5) * CELL, WALL_H, (y + 0.5) * CELL); cim.setMatrixAt(k, tmpM); });
    S.add(cim);

    // ---- 牆（只建立與地板相鄰的牆格）----
    const wallGroups = {};
    for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
      if (L.tile[y * L.W + x]) continue;
      let a = null;
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < L.W && ny < L.H && L.tile[ny * L.W + nx]) { a = L.area[ny * L.W + nx] || 'DOOR'; if (a !== 'DOOR') break; }
      }
      if (!a) continue;
      const st = AREAS[a].style;
      (wallGroups[st] = wallGroups[st] || []).push([x, y, a]);
    }
    const wg = new THREE.BoxGeometry(CELL, WALL_H, CELL);
    for (const st in wallGroups) {
      const cells = wallGroups[st];
      const mat = this.ps1(new THREE.MeshLambertMaterial({ map: wallTex[st] || wallTex.concrete }));
      const im = new THREE.InstancedMesh(wg, mat, cells.length);
      cells.forEach(([x, y, a], k) => {
        tmpM.makeTranslation((x + 0.5) * CELL, WALL_H / 2, (y + 0.5) * CELL); im.setMatrixAt(k, tmpM);
        tmpC.set(AREAS[a].color).lerp(new THREE.Color(1, 1, 1), 0.6); im.setColorAt(k, tmpC);
      });
      S.add(im);
    }

    this.buildDoors();
    this.buildLamps();
    this.buildSigns();
    this.buildLines();
    this.buildEntities();
    this.buildDecor();
  }

  // ---------------- 門 ----------------
  buildDoors() {
    const L = this.layout;
    const metal = this.ps1(new THREE.MeshLambertMaterial({ color: 0x3a3d40 }));
    for (const def of L.doors) {
      const ew = L.tile[def.y * L.W + def.x - 1] && L.tile[def.y * L.W + def.x + 1];
      const [c, ctx] = TX.makeTextCanvas(128, 128);
      TX.drawDoorTexture(ctx, 128, 128, def.label, def.sub, def.color, def.kind);
      const tex = TX.toTex(c, 1);
      const face = this.ps1(new THREE.MeshLambertMaterial({ map: tex }));
      const th = def.kind === 'heavy' ? 0.45 : 0.25;
      const geo = ew ? new THREE.BoxGeometry(th, WALL_H, CELL) : new THREE.BoxGeometry(CELL, WALL_H, th);
      const mats = ew ? [face, face, metal, metal, metal, metal] : [metal, metal, metal, metal, face, face];
      const mesh = new THREE.Mesh(geo, mats);
      const p = cellCenter(def.x, def.y);
      mesh.position.set(p.x, WALL_H / 2, p.z);
      this.scene.add(mesh);
      // 門禁狀態燈
      let light = null;
      if (def.kind !== 'vent' && def.kind !== 'cell') {
        light = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
        const off = CELL / 2 - 0.3;
        if (ew) light.position.set(p.x, 2.6, p.z - off); else light.position.set(p.x - off, 2.6, p.z);
        // 兩側都放
        const l2 = light.clone(); l2.material = light.material;
        if (ew) { light.position.x -= th; l2.position.x += th; } else { light.position.z -= th; l2.position.z += th; }
        this.scene.add(light, l2);
      }
      const door = new Door(def, mesh, light);
      door.ew = ew;
      const saved = this.state.doors[def.id];
      if (saved === 'open' || saved === true) { door.open = true; door.t = 1; mesh.position.y = WALL_H / 2 + WALL_H * 0.9; }
      if (saved === 'eaten') { door.eaten = true; door.open = true; door.t = 1; mesh.visible = false; }
      if (def.kind === 'vent' && door.open) mesh.visible = false;
      this.doors.push(door); this.doorById[def.id] = door;
      this.grid.doorAt.set(def.y * L.W + def.x, door);
    }
  }
  setDoorLight(door, ok) {
    if (door.light) door.light.material.color.setHex(door.open ? 0x20ff60 : ok ? 0xffc020 : 0xff2020);
  }

  // ---------------- 燈光 ----------------
  buildLamps() {
    const L = this.layout;
    const lampGeo = new THREE.BoxGeometry(0.9, 0.12, 0.5);
    const places = [];
    for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
      const i = y * L.W + x; if (!L.tile[i]) continue;
      const a = L.area[i]; if (!a || a === 'DOOR') continue;
      if (this.grid.doorAt.has(i)) continue;
      let near = false;
      for (const p of places) if (Math.abs(p[0] - x) <= 2 && Math.abs(p[1] - y) <= 2) { near = true; break; }
      if (!near) places.push([x, y, a]);
    }
    const lr = CREATURES.lux.lightRadius;
    for (const [x, y, a] of places) {
      const p = cellCenter(x, y);
      const color = AREAS[a].lamp;
      const mat = new THREE.MeshBasicMaterial({ color });
      const mesh = new THREE.Mesh(lampGeo, mat); mesh.position.set(p.x, WALL_H - 0.07, p.z);
      this.scene.add(mesh);
      const lamp = { x: p.x, z: p.z, cx: x, cy: y, area: a, on: true, mesh, mat, color: new THREE.Color(color),
        cells: [], drain: 0, flicker: 0, alarm: a === 'HUB' && (x % 2 === 0), id: this.lamps.length };
      // 照亮範圍（同區域、有視線）
      const rc = Math.ceil(lr / CELL);
      for (let j = y - rc; j <= y + rc; j++) for (let i = x - rc; i <= x + rc; i++) {
        if (!this.grid.isFloor(i, j)) continue;
        const q = cellCenter(i, j); if (Math.hypot(q.x - p.x, q.z - p.z) > lr) continue;
        if (!this.grid.los(p.x, p.z, q.x, q.z, (cx, cy) => !this.grid.isFloor(cx, cy))) continue;
        lamp.cells.push(j * L.W + i);
      }
      this.lamps.push(lamp);
    }
    // A1：初始時部分燈光已被吞噬（索光者的巢穴與收容室）
    for (const lamp of this.lamps) {
      if (lamp.area === 'A1' && ((lamp.cx >= 34 && lamp.cy >= 11 && lamp.cy <= 15) || (lamp.cy <= 8 && lamp.cx >= 29))) lamp.on = false;
      // A1 北段走廊
      if (lamp.area === 'A1' && lamp.cx === 26 && lamp.cy <= 5) lamp.on = false;
      // A3 部分房間昏暗，A4 部分損壞
      if (lamp.area === 'A4' && (lamp.cx + lamp.cy) % 4 === 1) { lamp.on = false; lamp.broken = true; }
    }
    // 主控恢復後全部恢復
    if (this.state.flags.control_restored) this.lamps.forEach(l => { if (!l.broken) l.on = true; });
    for (const lamp of this.lamps) { if (lamp.on) this._lit(lamp, 1); this._lampVisual(lamp); }
  }
  _lit(lamp, d) { for (const c of lamp.cells) this.litCount[c] += d; }
  _lampVisual(lamp) { lamp.mat.color.copy(lamp.color).multiplyScalar(lamp.on ? 1 : 0.06); }
  setLamp(lamp, on) {
    if (lamp.on === on) return;
    lamp.on = on; this._lit(lamp, on ? 1 : -1); this._lampVisual(lamp); lamp.drain = 0;
  }
  isLitCell(x, y) { return this.litCount[y * this.layout.W + x] > 0; }
  isLitAt(wx, wz) { const [x, y] = this.grid.cellOf(wx, wz); return this.grid.inside(x, y) && this.isLitCell(x, y); }

  // ---------------- 看板 ----------------
  buildSigns() {
    for (const def of this.layout.signs) {
      const [c, ctx] = TX.makeTextCanvas(128, 40);
      const tex = TX.toTex(c, 1);
      const mat = new THREE.MeshBasicMaterial({ map: tex });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.47), mat);
      const p = cellCenter(def.x, def.y);
      // dir：看板位於門洞的哪一側（n/s/e/w），face_x：懸掛看板面向
      const half = CELL / 2 - 0.02;
      // 看板只有正面（避免文字鏡像），法線朝向觀看者
      if (def.dir === 'n') { mesh.position.set(p.x, 2.75, p.z - half); mesh.rotation.y = Math.PI; }
      else if (def.dir === 's') { mesh.position.set(p.x, 2.75, p.z + half); }
      else if (def.dir === 'e') { mesh.position.set(p.x + half, 2.75, p.z); mesh.rotation.y = Math.PI / 2; }
      else if (def.dir === 'w') { mesh.position.set(p.x - half, 2.75, p.z); mesh.rotation.y = -Math.PI / 2; }
      else if (def.dir === 'face_n') { mesh.position.set(p.x, 2.5, p.z); mesh.rotation.y = Math.PI; }
      else if (def.dir === 'face_w') { mesh.position.set(p.x, 2.5, p.z); mesh.rotation.y = -Math.PI / 2; }
      this.scene.add(mesh);
      const sign = { def, ctx, tex, mesh, text: def.text, shown: def.text, glitch: false };
      sign.draw = (text, glitch = false) => {
        sign.shown = text; sign.glitch = glitch;
        TX.drawSign(ctx, 128, 40, text, { electronic: def.electronic, glitch, color: def.exit ? '#ff5050' : undefined, border: def.exit ? '#ff3030' : undefined });
        tex.needsUpdate = true;
      };
      sign.draw(def.text);
      this.signs.push(sign);
      // 實體噴漆房號（地面，永遠可靠）
      if (def.room) {
        const st = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.7), new THREE.MeshLambertMaterial({ map: TX.makeFloorStencil(def.room === '收容室' ? 'BLANK' : def.room), transparent: true, depthWrite: false }));
        st.rotation.x = -Math.PI / 2; st.position.set(p.x, 0.02, p.z);
        if (def.dir === 'e' || def.dir === 'w') st.rotation.z = Math.PI / 2;
        this.scene.add(st);
      }
    }
  }

  // ---------------- 地面標線（A3，永遠可靠）----------------
  buildLines() {
    const pass = (x, y) => this.grid.isFloor(x, y) && this.layout.area[y * this.layout.W + x] === 'A3' || (x === 44 && y === 22);
    this.layout.lines.forEach((ln, k) => {
      const path = this.grid.bfsPath(ln.from[0], ln.from[1], ln.to[0], ln.to[1], pass);
      if (!path) return;
      const mat = new THREE.MeshLambertMaterial({ color: ln.color, emissive: ln.color, emissiveIntensity: 0.35 });
      const off = (k - 1) * 0.32;
      for (let i = 0; i < path.length - 1; i++) {
        const a = cellCenter(...path[i]), b = cellCenter(...path[i + 1]);
        const dx = b.x - a.x, dz = b.z - a.z; const len = Math.hypot(dx, dz);
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.14, len + 0.14), mat);
        m.rotation.x = -Math.PI / 2; m.rotation.z = -Math.atan2(dx, dz) + Math.PI;
        const nx = -dz / len, nz = dx / len;
        m.position.set((a.x + b.x) / 2 + nx * off, 0.015 + k * 0.001, (a.z + b.z) / 2 + nz * off);
        this.scene.add(m);
      }
    });
  }

  // ---------------- 互動物件 ----------------
  facingFor(x, y) {
    // 面向最開闊的方向；背靠牆
    let best = null, bestN = -1;
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      let n = 0; for (let k = 1; k <= 3; k++) { if (this.grid.isFloor(x + dx * k, y + dy * k)) n++; else break; }
      if (n > bestN) { bestN = n; best = [dx, dy]; }
    }
    return best;
  }

  buildEntities() {
    const diff = this.state.difficulty;
    for (const def of this.layout.entities) {
      if (def.supply === 'plus' && diff === 'hard') continue;
      if (def.supply === 'easy' && diff !== 'easy') continue;
      const p = cellCenter(def.x, def.y);
      const x = p.x + (def.ox || 0) * CELL, z = p.z + (def.oy || 0) * CELL;
      const obj = { id: def.id, def, x, z, y: 1.0, mesh: null, removed: false };
      if (def.type === 'item' || def.type === 'doc') {
        if (this.state.picked[def.id]) continue;
        this.makePickup(obj);
      } else if (def.type === 'console') {
        this.makeConsole(obj);
      } else if (def.type === 'sample') {
        this.makeSample(obj);
      } else if (def.type === 'decoy') {
        this.makeDecoy(obj);
      } else if (def.type === 'edible') {
        if (this.state.eaten && this.state.eaten[def.id]) continue;
        this.makeEdible(obj); this.edibles.push(obj); continue;
      } else if (def.type === 'trap') {
        this.makeTrap(obj); this.traps.push(obj); continue;
      } else if (def.type === 'zone') {
        this.makeZone(obj); this.zones[def.creature] = obj; continue;
      } else if (def.type === 'exit') {
        this.exits.push(obj); continue;
      }
      this.interactables.push(obj); this.byId[def.id] = obj;
    }
  }

  addTable(obj, h = 0.78) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.9, h, 0.6), this.mat('table', 0x3b3a36));
    t.position.set(obj.x, h / 2, obj.z); this.scene.add(t);
    this.grid.circles.push({ x: obj.x, z: obj.z, r: 0.42 });
    return h;
  }
  mat(key, color, extra = {}) {
    if (!this.mats[key]) this.mats[key] = this.ps1(new THREE.MeshLambertMaterial({ color, ...extra }));
    return this.mats[key];
  }

  makePickup(obj) {
    const def = obj.def; const g = new THREE.Group();
    const narrow = this.layout.area[def.y * this.layout.W + def.x] === 'HUB';
    const h = narrow ? 0.05 : this.addTable(obj);
    let m; let glowColor = '#ffffff';
    if (def.type === 'doc') {
      m = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.42), new THREE.MeshLambertMaterial({ map: TX.makePaperTexture(def.classified ? 'x' : ''), side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2; m.rotation.z = Math.random() * 0.6 - 0.3;
      glowColor = def.classified ? '#ff5050' : '#fff6d0';
    } else {
      const it = def.item; const info = ITEM_DEFS[it] || {};
      if (it === 'battery') { m = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 8), this.mat('bat', 0xe8c33a)); m.rotation.z = Math.PI / 2; glowColor = '#ffd84a'; }
      else if (it === 'medkit') { m = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.26), new THREE.MeshLambertMaterial({ map: TX.makeCrossTexture() })); glowColor = '#ff6060'; }
      else if (it === 'chip') { m = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.12), this.mat('chip', 0x2a8a50, { emissive: 0x115522 })); glowColor = '#50ff90'; }
      else if (it === 'scrap') { m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.15, 0), this.mat('scrapm', 0x8a8070)); glowColor = '#c0b0a0'; }
      else if (it === 'flashlight') { m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.3, 8), this.mat('fl', 0x2a2a2a)); m.rotation.z = Math.PI / 2; glowColor = '#fff0c0'; }
      else if (it === 'recorder') { m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.14), this.mat('rec', 0x2a3a5a, { emissive: 0x0a1530 })); glowColor = '#7ab0ff'; }
      else if (it === 'luxpart') { m = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), this.mat('luxp', 0xb0a0ff, { emissive: 0x302060 })); glowColor = '#c0a0ff'; }
      else if (it === 'genpart') { m = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.045, 5, 8), this.mat('genp', 0xa07040)); glowColor = '#ffa060'; }
      else { // 通行卡
        m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.015, 0.14), new THREE.MeshLambertMaterial({ color: info.color || '#ccc', emissive: info.color || '#333', emissiveIntensity: 0.4 }));
        glowColor = info.color || '#ffffff';
      }
    }
    m.position.y = 0.06; g.add(m);
    const sp = new THREE.Sprite(this.glow(glowColor)); sp.scale.set(0.9, 0.9, 1); sp.position.y = 0.12; g.add(sp);
    g.position.set(obj.x, h, obj.z);
    obj.y = h; obj.mesh = g; obj.spin = m; obj.glowSprite = sp;
    this.scene.add(g);
    this.animated.push((t) => { if (!obj.removed) { sp.material.opacity = 0.45 + 0.25 * Math.sin(t * 3 + obj.x); if (def.type === 'item') m.rotation.y = t * 0.8; } });
  }

  removeObj(obj) {
    obj.removed = true;
    if (obj.mesh) this.scene.remove(obj.mesh);
  }

  makeScreen(w = 128, h = 96) {
    const [c, ctx] = TX.makeTextCanvas(w, h);
    const tex = TX.toTex(c, 1);
    const scr = { c, ctx, tex, w, h, lines: [], color: '#6dffb0', glitch: 0 };
    scr.set = (lines, color = '#6dffb0', bg = '#04100a') => {
      scr.lines = lines; scr.color = color;
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = color; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
      let y = 5;
      lines.forEach((ln, i) => {
        const fs = i === 0 ? 13 : 11; ctx.font = `${i === 0 ? 'bold ' : ''}${fs}px sans-serif`;
        ctx.fillText(ln, 5, y, w - 10); y += fs + 4;
      });
      for (let i = 0; i < h; i += 3) { ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(0, i, w, 1); }
      tex.needsUpdate = true;
    };
    return scr;
  }

  makeConsole(obj) {
    const def = obj.def; const g = new THREE.Group();
    const f = this.facingFor(def.x, def.y);
    const yaw = Math.atan2(f[0], f[1]); // 面向 (dx,dy)
    // 背靠牆偏移
    if (!def.noCollide && !this.grid.isFloor(def.x - f[0], def.y - f[1])) { obj.x -= f[0] * 0.9; obj.z -= f[1] * 0.9; }
    obj.yaw = yaw;
    const kind = def.kind;
    if (kind === 'maw_pad') {
      // 重力平台
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 0.15, 10), this.mat('pad', 0x404850, { emissive: 0x101820 }));
      pad.position.y = 0.075; g.add(pad);
      obj.y = 0.6;
      obj.padMesh = pad;
    } else {
      const ped = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.0, 0.5), this.mat('ped', 0x2e3134));
      ped.position.y = 0.5; g.add(ped);
      const scr = this.makeScreen();
      const sm = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.52), new THREE.MeshBasicMaterial({ map: scr.tex }));
      sm.position.set(0, 1.25, 0.05); sm.rotation.x = -0.35; g.add(sm);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.56, 0.06), this.mat('ped', 0x2e3134));
      back.position.set(0, 1.25, 0.0); back.rotation.x = -0.35; g.add(back);
      obj.screen = scr; obj.y = 1.15;
      if (kind === 'emitter') {
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), new THREE.MeshLambertMaterial({ color: 0x404050, emissive: 0x000000 }));
        crystal.position.set(0, 2.3, -0.1); g.add(crystal);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 6), this.mat('pole', 0x555555)); pole.position.set(0, 1.75, -0.15); g.add(pole);
        obj.crystal = crystal;
        this.animated.push((t) => { crystal.rotation.y = t * (obj.active ? 2 : 0.2); });
      }
      if (kind === 'feed') {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 1.4, 8), new THREE.MeshLambertMaterial({ color: 0x406050, emissive: 0x0a2a18, transparent: true, opacity: 0.85 }));
        tank.position.set(0.6, 0.7, -0.05); g.add(tank);
      }
      if (kind === 'maw_lock' || kind === 'maw_field' || kind === 'maw_power' || kind === 'lux_lock' || kind === 'echo_lock' || kind === 'blank_lock') {
        const lever = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.4, 0.08), this.mat('lever', 0xc03020)); lever.position.set(0.3, 1.0, 0.2); g.add(lever);
        obj.lever = lever;
      }
      if (kind === 'maw_gen') {
        const gen = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 1.8, 10), this.mat('gen', 0x5a5248)); gen.position.set(-1.1, 0.9, -0.3); g.add(gen);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.08, 4, 14), new THREE.MeshBasicMaterial({ color: 0x302010 })); ring.rotation.x = Math.PI / 2; ring.position.set(-1.1, 1.5, -0.3); g.add(ring);
        obj.genRing = ring;
        this.animated.push((t) => { ring.rotation.z = obj.active ? t * 4 : 0; });
      }
      if (kind === 'maw_fab') {
        const fab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, 1.0), this.mat('fab', 0x4a4a52)); fab.position.set(-1.1, 0.8, -0.2); g.add(fab);
      }
      if (!def.noCollide) this.grid.circles.push({ x: obj.x, z: obj.z, r: 0.45 });
    }
    g.position.set(obj.x, 0, obj.z); g.rotation.y = yaw;
    obj.mesh = g; this.scene.add(g);
  }

  makeSample(obj) {
    const def = obj.def; const g = new THREE.Group();
    if (def.sample === 'machine') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, 1.0), this.mat('mach', 0x4a5058)); m.position.y = 0.7; g.add(m);
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.08, 6), this.mat('fan', 0x222222)); fan.rotation.x = Math.PI / 2; fan.position.set(0, 0.8, 0.52); g.add(fan);
      this.animated.push((t) => { fan.rotation.y = t * 9; });
      this.grid.circles.push({ x: obj.x, z: obj.z, r: 0.8 });
    } else if (def.sample === 'water') {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, CELL, 6), this.mat('pipe', 0x5a6a6a)); pipe.rotation.z = Math.PI / 2; pipe.position.y = 2.9; g.add(pipe);
      const pud = new THREE.Mesh(new THREE.CircleGeometry(0.8, 8), new THREE.MeshLambertMaterial({ color: 0x203040, emissive: 0x081018 })); pud.rotation.x = -Math.PI / 2; pud.position.y = 0.02; g.add(pud);
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.04, 4, 3), new THREE.MeshBasicMaterial({ color: 0x9fd0ff })); g.add(drop);
      this.animated.push((t) => { const k = (t * 0.9) % 1; drop.position.y = 2.8 - k * k * 2.8; });
    } else {
      const rack = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.0, 0.6), this.mat('rack', 0x22262a)); rack.position.y = 1.0; g.add(rack);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 4), this.mat('pole', 0x555555)); ant.position.y = 2.45; g.add(ant);
      const leds = [];
      for (let i = 0; i < 6; i++) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.02), new THREE.MeshBasicMaterial({ color: 0x30ff80 })); l.position.set(-0.25 + (i % 3) * 0.25, 1.4 - Math.floor(i / 3) * 0.3, 0.31); g.add(l); leds.push(l); }
      this.animated.push((t) => { leds.forEach((l, i) => { l.visible = Math.sin(t * (3 + i) + i) > 0; }); });
      this.grid.circles.push({ x: obj.x, z: obj.z, r: 0.5 });
    }
    g.position.set(obj.x, 0, obj.z); obj.mesh = g; obj.y = 1.2; this.scene.add(g);
  }

  makeDecoy(obj) {
    const def = obj.def; const g = new THREE.Group();
    if (def.decoy === 'valve') {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 2.8, 6), this.mat('pipe', 0x5a6a6a)); pipe.position.set(-1.2, 1.4, 0); g.add(pipe);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 4, 10), this.mat('valve', 0xb03020)); wheel.position.set(-1.0, 1.3, 0); wheel.rotation.y = Math.PI / 2; g.add(wheel);
      obj.wheel = wheel;
    } else if (def.decoy === 'speaker') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.5), this.mat('spk', 0x1a1a1a)); box.position.set(1.1, 2.2, 0); g.add(box);
      const cone = new THREE.Mesh(new THREE.CircleGeometry(0.25, 8), this.mat('cone', 0x444444)); cone.position.set(0.84, 2.2, 0); cone.rotation.y = -Math.PI / 2; g.add(cone);
      const btn = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.2), this.mat('ped', 0x2e3134)); btn.position.set(1.2, 1.1, 0); g.add(btn);
    } else {
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.0, 8), this.mat('motor', 0x5a5040)); motor.rotation.z = Math.PI / 2; motor.position.set(0, 0.5, 1.0); g.add(motor);
      obj.motor = motor;
      this.grid.circles.push({ x: obj.x, z: obj.z + 1.0, r: 0.55 });
    }
    g.position.set(obj.x, 0, obj.z); obj.mesh = g; obj.y = 1.2; this.scene.add(g);
  }

  makeEdible(obj) {
    const g = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.3 + Math.random() * 0.4, 0.2 + Math.random() * 0.3, 0.3 + Math.random() * 0.4), this.mat('scrap' + (i % 2), i % 2 ? 0x6a5040 : 0x505860));
      b.position.set((Math.random() - 0.5) * 0.9, 0.15 + i * 0.08, (Math.random() - 0.5) * 0.9); b.rotation.y = Math.random() * 3; g.add(b);
    }
    g.position.set(obj.x, 0, obj.z); obj.mesh = g; this.scene.add(g);
  }

  makeTrap(obj) {
    const g = new THREE.Group();
    const wire = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.03, 3, 8), this.mat('wire', 0x202020)); wire.rotation.x = Math.PI / 2; wire.position.y = 0.04; g.add(wire);
    const mat = new THREE.SpriteMaterial({ map: TX.makeSparkTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const sp = new THREE.Sprite(mat); sp.scale.set(1.0, 1.0, 1); sp.position.y = 0.5; g.add(sp);
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(CELL * 0.9, CELL * 0.9), new THREE.MeshLambertMaterial({ map: TX.makeHazardStripe(), transparent: true, opacity: 0.45 }));
    stripe.rotation.x = -Math.PI / 2; stripe.position.y = 0.012; g.add(stripe);
    g.position.set(obj.x, 0, obj.z); obj.mesh = g; this.scene.add(g);
    this.animated.push((t) => { sp.visible = Math.sin(t * 13 + obj.x * 3 + obj.z) > 0.2; sp.material.rotation = t * 7; });
  }

  makeZone(obj) {
    const r = obj.def.r;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshLambertMaterial({ map: TX.makeHazardRing(), transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(obj.x, 0.02, obj.z); this.scene.add(m);
    obj.r = r; obj.mesh = m;
    if (obj.def.creature === 'lux') {
      // 餵養頻率光源：懸吊燈具
      const bulb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 0), new THREE.MeshBasicMaterial({ color: 0x302838 }));
      bulb.position.set(obj.x, 2.5, obj.z); this.scene.add(bulb);
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 4), this.mat('pole', 0x555555)); cable.position.set(obj.x, 2.95, obj.z); this.scene.add(cable);
      obj.bulb = bulb;
    }
    if (obj.def.creature === 'echo') {
      const spk = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 0.6, 8), this.mat('spk', 0x1a1a1a)); spk.position.set(obj.x, 2.8, obj.z); this.scene.add(spk);
    }
    if (obj.def.creature === 'maw') {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.12, 4, 20), new THREE.MeshBasicMaterial({ color: 0x203040 }));
      ring.rotation.x = Math.PI / 2; ring.position.set(obj.x, 2.9, obj.z); this.scene.add(ring);
      obj.ring = ring;
    }
  }

  // ---------------- 裝飾 ----------------
  buildDecor() {
    const L = this.layout;
    // 管線：沿中央走廊天花板
    const pipeMat = this.mat('pipe', 0x5a6a6a);
    const pg = new THREE.CylinderGeometry(0.1, 0.1, 40 * CELL, 6); pg.rotateZ(Math.PI / 2);
    const p1 = new THREE.Mesh(pg, pipeMat); p1.position.set(34 * CELL, WALL_H - 0.25, 23.15 * CELL); this.scene.add(p1);
    const p2 = new THREE.Mesh(pg, this.mat('pipe2', 0x6a4a3a)); p2.position.set(34 * CELL, WALL_H - 0.45, 23.12 * CELL); this.scene.add(p2);
    // 牢房床鋪
    for (const [x, y] of [[2, 21], [6, 21]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 2.0), this.mat('bed', 0x3a3a40));
      const p = cellCenter(x, y); b.position.set(p.x - 0.8, 0.22, p.z); this.scene.add(b);
    }
    // A0 起始牢房的暗示：牆上刻字（實體看板）
    // 製作資訊：區域入口大型地面字
    const areaMarks = [['A1', 26, 21], ['A2', 26, 27], ['A3', 44, 21], ['A4', 44, 27], ['A5', 55, 24]];
    for (const [t, x, y] of areaMarks) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshLambertMaterial({ map: TX.makeFloorStencil(t, AREAS[t].color), transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; const p = cellCenter(x, y); m.position.set(p.x, 0.02, p.z); this.scene.add(m);
    }
    // 中央控制室大型螢幕牆
    const scr = this.makeScreen(256, 96);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.9), new THREE.MeshBasicMaterial({ map: scr.tex }));
    const p = cellCenter(59, 21); wall.position.set(p.x, 2.0, 21 * CELL + 0.05); this.scene.add(wall);
    this.bigScreen = scr;
    scr.set(['SITE-2100 中央監控', '收容狀態：失效', '自毀程序：啟動中'], '#ff5050', '#140404');
  }

  // ---------------- 每幀更新 ----------------
  update(dt, t) {
    this.time = t;
    for (const d of this.doors) d.update(dt);
    for (const f of this.animated) f(t);
    for (const lamp of this.lamps) {
      if (lamp.alarm && lamp.on) {
        const k = 0.55 + 0.45 * Math.sin(t * 4 + lamp.cx);
        lamp.mat.color.copy(lamp.color).multiplyScalar(k);
      } else if (lamp.on && (lamp.drain > 0 || (lamp.dimT || 0) > t)) {
        const on = Math.random() > (lamp.drain > 0 ? 0.35 + lamp.drain * 0.5 : 0.25);
        lamp.mat.color.copy(lamp.color).multiplyScalar(on ? 1 : 0.1);
        lamp.flick = on ? 1 : 0.1;
      } else if (lamp.on) { lamp.flick = 1; }
    }
  }

  dispose() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); }
      }
    });
  }
}
