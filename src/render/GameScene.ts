import Phaser from 'phaser';
import { app } from '../app';
import { Ground, cornerMask, PROPS } from '../school/map';
import type { Agent, Kid, School, Effect } from '../school/world';

const T = 16;
const LAYERS = ['body', 'eyes', 'outfit', 'hair', 'acc'] as const;
const partKey = (file: string) => 'part:' + file;
const TEXT_SCALE = 0.2;

interface View {
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
  name: Phaser.GameObjects.Text;
  bubble: Phaser.GameObjects.Text;
  zzz: Phaser.GameObjects.Text;
  texKey: string;
  lookSig: string;
  animKey: string;
}

/** 體型：身高、胖瘦對應到圖片縮放 */
function bodyScale(a: Agent): [number, number] {
  const kid = a as Kid;
  if (!kid.no) return [1, 1.05];
  const h = ({ 迷你: 0.84, 矮: 0.9, 中: 0.95, 高: 1.0 } as Record<string, number>)[kid.height] ?? 0.95;
  const w = ({ 瘦: 1, 中: 1.04, 胖: 1.12 } as Record<string, number>)[kid.build] ?? 1;
  return [h * w, h];
}

const FX_ICON: Record<string, string> = {
  tears: '💧', hammer: '🔨', elephant: '🐘', shout: '❗', laugh: '😆', music: '🎵', slime: '🟢', basketball: '🏀',
  soccer: '⚽', zzz: '💤', anger: '💢', hit: '💥', heart: '❤️',
};

export class GameScene extends Phaser.Scene {
  private views = new Map<string, View>();
  private propSprites: Phaser.GameObjects.GameObject[] = [];
  private ground?: Phaser.GameObjects.Image;
  private selRing!: Phaser.GameObjects.Ellipse;
  private seenFx = new WeakSet<Effect>();
  private worldRef?: School;
  private down?: { id: string | null; x: number; y: number; time: number; touch: boolean; moved: boolean; pointerId: number };
  private grabbed: string | null = null;
  private trail: { x: number; y: number; t: number }[] = [];
  private pinch?: { dist: number; zoom: number };
  private zoomed = false;
  private rawUpAt = 0;

  constructor() { super('game'); }

  preload() {
    const m = app.manifest;
    for (const k of ['grass', 'dirt', 'floor_wood', 'floor_corridor', 'wall']) this.load.image('tile:' + k, 'assets/' + m.tiles[k]);
    const used = new Set(Object.values(PROPS).map((p) => p.sprite));
    for (const [key, o] of Object.entries(m.objects)) if (used.has(key)) this.load.image('obj:' + key, 'assets/' + o.file);
  }

  create() {
    this.cameras.main.setBackgroundColor('#2d6e45');
    this.selRing = this.add.ellipse(0, 0, 14, 6).setStrokeStyle(1, 0xffe14d).setFillStyle(0xffe14d, 0.25).setVisible(false);
    this.scale.on('resize', () => { const cam = this.cameras.main; if (this.zoomed && cam.zoom < this.minZoom()) cam.setZoom(this.minZoom()); });
    this.setupInput();
    app.on('world', () => this.buildWorld());
    this.buildWorld();
  }

  private minZoom() {
    const m = app.world.map;
    return Math.max(1, Math.ceil(Math.max(this.scale.width / (m.w * T), this.scale.height / (m.h * T))));
  }

  private buildWorld() {
    const w = app.world;
    this.worldRef = w;
    this.views.forEach((v) => { v.sprite.destroy(); v.shadow.destroy(); v.name.destroy(); v.bubble.destroy(); v.zzz.destroy(); });
    this.views.clear();
    this.propSprites.forEach((o) => o.destroy());
    this.propSprites = [];
    this.drawGround(w);
    for (const p of w.map.props) {
      const img = this.add.image(p.x * T, (p.y + p.def.h) * T, 'obj:' + p.def.sprite).setOrigin(0, 1);
      const b = p.def.block;
      const bottom = b ? b[1] + b[3] : p.def.h;
      img.setDepth(p.def.flat ? -5 : (p.y + bottom) * T - 0.5);
      this.propSprites.push(img);
    }
    const cam = this.cameras.main;
    cam.setBounds(0, 0, w.map.w * T, w.map.h * T);
    if (!this.zoomed) { this.zoomed = true; cam.setZoom(Math.max(this.minZoom(), this.scale.width < 700 ? 2 : 3)); }
    cam.centerOn(11 * T, 9 * T);
    cam.roundPixels = true;
  }

