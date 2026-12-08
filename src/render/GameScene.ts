import Phaser from 'phaser';
import { app } from '../app';
import { cornerMask } from '../sim/map';
import type { Npc, Effect } from '../sim/types';
import type { World } from '../sim/world';

const T = 16; // 每格像素
const LAYERS = ['body', 'eyes', 'outfit', 'hair', 'acc'] as const;
const partKey = (file: string) => 'part:' + file;

interface NpcView {
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
  name: Phaser.GameObjects.Text;
  bubble: Phaser.GameObjects.Text;
  texKey: string;
  lookSig: string;
  animKey: string;
}

/** 文字用大字再縮小，放大鏡頭時才清楚 */
const TEXT_SCALE = 0.2;

export class GameScene extends Phaser.Scene {
  private views = new Map<number, NpcView>();
  private ground?: Phaser.GameObjects.Image;
  private objectSprites: Phaser.GameObjects.GameObject[] = [];
  private night!: Phaser.GameObjects.Rectangle;
  private lampGlows: Phaser.GameObjects.Image[] = [];
  private selRing!: Phaser.GameObjects.Ellipse;
  private seenFx = new WeakSet<Effect>();
  private worldRef?: World;

  // 輸入
  private down?: { id: number | null; x: number; y: number; time: number; touch: boolean; moved: boolean; pointerId: number };
  private grabbed: number | null = null;
  private trail: { x: number; y: number; t: number }[] = [];
  private pinch?: { dist: number; zoom: number };
  private zoomed = false;
  private rawUpAt = 0;

  constructor() {
    super('game');
  }

  preload() {
    const m = app.manifest;
    const base = 'assets/';
    this.load.image('tile:grass', base + m.tiles.grass);
    this.load.image('tile:dirt', base + m.tiles.dirt);
    this.load.image('tile:water', base + m.tiles.water);
    for (const [key, o] of Object.entries(m.objects)) {
      if (o.frames) this.load.spritesheet('obj:' + key, base + o.file, { frameWidth: o.w, frameHeight: o.h });
      else this.load.image('obj:' + key, base + o.file);
    }
  }

  create() {
    if (!this.textures.exists('glow')) {
      const g = this.textures.createCanvas('glow', 96, 96)!;
      const c = g.getContext();
      const grad = c.createRadialGradient(48, 48, 0, 48, 48, 48);
      grad.addColorStop(0, 'rgba(255,214,130,0.55)');
      grad.addColorStop(0.4, 'rgba(255,190,100,0.22)');
      grad.addColorStop(1, 'rgba(255,170,80,0)');
      c.fillStyle = grad;
      c.fillRect(0, 0, 96, 96);
      g.refresh();
      g.setFilter(Phaser.Textures.FilterMode.LINEAR);
    }
    this.cameras.main.setBackgroundColor('#2d6e45');
    this.selRing = this.add.ellipse(0, 0, 14, 6).setStrokeStyle(1, 0xffe14d).setFillStyle(0xffe14d, 0.25).setVisible(false);
    this.night = this.add.rectangle(0, 0, 10, 10, 0x0b1030, 0).setOrigin(0).setScrollFactor(0).setDepth(1e6);
    this.scale.on('resize', () => this.layoutNight());
    this.layoutNight();
    this.setupInput();
    app.on('world', () => this.buildWorld());
    this.buildWorld();
  }

  private layoutNight() {
    this.night.setSize(this.scale.width, this.scale.height);
    const cam = this.cameras.main;
    if (this.zoomed && cam.zoom < this.minZoom()) cam.setZoom(this.minZoom());
  }

  /** 地圖至少要蓋滿畫面 */
  private minZoom() {
    const w = app.world.map;
    return Math.max(1, Math.ceil(Math.max(this.scale.width / (w.w * T), this.scale.height / (w.h * T))));
  }

  // ---------- 建立地圖 ----------
  private buildWorld() {
    const w = app.world;
    this.worldRef = w;
    this.views.forEach((v) => { v.sprite.destroy(); v.shadow.destroy(); v.name.destroy(); v.bubble.destroy(); });
    this.views.clear();
    this.objectSprites.forEach((o) => o.destroy());
    this.objectSprites = [];
    this.lampGlows.forEach((l) => l.destroy());
    this.lampGlows = [];
    this.drawGround(w);

    for (const o of w.map.objects) {
      const def = o.def;
      const key = 'obj:' + def.sprite;
      const img = def.frames ? this.add.sprite(0, 0, key, 0) : this.add.image(0, 0, key);
      // 圖片左下角對齊物件範圍的左下角
      img.setOrigin(0, 1).setPosition(o.x * T, (o.y + def.h) * T);
      const flat = def.kind === 'bench' || def.kind === 'picnic' || def.kind === 'flat' || def.kind === 'seat';
      const bottom = def.block ? def.block[1] + def.block[3] : def.h;
      img.setDepth(flat ? (o.y + 0.3) * T - 20 : (o.y + bottom) * T - 0.5);
      if (def.frames && img instanceof Phaser.GameObjects.Sprite) {
        const ak = 'anim:' + def.sprite;
        if (!this.anims.exists(ak)) this.anims.create({ key: ak, frames: this.anims.generateFrameNumbers(key, { start: 0, end: def.frames - 1 }), frameRate: def.kind === 'campfire' ? 10 : 6, repeat: -1 });
        img.play(ak);
      }
      this.objectSprites.push(img);
      if (def.glow) {
        const l = this.add.image((o.x + def.glow[0]) * T, (o.y + def.glow[1]) * T, 'glow').setBlendMode(Phaser.BlendModes.ADD).setDepth(1e6 + 1).setAlpha(0);
        if (def.kind === 'campfire') l.setScale(1.6);
        if (def.kind === 'altar') l.setTint(0xff6060);
        this.lampGlows.push(l);
      }
    }

    const b = { w: w.map.w * T, h: w.map.h * T };
    const cam = this.cameras.main;
    cam.setBounds(0, 0, b.w, b.h);
    if (!this.zoomed) {
      this.zoomed = true;
      cam.setZoom(Math.max(this.minZoom(), this.scale.width < 700 ? 2 : 3));
    }
    cam.centerOn(26 * T, 17 * T);
    cam.roundPixels = true;
  }