  private drawGround(w: School) {
    if (this.textures.exists('ground')) this.textures.remove('ground');
    this.ground?.destroy();
    const m = w.map;
    const tex = this.textures.createCanvas('ground', m.w * T, m.h * T)!;
    const ctx = tex.getContext();
    ctx.imageSmoothingEnabled = false;
    const img = (k: string) => this.textures.get('tile:' + k).getSourceImage() as HTMLImageElement;
    const grass = img('grass'), dirt = img('dirt'), wood = img('floor_wood'), corr = img('floor_corridor'), wall = img('wall');
    for (let y = 0; y < m.h; y++)
      for (let x = 0; x < m.w; x++) {
        const g = m.ground[y * m.w + x] as Ground;
        const X = x * T, Y = y * T;
        switch (g) {
          case Ground.Wood: ctx.drawImage(wood, (x % 3) * T, (y % 2) * T, T, T, X, Y, T, T); break;
          case Ground.Corridor: ctx.drawImage(corr, (x % 3) * T, (y % 2) * T, T, T, X, Y, T, T); break;
          case Ground.WallFace: {
            const top = m.ground[(y - 1) * m.w + x] !== Ground.WallFace;
            ctx.drawImage(wall, 0, top ? 0 : T, T, T, X, Y, T, T);
            break;
          }
          case Ground.WallTop:
            ctx.fillStyle = '#3d3b55'; ctx.fillRect(X, Y, T, T);
            ctx.fillStyle = '#56536f'; ctx.fillRect(X, Y, T, 3);
            break;
          case Ground.Window:
            ctx.fillStyle = '#3d3b55'; ctx.fillRect(X, Y, T, T);
            ctx.fillStyle = '#a9dcf2'; ctx.fillRect(X + 3, Y + 1, T - 6, T - 2);
            ctx.fillStyle = '#e8f7ff'; ctx.fillRect(X + 4, Y + 2, 2, T - 6);
            break;
          default: {
            const dm = cornerMask(m.dirt, m.w, x, y);
            if (dm) ctx.drawImage(dirt, dm * T, 0, T, T, X, Y, T, T);
            else ctx.drawImage(grass, m.grassVar[y * m.w + x] * T, 0, T, T, X, Y, T, T);
          }
        }
      }
    tex.refresh();
    this.ground = this.add.image(0, 0, 'ground').setOrigin(0).setDepth(-10);
  }

  // ---------- 角色 ----------
  private ensureTexture(a: Agent, done: (key: string) => void) {
    const files = LAYERS.map((l) => a.look[l]).filter((f): f is string => !!f);
    const key = 'agent:' + a.id + ':' + hash(files.join('|'));
    if (this.textures.exists(key)) { done(key); return; }
    const missing = files.filter((f) => !this.textures.exists(partKey(f)));
    const build = () => {
      if (this.textures.exists(key)) { done(key); return; }
      const tex = this.textures.createCanvas(key, 896, 320)!;
      const ctx = tex.getContext();
      ctx.imageSmoothingEnabled = false;
      for (const f of files) ctx.drawImage(this.textures.get(partKey(f)).getSourceImage() as HTMLImageElement, 0, 0);
      tex.refresh();
      for (let r = 0; r < 10; r++) for (let c = 0; c < 56; c++) tex.add(`${r}_${c}`, 0, c * 16, r * 32, 16, 32);
      done(key);
    };
    if (!missing.length) { build(); return; }
    for (const f of missing) this.load.image(partKey(f), 'assets/' + f);
    this.load.once(Phaser.Loader.Events.COMPLETE, build);
    this.load.start();
  }

  private anim(tk: string, name: string, row: number, start: number, count: number, fps: number): string {
    const key = tk + '#' + name;
    if (!this.anims.exists(key)) this.anims.create({ key, frames: Array.from({ length: count }, (_, i) => ({ key: tk, frame: `${row}_${start + i}` })), frameRate: fps, repeat: -1 });
    return key;
  }

  private animFor(v: View, a: Agent): string {
    const k = v.texKey, d = a.dir;
    switch (a.anim) {
      case 'walk': return this.anim(k, 'walk' + d, 2, d * 6, 6, 10);
      case 'sit': return d === 2 ? this.anim(k, 'sit2', 4, 6, 6, 5) : this.anim(k, 'sit0', 4, 0, 6, 5);
      case 'sleep': return this.anim(k, 'sleep', 3, 0, 6, 4);
      case 'phone': return this.anim(k, 'phone', 6, 3, 6, 6);
      case 'pickup': return this.anim(k, 'pickup' + d, 9, d * 12, 12, 10);
      case 'held': return this.anim(k, 'held', 2, 18, 6, 18);
      case 'fly': return this.anim(k, 'fly' + d, 0, d, 1, 1);
      case 'down': return this.anim(k, 'down', 0, 3, 1, 1);
      case 'desk': return this.anim(k, 'desk', 1, 6, 6, 4);
      case 'deskSleep': return this.anim(k, 'deskSleep', 0, 1, 1, 1);
      default: return this.anim(k, 'idle' + d, 1, d * 6, 6, 7);
    }
  }