  private drawGround(w: World) {
    const key = 'ground';
    if (this.textures.exists(key)) this.textures.remove(key);
    this.ground?.destroy();
    const { map } = w;
    const tex = this.textures.createCanvas(key, map.w * T, map.h * T)!;
    const ctx = tex.getContext();
    ctx.imageSmoothingEnabled = false;
    const grass = this.textures.get('tile:grass').getSourceImage() as HTMLImageElement;
    const dirt = this.textures.get('tile:dirt').getSourceImage() as HTMLImageElement;
    const water = this.textures.get('tile:water').getSourceImage() as HTMLImageElement;
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        const dm = cornerMask(map.dirt, map.w, x, y);
        if (dm) ctx.drawImage(dirt, dm * T, 0, T, T, x * T, y * T, T, T);
        else ctx.drawImage(grass, map.grassVar[y * map.w + x] * T, 0, T, T, x * T, y * T, T, T);
        const wm = cornerMask(map.water, map.w, x, y);
        if (wm) ctx.drawImage(water, wm * T, 0, T, T, x * T, y * T, T, T);
      }
    tex.refresh();
    this.ground = this.add.image(0, 0, key).setOrigin(0).setDepth(-10);
  }

  // ---------- 角色貼圖 ----------
  private ensureNpcTexture(n: Npc, done: (key: string) => void) {
    const files = LAYERS.map((l) => n.look[l]).filter((f): f is string => !!f);
    const sig = files.join('|');
    const key = 'npc:' + n.id + ':' + hash(sig);
    if (this.textures.exists(key)) { done(key); return; }
    const missing = files.filter((f) => !this.textures.exists(partKey(f)));
    const build = () => {
      if (this.textures.exists(key)) { done(key); return; }
      const tex = this.textures.createCanvas(key, 896, 320)!;
      const ctx = tex.getContext();
      ctx.imageSmoothingEnabled = false;
      for (const f of files) {
        const src = this.textures.get(partKey(f)).getSourceImage() as HTMLImageElement;
        ctx.drawImage(src, 0, 0);
      }
      tex.refresh();
      for (let r = 0; r < 10; r++) for (let c = 0; c < 56; c++) tex.add(`${r}_${c}`, 0, c * 16, r * 32, 16, 32);
      done(key);
    };
    if (!missing.length) { build(); return; }
    for (const f of missing) this.load.image(partKey(f), 'assets/' + f);
    this.load.once(Phaser.Loader.Events.COMPLETE, build);
    this.load.start();
  }

  private anim(texKey: string, name: string, row: number, start: number, count: number, fps: number, repeat = -1): string {
    const key = texKey + '#' + name;
    if (!this.anims.exists(key))
      this.anims.create({ key, frames: Array.from({ length: count }, (_, i) => ({ key: texKey, frame: `${row}_${start + i}` })), frameRate: fps, repeat });
    return key;
  }

  private animFor(v: NpcView, n: Npc): string {
    const k = v.texKey;
    const d = n.dir;
    switch (n.anim) {
      case 'walk': return this.anim(k, 'walk' + d, 2, d * 6, 6, 10);
      case 'sleep': return this.anim(k, 'sleep', 3, 0, 6, 4);
      case 'sit': return d === 2 ? this.anim(k, 'sit2', 4, 6, 6, 5) : this.anim(k, 'sit0', 4, 0, 6, 5);
      case 'phone': return this.anim(k, 'phone', 6, 3, 6, 6);
      case 'pickup': return this.anim(k, 'pickup' + d, 9, d * 12, 12, 10);
      case 'held': return this.anim(k, 'held', 2, 18, 6, 18);
      case 'fly': return this.anim(k, 'fly' + d, 0, d, 1, 1);
      case 'down': return this.anim(k, 'down', 0, 3, 1, 1);
      default: return this.anim(k, 'idle' + d, 1, d * 6, 6, 7);
    }
  }

  private viewFor(n: Npc): NpcView | undefined {
    const sig = LAYERS.map((l) => n.look[l] ?? '').join('|');
    let v = this.views.get(n.id);
    if (v && v.lookSig === sig) return v.texKey ? v : undefined;
    if (!v) {
      const textStyle = { fontFamily: '"Noto Sans TC", "Microsoft JhengHei", sans-serif', fontSize: '32px', color: '#ffffff', stroke: '#1b1b2a', strokeThickness: 6 };
      v = {
        sprite: this.add.sprite(0, 0, '__DEFAULT').setOrigin(0.5, 0.97).setVisible(false),
        shadow: this.add.ellipse(0, 0, 10, 4, 0x000000, 0.25),
        name: this.add.text(0, 0, '', textStyle).setOrigin(0.5, 1).setScale(TEXT_SCALE),
        bubble: this.add.text(0, 0, '', { ...textStyle, color: '#222', backgroundColor: '#fffbea', stroke: '#fffbea', strokeThickness: 0, padding: { x: 10, y: 6 }, wordWrap: { width: 520, useAdvancedWrap: true } })
          .setOrigin(0.5, 1).setScale(TEXT_SCALE),
        texKey: '',
        lookSig: sig,
        animKey: '',
      };
      v.name.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
      v.bubble.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
      this.views.set(n.id, v);
    }
    v.lookSig = sig;
    const view = v;
    this.ensureNpcTexture(n, (key) => { view.texKey = key; view.animKey = ''; view.sprite.setVisible(true); });
    return undefined;
  }

  // ---------- 每幀更新 ----------
  update(_time: number, deltaMs: number) {
    const w = app.world;
    if (w !== this.worldRef) return;
    if (!app.paused) w.advance(Math.min(deltaMs, 100) / 1000 * app.speed);

    // 被抓著的小人跟著指標
    if (this.grabbed !== null) {
      const p = this.input.activePointer;
      const wp = this.cameras.main.getWorldPoint(p.x, p.y);
      w.moveHeld(this.grabbed, wp.x / T, wp.y / T + 1.1);
    }

    for (const n of w.npcs) this.drawNpc(n);
    this.drawEffects(w);
    this.updateNight(w);

    const sel = app.selected !== null ? w.npc(app.selected) : undefined;
    if (sel && !sel.indoors) {
      this.selRing.setVisible(true).setPosition(sel.x * T, sel.y * T).setDepth(sel.y * T - 1);
      if (app.follow) {
        const cam = this.cameras.main;
        const panel = document.getElementById('panel');
        const sheet = panel && !panel.hidden && this.scale.width < 700 ? panel.offsetHeight : 0;
        const ty = sel.y * T - 8 + sheet / 2 / cam.zoom;
        cam.centerOn(cam.midPoint.x + (sel.x * T - cam.midPoint.x) * 0.15, cam.midPoint.y + (ty - cam.midPoint.y) * 0.15);
      }
    } else this.selRing.setVisible(false);
  }

  private drawNpc(n: Npc) {
    const v = this.viewFor(n);
    if (!v) return;
    const hidden = !!n.indoors;
    v.sprite.setVisible(!hidden);
    v.shadow.setVisible(!hidden);
    v.name.setVisible(!hidden && app.showNames);
    if (hidden) { v.bubble.setVisible(false); return; }
    const z = n.state === 'held' ? 1.2 : n.flight?.z ?? 0;
    const x = n.x * T, y = n.y * T;
    const lift = z * T;
    v.sprite.setPosition(x, y - lift);
    v.sprite.setDepth(y + (n.state === 'held' || n.state === 'flying' ? 1e5 : 0));
    v.sprite.setAngle(n.state === 'down' ? 90 : 0);
    v.sprite.setTint(n.wet ? 0xb8d8ff : 0xffffff);
    v.shadow.setPosition(x, y - 1).setDepth(y - 2).setScale(Math.max(0.4, 1 - z * 0.15));
    const ak = this.animFor(v, n);
    if (ak !== v.animKey) { v.sprite.play(ak); v.animKey = ak; }
    const headY = y - lift - (n.state === 'down' ? 12 : 30);
    v.name.setText(n.name).setPosition(x, headY).setDepth(2e6 + y);
    if (n.bubble) {
      if (v.bubble.text !== n.bubble.text) v.bubble.setText(n.bubble.text);
      v.bubble.setVisible(true).setPosition(x, headY - (app.showNames ? 7 : 2)).setDepth(3e6 + y);
    } else v.bubble.setVisible(false);
  }

  private drawEffects(w: World) {
    for (const e of w.effects) {
      if (this.seenFx.has(e)) continue;
      this.seenFx.add(e);
      const x = e.x * T, y = e.y * T;
      const icon = { sparkle: '✨', heal: '💚', splash: '💦', hit: '💥', heart: '❤️', anger: '💢' }[e.type];
      const t = this.add.text(x, y, icon, { fontSize: '40px' }).setOrigin(0.5).setScale(TEXT_SCALE).setDepth(4e6);
      t.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
      this.tweens.add({ targets: t, y: y - 14, alpha: 0, duration: 1400, ease: 'Sine.easeOut', onComplete: () => t.destroy() });
      if (e.type === 'sparkle' || e.type === 'heal') {
        for (let i = 0; i < 10; i++) {
          const color = e.type === 'sparkle' ? Phaser.Display.Color.HSVToRGB(Math.random(), 0.6, 1).color : 0x7dff9b;
          const p = this.add.rectangle(x, y, 2, 2, color).setDepth(1e5 + 4);
          const ang = Math.random() * Math.PI * 2, r = 6 + Math.random() * 12;
          this.tweens.add({ targets: p, x: x + Math.cos(ang) * r, y: y + Math.sin(ang) * r - 8, alpha: 0, duration: 900 + Math.random() * 600, onComplete: () => p.destroy() });
        }
      }
    }
  }

  private updateNight(w: World) {
    const h = w.hour;
    // 18 點開始變暗，20 點最暗，5 點開始變亮，7 點全亮
    let dark = 0;
    if (h >= 18 && h < 20) dark = (h - 18) / 2;
    else if (h >= 20 || h < 5) dark = 1;
    else if (h >= 5 && h < 7) dark = 1 - (h - 5) / 2;
    this.night.setFillStyle(0x0b1030, dark * 0.55);
    const flicker = 0.9 + Math.sin(this.time.now / 130) * 0.05 + Math.sin(this.time.now / 57) * 0.05;
    for (const l of this.lampGlows) l.setAlpha(dark * 0.85 * flicker);
  }

  // ---------- 輸入 ----------
  private npcAt(px: number, py: number): number | null {
    const w = app.world;
    const wp = this.cameras.main.getWorldPoint(px, py);
    let best: Npc | null = null;
    for (const n of w.npcs) {
      if (n.indoors) continue;
      const x = n.x * T, y = n.y * T;
      if (wp.x >= x - 7 && wp.x <= x + 7 && wp.y >= y - 26 && wp.y <= y + 2) if (!best || n.y > best.y) best = n;
    }
    return best?.id ?? null;
  }

  private setupInput() {
    this.input.addPointer(1);
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const pointers = [this.input.pointer1, this.input.pointer2].filter((q) => q?.isDown);
      if (pointers.length >= 2) {
        this.down = undefined;
        this.endGrab();
        this.pinch = { dist: Phaser.Math.Distance.Between(pointers[0].x, pointers[0].y, pointers[1].x, pointers[1].y), zoom: this.cameras.main.zoom };
        return;
      }
      const touch = p.wasTouch;
      const id = p.rightButtonDown() ? null : this.npcAt(p.x, p.y);
      this.down = { id, x: p.x, y: p.y, time: performance.now(), touch, moved: false, pointerId: p.id };
      if (id !== null) app.select(id);
    });

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.pinch) {
        const ps = [this.input.pointer1, this.input.pointer2];
        if (ps[0]?.isDown && ps[1]?.isDown) {
          const d = Phaser.Math.Distance.Between(ps[0].x, ps[0].y, ps[1].x, ps[1].y);
          const z = Phaser.Math.Clamp(Math.round(this.pinch.zoom * (d / this.pinch.dist)), this.minZoom(), 6);
          if (z !== this.cameras.main.zoom) this.cameras.main.setZoom(z);
        }
        return;
      }
      if (this.grabbed !== null) return;
      const dn = this.down;
      if (!dn || !p.isDown || p.id !== dn.pointerId) return;
      const dist = Phaser.Math.Distance.Between(p.x, p.y, dn.x, dn.y);
      if (dn.id !== null && !dn.touch && dist > 5) { this.startGrab(dn.id); return; }
      if (dist > 6 || dn.moved) {
        dn.moved = true;
        app.follow = false;
        const cam = this.cameras.main;
        cam.scrollX -= (p.x - p.prevPosition.x) / cam.zoom;
        cam.scrollY -= (p.y - p.prevPosition.y) / cam.zoom;
      }
    });

    const up = (p: Phaser.Input.Pointer) => {
      if (this.pinch) { if (!this.input.pointer1.isDown && !this.input.pointer2.isDown) this.pinch = undefined; return; }
      const dn = this.down;
      this.down = undefined;
      if (this.grabbed !== null) { this.endGrab(); return; }
      if (dn && !dn.moved && dn.id === null && p.id === dn.pointerId) app.select(null);
    };
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', up);

    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      const cam = this.cameras.main;
      cam.setZoom(Phaser.Math.Clamp(cam.zoom + (dy > 0 ? -1 : 1), this.minZoom(), 6));
    });

    // 拋擲速度用原生事件記錄，時間戳比較準
    const canvas = this.game.canvas;
    const onRawMove = (e: PointerEvent) => {
      if (this.grabbed === null) return;
      const r = canvas.getBoundingClientRect();
      const sx = ((e.clientX - r.left) / r.width) * this.scale.width;
      const sy = ((e.clientY - r.top) / r.height) * this.scale.height;
      const wp = this.cameras.main.getWorldPoint(sx, sy);
      this.trail.push({ x: wp.x / T, y: wp.y / T, t: e.timeStamp });
      if (this.trail.length > 30) this.trail.shift();
    };
    const onRawUp = (e: PointerEvent) => { this.rawUpAt = e.timeStamp; };
    window.addEventListener('pointermove', onRawMove);
    window.addEventListener('pointerup', onRawUp);
    this.events.once('destroy', () => { window.removeEventListener('pointermove', onRawMove); window.removeEventListener('pointerup', onRawUp); });

    const keys = this.input.keyboard?.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT') as Record<string, Phaser.Input.Keyboard.Key> | undefined;
    this.events.on('update', (_t: number, dms: number) => {
      // 觸控長按抓人
      const dn = this.down;
      if (dn && dn.touch && dn.id !== null && !dn.moved && this.grabbed === null && performance.now() - dn.time > 300) this.startGrab(dn.id);
      if (!keys) return;
      const cam = this.cameras.main;
      const s = (dms / 1000) * 400 / cam.zoom;
      if (keys.A.isDown || keys.LEFT.isDown) { cam.scrollX -= s; app.follow = false; }
      if (keys.D.isDown || keys.RIGHT.isDown) { cam.scrollX += s; app.follow = false; }
      if (keys.W.isDown || keys.UP.isDown) { cam.scrollY -= s; app.follow = false; }
      if (keys.S.isDown || keys.DOWN.isDown) { cam.scrollY += s; app.follow = false; }
    });
  }

  private startGrab(id: number) {
    if (app.world.grab(id)) {
      this.grabbed = id;
      this.trail = [];
      app.follow = false;
      if (navigator.vibrate) navigator.vibrate(15);
    }
  }

  private endGrab() {
    if (this.grabbed === null) return;
    // 以放開的那一刻為準，只看最後 100ms 的移動
    const now = this.rawUpAt || performance.now();
    let pts = this.trail.filter((p) => now - p.t < 120 && p.t <= now + 1);
    // 移動事件比較稀疏時（舊手機），用最後兩點估計
    if (pts.length < 2 && this.trail.length >= 2 && now - this.trail[this.trail.length - 1].t < 150) pts = this.trail.slice(-2);
    let vx = 0, vy = 0;
    if (pts.length >= 2) {
      const a = pts[0], b = pts[pts.length - 1];
      const dt = Math.max(16, b.t - a.t) / 1000;
      vx = (b.x - a.x) / dt;
      vy = (b.y - a.y) / dt;
    }
    // 換算成遊戲時間：拋擲以 1 倍速的手感為準
    app.world.release(this.grabbed, vx, vy);
    this.grabbed = null;
  }
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