  private viewFor(a: Agent): View | undefined {
    const sig = LAYERS.map((l) => a.look[l] ?? '').join('|');
    let v = this.views.get(a.id);
    if (v && v.lookSig === sig) return v.texKey ? v : undefined;
    if (!v) {
      const style = { fontFamily: '"Noto Sans TC", "Microsoft JhengHei", sans-serif', fontSize: '32px', color: '#ffffff', stroke: '#1b1b2a', strokeThickness: 6 };
      v = {
        sprite: this.add.sprite(0, 0, '__DEFAULT').setOrigin(0.5, 0.97).setVisible(false),
        shadow: this.add.ellipse(0, 0, 10, 4, 0x000000, 0.25),
        name: this.add.text(0, 0, '', style).setOrigin(0.5, 1).setScale(TEXT_SCALE),
        bubble: this.add.text(0, 0, '', { ...style, color: '#222', backgroundColor: '#fffbea', strokeThickness: 0, padding: { x: 10, y: 6 }, wordWrap: { width: 560, useAdvancedWrap: true } }).setOrigin(0.5, 1).setScale(TEXT_SCALE),
        zzz: this.add.text(0, 0, 'z z', { ...style, fontSize: '28px', color: '#cfe3ff' }).setOrigin(0, 1).setScale(TEXT_SCALE),
        texKey: '', lookSig: sig, animKey: '',
      };
      for (const t of [v.name, v.bubble, v.zzz]) t.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
      this.views.set(a.id, v);
    }
    v.lookSig = sig;
    const view = v;
    this.ensureTexture(a, (key) => { view.texKey = key; view.animKey = ''; view.sprite.setVisible(true); });
    return undefined;
  }

  update(_time: number, deltaMs: number) {
    const w = app.world;
    if (w !== this.worldRef) return;
    const raw = Math.min(deltaMs, 100) / 1000;
    if (!app.paused) w.advance(raw * app.speed, raw);
    if (this.grabbed !== null) {
      const p = this.input.activePointer;
      const wp = this.cameras.main.getWorldPoint(p.x, p.y);
      w.moveHeld(this.grabbed, wp.x / T, wp.y / T + 1.1);
    }
    for (const k of w.kids) this.drawAgent(k, k.name ?? k.no + '號');
    this.drawAgent(w.teacher, '導師');
    this.drawEffects(w);
    const sel = app.selected ? w.kid(app.selected) : undefined;
    if (sel && sel.present) {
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

  private drawAgent(a: Agent, label: string) {
    const v = this.viewFor(a);
    if (!v) return;
    const show = a.present;
    v.sprite.setVisible(show); v.shadow.setVisible(show); v.name.setVisible(show && app.showNames);
    if (!show) { v.bubble.setVisible(false); v.zzz.setVisible(false); return; }
    const z = a.state === 'held' ? 1.2 : a.flight?.z ?? 0;
    const x = a.x * T, y = a.y * T, lift = z * T;
    const [sx, sy] = bodyScale(a);
    v.sprite.setPosition(x, y - lift).setScale(sx, sy);
    v.sprite.setDepth(y + (a.state === 'held' || a.state === 'flying' ? 1e5 : 0));
    v.sprite.setAngle(a.state === 'down' ? 90 : 0);
    v.sprite.setTint((a as Kid).cryUntil ? 0xd8e4ff : 0xffffff);
    v.shadow.setPosition(x, y - 1).setDepth(y - 2).setScale(Math.max(0.4, 1 - z * 0.15) * sx, 1);
    const ak = this.animFor(v, a);
    if (ak !== v.animKey) { v.sprite.play(ak); v.animKey = ak; }
    const headY = y - lift - (a.state === 'down' ? 12 : 30 * sy);
    v.name.setText(label).setPosition(x, headY).setDepth(2e6 + y);
    if (a.bubble) {
      if (v.bubble.text !== a.bubble.text) v.bubble.setText(a.bubble.text);
      v.bubble.setVisible(true).setPosition(x, headY - (app.showNames ? 7 : 2)).setDepth(3e6 + y);
    } else v.bubble.setVisible(false);
    const sleeping = a.anim === 'deskSleep';
    v.zzz.setVisible(sleeping && !a.bubble);
    if (sleeping) v.zzz.setPosition(x + 3, headY + 3 + Math.sin(this.time.now / 400) * 1.5).setDepth(2e6 + y + 1);
  }

  private drawEffects(w: School) {
    for (const e of w.effects) {
      if (this.seenFx.has(e)) continue;
      this.seenFx.add(e);
      const icon = FX_ICON[e.type];
      if (!icon) continue;
      const x = e.x * T, y = e.y * T;
      const t = this.add.text(x, y, icon, { fontSize: e.big ? '96px' : '40px' }).setOrigin(0.5).setScale(TEXT_SCALE).setDepth(4e6);
      t.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
      if (e.big) {
        t.setY(y - 30);
        this.tweens.add({ targets: t, y: y - 4, duration: 260, ease: 'Bounce.easeOut', onComplete: () => this.tweens.add({ targets: t, alpha: 0, delay: 900, duration: 500, onComplete: () => t.destroy() }) });
        this.cameras.main.shake(180, 0.004);
      } else this.tweens.add({ targets: t, y: y - 12, alpha: 0, duration: 1400, ease: 'Sine.easeOut', onComplete: () => t.destroy() });
    }
  }

  // ---------- 輸入 ----------
  private kidAt(px: number, py: number): string | null {
    const wp = this.cameras.main.getWorldPoint(px, py);
    let best: Kid | null = null;
    for (const k of app.world.kids) {
      if (!k.present) continue;
      const x = k.x * T, y = k.y * T;
      if (wp.x >= x - 7 && wp.x <= x + 7 && wp.y >= y - 26 && wp.y <= y + 2) if (!best || k.y > best.y) best = k;
    }
    return best?.no ?? null;
  }

  private setupInput() {
    this.input.addPointer(1);
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const ps = [this.input.pointer1, this.input.pointer2].filter((q) => q?.isDown);
      if (ps.length >= 2) {
        this.down = undefined;
        this.endGrab();
        this.pinch = { dist: Phaser.Math.Distance.Between(ps[0].x, ps[0].y, ps[1].x, ps[1].y), zoom: this.cameras.main.zoom };
        return;
      }
      const id = p.rightButtonDown() ? null : this.kidAt(p.x, p.y);
      this.down = { id, x: p.x, y: p.y, time: performance.now(), touch: p.wasTouch, moved: false, pointerId: p.id };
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
    const canvas = this.game.canvas;
    const onRawMove = (e: PointerEvent) => {
      if (this.grabbed === null) return;
      const r = canvas.getBoundingClientRect();
      const wp = this.cameras.main.getWorldPoint(((e.clientX - r.left) / r.width) * this.scale.width, ((e.clientY - r.top) / r.height) * this.scale.height);
      this.trail.push({ x: wp.x / T, y: wp.y / T, t: e.timeStamp });
      if (this.trail.length > 30) this.trail.shift();
    };
    const onRawUp = (e: PointerEvent) => { this.rawUpAt = e.timeStamp; };
    window.addEventListener('pointermove', onRawMove);
    window.addEventListener('pointerup', onRawUp);
    this.events.once('destroy', () => { window.removeEventListener('pointermove', onRawMove); window.removeEventListener('pointerup', onRawUp); });

    const keys = this.input.keyboard?.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT') as Record<string, Phaser.Input.Keyboard.Key> | undefined;
    this.events.on('update', (_t: number, dms: number) => {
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

  private startGrab(id: string) {
    if (app.world.grab(id)) {
      this.grabbed = id;
      this.trail = [];
      app.follow = false;
      if (navigator.vibrate) navigator.vibrate(15);
    }
  }

  private endGrab() {
    if (this.grabbed === null) return;
    const now = this.rawUpAt || performance.now();
    let pts = this.trail.filter((p) => now - p.t < 120 && p.t <= now + 1);
    if (pts.length < 2 && this.trail.length >= 2 && now - this.trail[this.trail.length - 1].t < 150) pts = this.trail.slice(-2);
    let vx = 0, vy = 0;
    if (pts.length >= 2) {
      const a = pts[0], b = pts[pts.length - 1];
      const dt = Math.max(16, b.t - a.t) / 1000;
      vx = (b.x - a.x) / dt; vy = (b.y - a.y) / dt;
    }
    app.world.release(this.grabbed, vx, vy);
    this.grabbed = null;
  }
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
