import Phaser from 'phaser';
import { app } from '../app';
import { Ground, cornerMask, PROPS } from '../school/map';
import type { Agent, Kid, School, Effect } from '../school/world';
import { teacherById } from '../school/teachers';
import { ITEM_INFO, placeItem } from '../school/items';
import { initAudio, playSound, setCrowd } from './audio';

const T = 16;
const LAYERS = ['body', 'eyes', 'outfit', 'hair', 'acc'] as const;
const partKey = (file: string) => 'part:' + file;
const TEXT_SCALE = 0.2;
const BUBBLE_SCALE = 0.17;
/** 坐下時人物往下移、椅背擋住下半身 */
const SIT_DY = 6;
const CHAIR_DY = 6;

interface Bubble {
  box: Phaser.GameObjects.Container;
  g: Phaser.GameObjects.Graphics;
  who: Phaser.GameObjects.Text;
  body: Phaser.GameObjects.Text;
  text: string;
  w: number;
  h: number;
}

interface View {
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
  name: Phaser.GameObjects.Text;
  bubble: Bubble;
  zzz: Phaser.GameObjects.Image;
  texKey: string;
  lookSig: string;
  animKey: string;
  side?: 'sit' | 'sleep' | 'down';
  blanket?: Phaser.GameObjects.Image;
  sideDir?: number;
  hat?: Phaser.GameObjects.Text;
}

/** 體型：身高、胖瘦對應到圖片縮放 */
function bodyScale(a: Agent): [number, number] {
  const kid = a as Kid;
  if (!kid.no) {
    const tp = teacherById(a.id);
    if (!tp) return [1, 1.05];
    const h = { 矮: 0.97, 中: 1.03, 高: 1.09 }[tp.height];
    const w = { 瘦: 1, 中: 1.05, 胖: 1.14, 壯: 1.14 }[tp.build];
    return [h * w, h];
  }
  const h = ({ 迷你: 0.84, 矮: 0.9, 中: 0.95, 高: 1.0 } as Record<string, number>)[kid.height] ?? 0.95;
  const w = ({ 瘦: 1, 中: 1.04, 胖: 1.12 } as Record<string, number>)[kid.build] ?? 1;
  return [h * w, h];
}

/** 特效用的像素圖示（素材的表情泡泡、球、禮物） */
const FX_ICON: Record<string, string> = {
  tears: 'drop', hammer: 'hammer', elephant: 'hit', shout: 'shout', laugh: 'blush', music: 'music', slime: 'sparkle', basketball: 'ball_basket',
  soccer: 'ball_soccer', handball: 'ball_hand', zzz: 'zzz', anger: 'anger', hit: 'hit', heart: 'heart', gift: 'gift', cheer: 'sparkle', bang: 'excl', alarm: 'shout',
};
/** 萬聖節變裝、聖誕帽：用角色產生器的配件 */
const HALLOWEEN_ACC = ['Accessory_09_Zombie_Brain_01', 'Accessory_05_Dino_Snapback_01', 'Accessory_07_Bataclava_01', 'Accessory_10_Bolt_01', 'Accessory_02_Bee_01', 'Accessory_01_Ladybug_01', 'Accessory_19_Party_Cone_02', 'Accessory_08_Detective_Hat_01'];
const XMAS_ACC = ['Accessory_11_Beanie_05', 'Accessory_19_Party_Cone_01'];
const SOUND_FX = new Set(['bell', 'scream', 'recorder', 'alarm', 'cheer', 'bang', 'gift']);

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
    const used = new Set([...Object.values(PROPS).map((p) => p.sprite), 'c_chair', 'c_stool', 'i_ball', 'i_snack', 'i_note', 'i_toy', 'blanket_b', 'blanket_p']);
    for (const [key, o] of Object.entries(m.objects)) if (used.has(key)) this.load.image('obj:' + key, 'assets/' + o.file);
    for (const [key, f] of Object.entries((m as { fx?: Record<string, string> }).fx ?? {})) {
      if (key === 'pigeon') this.load.spritesheet('fx:pigeon', 'assets/' + f, { frameWidth: 16, frameHeight: 16 });
      else this.load.image('fx:' + key, 'assets/' + f);
    }
  }

  private things = new Map<string, Phaser.GameObjects.Text | Phaser.GameObjects.Image | Phaser.GameObjects.Sprite>();
  private rain?: Phaser.GameObjects.TileSprite;
  private dark?: Phaser.GameObjects.Rectangle;

  create() {
    this.cameras.main.setBackgroundColor('#2d6e45');
    initAudio();
    // 雨：畫一張斜線的貼圖，鋪滿畫面往下捲
    if (!this.textures.exists('rain')) {
      const tex = this.textures.createCanvas('rain', 128, 128)!;
      const c = tex.getContext();
      c.strokeStyle = 'rgba(200,220,255,0.55)'; c.lineWidth = 1;
      for (let i = 0; i < 40; i++) { const x = Math.random() * 128, y = Math.random() * 128; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 3, y + 10); c.stroke(); }
      tex.refresh();
    }
    this.rain = this.add.tileSprite(0, 0, this.scale.width, this.scale.height, 'rain').setOrigin(0).setScrollFactor(0).setDepth(5e6).setVisible(false);
    this.dark = this.add.rectangle(0, 0, this.scale.width, this.scale.height, 0x0b0c22, 0.5).setOrigin(0).setScrollFactor(0).setDepth(4.9e6).setVisible(false);
    this.scale.on('resize', () => { this.rain?.setSize(this.scale.width, this.scale.height); this.dark?.setSize(this.scale.width, this.scale.height); });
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
    this.views.forEach((v) => { v.sprite.destroy(); v.shadow.destroy(); v.name.destroy(); v.bubble.box.destroy(); v.zzz.destroy(); v.blanket?.destroy(); v.hat?.destroy(); });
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
    // 每個座位擺一張椅子（椅背朝鏡頭），畫在學生前面
    const allSeats = [...Object.values(w.map.seats)];
    for (const r of Object.values(w.map.rooms)) allSeats.push(...Object.values(r.seats ?? {}), ...(r.free ?? []));
    for (const seat of allSeats) {
      if (seat.bare) continue;
      if (seat.stool) {
        // 圓凳畫在學生後面
        const st = this.add.image(seat.x * T, seat.y * T + 2, 'obj:c_stool').setOrigin(0.5, 1).setDepth(seat.y * T - 3);
        this.propSprites.push(st);
      } else {
        const chair = this.add.image(seat.x * T, seat.y * T + CHAIR_DY, 'obj:c_chair').setOrigin(0.5, 1).setDepth(seat.y * T + 3);
        this.propSprites.push(chair);
      }
    }
    const cam = this.cameras.main;
    cam.setBounds(0, 0, w.map.w * T, w.map.h * T);
    if (!this.zoomed) { this.zoomed = true; cam.setZoom(Math.max(this.minZoom(), this.scale.width < 700 ? 2 : 3)); }
    cam.centerOn(11 * T, (w.map.teacherFront.y + 5.4) * T);
    cam.roundPixels = true;
    if (!this.hooked) {
      this.hooked = true;
      app.on('goto', (p) => { const { x, y } = p as { x: number; y: number }; app.follow = false; this.cameras.main.centerOn(x * T, y * T); });
      app.on('photo', () => this.game.renderer.snapshot((img) => {
        const a = document.createElement('a');
        a.href = (img as HTMLImageElement).src;
        a.download = `class6c-photo-${Date.now()}.png`;
        a.click();
      }));
    }
  }
  private hooked = false;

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
  /** 特別的日子換上變裝配件 */
  private lookOf(a: Agent) {
    const kid = a as Kid;
    const sp = app.world.special;
    if (!kid.no || (sp !== 'halloween' && sp !== 'xmas')) return a.look;
    const list = sp === 'xmas' ? XMAS_ACC : HALLOWEEN_ACC;
    const name = list[Number(kid.no) % list.length];
    const file = app.manifest.char.acc.find((f) => f.includes(name + '.png') || f.endsWith(name + '.png'));
    return file ? { ...a.look, acc: file } : a.look;
  }

  private ensureTexture(a: Agent, done: (key: string) => void) {
    const look = this.lookOf(a);
    const files = LAYERS.map((l) => look[l]).filter((f): f is string => !!f);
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
    if (v.side === 'down') return this.anim(k, 'idle3', 1, 18, 6, 7);
    if (v.side === 'sit') return v.sideDir === 2 ? this.anim(k, 'sit2', 4, 6, 6, 5) : this.anim(k, 'sit0', 4, 0, 6, 5);
    if (v.side === 'sleep') return v.sideDir === 2 ? this.anim(k, 'sitz2', 4, 6, 1, 1) : this.anim(k, 'sitz0', 4, 0, 1, 1);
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
    const look = this.lookOf(a);
    const sig = LAYERS.map((l) => look[l] ?? '').join('|');
    let v = this.views.get(a.id);
    if (v && v.lookSig === sig) return v.texKey ? v : undefined;
    if (!v) {
      const style = { fontFamily: '"Noto Sans TC", "Microsoft JhengHei", sans-serif', fontSize: '32px', color: '#ffffff', stroke: '#1b1b2a', strokeThickness: 6 };
      v = {
        sprite: this.add.sprite(0, 0, '__DEFAULT').setOrigin(0.5, 0.97).setVisible(false),
        shadow: this.add.ellipse(0, 0, 10, 4, 0x000000, 0.25),
        name: this.add.text(0, 0, '', style).setOrigin(0.5, 1).setScale(TEXT_SCALE),
        bubble: this.makeBubble(),
        zzz: this.add.image(0, 0, 'fx:zzz').setOrigin(0, 1).setScale(0.6),
        texKey: '', lookSig: sig, animKey: '',
      };
      v.name.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
      this.views.set(a.id, v);
    }
    v.lookSig = sig;
    const view = v;
    this.ensureTexture(a, (key) => { view.texKey = key; view.animKey = ''; view.sprite.setVisible(true); });
    return undefined;
  }

  private makeBubble(): Bubble {
    const font = '"Noto Sans TC", "Microsoft JhengHei", sans-serif';
    const g = this.add.graphics();
    const who = this.add.text(0, 0, '', { fontFamily: font, fontSize: '26px', fontStyle: 'bold', color: '#c2410c' }).setScale(BUBBLE_SCALE);
    const body = this.add.text(0, 0, '', { fontFamily: font, fontSize: '32px', color: '#2a2433', wordWrap: { width: 520, useAdvancedWrap: true }, lineSpacing: 4 }).setScale(BUBBLE_SCALE);
    for (const t of [who, body]) t.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
    const box = this.add.container(0, 0, [g, who, body]).setVisible(false);
    return { box, g, who, body, text: '', w: 0, h: 0 };
  }

  private setBubble(b: Bubble, who: string, text: string, teacher: boolean) {
    const key = who + '|' + text;
    if (b.text === key) return;
    b.text = key;
    const pad = 3;
    b.who.setText(who).setColor(teacher ? '#b91c1c' : '#c2410c').setPosition(pad, pad - 0.5);
    b.body.setText(text).setPosition(pad, pad + b.who.displayHeight - 0.5);
    b.w = Math.max(b.who.displayWidth, b.body.displayWidth) + pad * 2;
    b.h = b.who.displayHeight + b.body.displayHeight + pad * 2 - 1;
  }

  /** 把對話框畫在 (x, y) 左上角，尾巴指向 (ax, ay) */
  private drawBubble(b: Bubble, x: number, y: number, ax: number, ay: number) {
    const g = b.g;
    g.clear();
    const lx = ax - x, ly = ay - y;
    const tx = Phaser.Math.Clamp(lx, 4, b.w - 4);
    // 陰影
    g.fillStyle(0x000000, 0.18);
    g.fillRoundedRect(0.8, 1.2, b.w, b.h, 3);
    // 尾巴
    g.fillStyle(0xfffdf5, 1);
    g.lineStyle(0.7, 0x3b3550, 1);
    g.beginPath();
    g.moveTo(tx - 2.2, b.h - 0.5);
    g.lineTo(lx, ly);
    g.lineTo(tx + 2.2, b.h - 0.5);
    g.closePath();
    g.fillPath();
    g.strokePath();
    // 本體
    g.fillRoundedRect(0, 0, b.w, b.h, 3);
    g.strokeRoundedRect(0, 0, b.w, b.h, 3);
    // 蓋掉尾巴和框的接縫
    g.fillStyle(0xfffdf5, 1);
    g.fillRect(tx - 1.6, b.h - 1.2, 3.2, 1.5);
    b.box.setPosition(x, y);
  }

  /** 對話框避免重疊：由下往上排，撞到就往上推 */
  private layoutBubbles(items: { b: Bubble; ax: number; ay: number; depth: number }[]) {
    items.sort((p, q) => q.ay - p.ay);
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    for (const it of items) {
      let x = it.ax - it.b.w / 2;
      let y = it.ay - it.b.h - 4;
      for (let guard = 0; guard < 12; guard++) {
        const hit = placed.find((r) => x < r.x + r.w + 1 && x + it.b.w + 1 > r.x && y < r.y + r.h + 1 && y + it.b.h + 1 > r.y);
        if (!hit) break;
        y = hit.y - it.b.h - 1.5;
      }
      placed.push({ x, y, w: it.b.w, h: it.b.h });
      this.drawBubble(it.b, x, y, it.ax, it.ay);
      it.b.box.setVisible(true).setDepth(3e6 + it.depth);
    }
  }

  update(_time: number, deltaMs: number) {
    const w = app.world;
    if (w !== this.worldRef) return;
    const raw = Math.min(deltaMs, 100) / 1000;
    // 每日小考驗還沒作答時，夜晚先停住
    const hold = !!w.night && !!w.quiz && w.quiz.picked === undefined;
    if (!app.paused && !hold) w.advance(raw * app.speed, raw);
    { const c = this.cameras.main; const v = c.worldView; app.view = { x0: v.x / T, y0: v.y / T, x1: v.right / T, y1: v.bottom / T }; }
    if (this.grabbed !== null) {
      const p = this.input.activePointer;
      const wp = this.cameras.main.getWorldPoint(p.x, p.y);
      w.moveHeld(this.grabbed, wp.x / T, wp.y / T + 1.1);
    }
    const bubbles: { b: Bubble; ax: number; ay: number; depth: number }[] = [];
    for (const k of w.kids) this.drawAgent(k, k.name ?? k.no + '號', bubbles);
    this.drawAgent(w.teacher, '導師', bubbles);
    for (const st of w.staff) this.drawAgent(st, w.teacherName(st), bubbles);
    for (const v of w.visitors) this.drawAgent(v, w.teacherName(v), bubbles);
    // 已經離開的人（家長）不要留在畫面上
    const ids = new Set([...w.kids, w.teacher, ...w.staff, ...w.visitors].map((a) => a.id));
    for (const [id, v] of this.views) if (!ids.has(id)) { v.sprite.setVisible(false); v.shadow.setVisible(false); v.name.setVisible(false); v.bubble.box.setVisible(false); v.zzz.setVisible(false); v.blanket?.setVisible(false); v.hat?.setVisible(false); }
    this.layoutBubbles(bubbles);
    this.drawEffects(w);
    this.drawThings(w);
    // 天氣、停電、吵鬧聲
    const night = !!w.night;
    this.rain!.setVisible(w.weather === 'rain' && !night);
    if (w.weather === 'rain') { this.rain!.tilePositionY -= deltaMs * 0.35; this.rain!.tilePositionX += deltaMs * 0.1; }
    this.dark!.setVisible(w.blackoutUntil > w.clock && !night);
    const seg = w.segment;
    const loud = !app.paused && app.speed <= 2 && !night && seg && (seg.type === 'break' || seg.type === 'lunch' || seg.type === 'arrive') && !w.tripOut;
    setCrowd(loud ? Math.min(1, w.kids.filter((k) => k.present && k.bubble).length / 6 + 0.25) : 0);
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

  private drawAgent(a: Agent, label: string, bubbles: { b: Bubble; ax: number; ay: number; depth: number }[]) {
    const v = this.viewFor(a);
    if (!v) return;
    const show = a.present;
    v.sprite.setVisible(show); v.shadow.setVisible(show); v.name.setVisible(show && app.showNames && !a.bubble);
    if (!show) { v.bubble.box.setVisible(false); v.zzz.setVisible(false); return; }
    const z = a.state === 'held' ? 1.2 : a.flight?.z ?? 0;
    const x = a.x * T, y = a.y * T, lift = z * T;
    const [sx, sy] = bodyScale(a);
    const kid = a as Kid;
    const seat = kid.no ? app.world.seatOf(kid) : undefined;
    const sitting = !!seat && (a.anim === 'desk' || a.anim === 'deskSleep' || a.anim === 'phone') && Math.abs(a.x - seat.x) < 0.3 && Math.abs(a.y - seat.y) < 0.3;
    // 坐在桌子側邊（實驗桌）：用側坐的動作
    const side = sitting && (seat!.face === 0 || seat!.face === 2);
    // 老師開會時坐在視聽教室的椅子上
    const meeting = !kid.no && a.task?.label === '開會' && a.task.phase === 'do';
    const sit = meeting ? SIT_DY : sitting && !side ? (seat!.face === 3 ? 9 : SIT_DY) : 0;
    v.side = side ? (a.anim === 'deskSleep' ? 'sleep' : 'sit') : sitting && seat!.face === 3 && a.anim !== 'phone' ? 'down' : undefined;
    v.sideDir = seat?.face ?? 0;
    v.sprite.setPosition(x, y - lift + sit).setScale(sx, sy);
    v.sprite.setDepth(y + (a.state === 'held' || a.state === 'flying' ? 1e5 : 0));
    v.sprite.setAngle(a.state === 'down' ? 90 : 0);
    v.sprite.setTint((a as Kid).cryUntil ? 0xd8e4ff : 0xffffff);
    v.shadow.setVisible(show && !sitting);
    v.shadow.setPosition(x, y - 1).setDepth(y - 2).setScale(Math.max(0.4, 1 - z * 0.15) * sx, 1);
    const ak = this.animFor(v, a);
    if (ak !== v.animKey) { v.sprite.play(ak); v.animKey = ak; }
    const headY = y - lift + sit - (a.state === 'down' ? 12 : 30 * sy);
    v.name.setText(label).setPosition(x, headY).setDepth(2e6 + y);
    if (a.bubble) {
      this.setBubble(v.bubble, label, a.bubble.text, a.id.startsWith('T'));
      bubbles.push({ b: v.bubble, ax: x, ay: headY - 1, depth: y });
    } else v.bubble.box.setVisible(false);
    // 12 午休蓋的棉被
    const onFloor = kid.no !== undefined && kid.task?.kind === 'floorNap' && kid.task.phase === 'do';
    if (onFloor && !v.blanket) v.blanket = this.add.image(0, 0, 'obj:' + (kid.no === '17' ? 'blanket_p' : 'blanket_b')).setOrigin(0.5, 1).setScale(0.5, 0.42);
    if (v.blanket) { v.blanket.setVisible(onFloor); if (onFloor) v.blanket.setPosition(x, y + 2).setDepth(y + 1); }
    const sleeping = a.anim === 'deskSleep' || (a.anim === 'sleep' && (a as Kid).no !== undefined);
    v.zzz.setVisible(sleeping && !a.bubble);
    if (sleeping) v.zzz.setPosition(x + 3, headY + 3 + Math.sin(this.time.now / 400) * 1.5).setDepth(2e6 + y + 1);
  }

  /** 道具、蟑螂、小狗 */
  private drawThings(w: School) {
    const alive = new Set<string>();
    const put = (id: string, icon: string, x: number, y: number, size = 40) => {
      alive.add(id);
      let t = this.things.get(id) as Phaser.GameObjects.Text | undefined;
      if (!t) { t = this.add.text(0, 0, icon, { fontSize: size + 'px' }).setOrigin(0.5, 1).setScale(TEXT_SCALE); t.texture.setFilter(Phaser.Textures.FilterMode.LINEAR); this.things.set(id, t); }
      t.setText(icon).setPosition(x * T, y * T).setDepth(y * T + 0.5);
    };
    const putImg = (id: string, key: string, x: number, y: number, scale: number, ns = 'obj:') => {
      alive.add(id);
      let t = this.things.get(id) as Phaser.GameObjects.Image | undefined;
      if (!t) { t = this.add.image(0, 0, ns + key).setOrigin(0.5, 1).setScale(scale); this.things.set(id, t); }
      t.setPosition(x * T, y * T).setDepth(y * T + 0.5);
    };
    for (const it of w.items) {
      const holder = it.heldBy ? w.kid(it.heldBy) : undefined;
      if (holder && !holder.present) continue;
      const key = 'i_' + it.kind;
      if (this.textures.exists('obj:' + key)) putImg('i' + it.id, key, it.x, it.y + 0.35, it.kind === 'toy' ? 0.6 : it.kind === 'ball' ? 0.8 : 0.85);
      else put('i' + it.id, ITEM_INFO[it.kind].icon, it.x, it.y + 0.2, 36);
    }
    for (const c of w.critters) {
      if (c.kind === 'roach') { putImg('c' + c.id, 'roach', c.x, c.y + 0.2, 0.8, 'fx:'); continue; }
      // 一群鴿子
      for (const [i, dx, dy] of [[0, 0, 0], [1, -0.9, 0.5], [2, 0.8, 0.7]] as const) {
        const id = 'c' + c.id + '_' + i;
        alive.add(id);
        let sp = this.things.get(id) as Phaser.GameObjects.Sprite | undefined;
        if (!sp) {
          if (!this.anims.exists('pigeon')) this.anims.create({ key: 'pigeon', frames: this.anims.generateFrameNumbers('fx:pigeon', { start: 0, end: 5 }), frameRate: 6, repeat: -1 });
          sp = this.add.sprite(0, 0, 'fx:pigeon').setOrigin(0.5, 1).play({ key: 'pigeon', startFrame: i * 2 });
          this.things.set(id, sp);
        }
        sp.setPosition((c.x + dx) * T, (c.y + dy) * T).setDepth((c.y + dy) * T).setFlipX(c.tx < c.x);
      }
    }
    for (const [id, t] of this.things) if (!alive.has(id)) { t.destroy(); this.things.delete(id); }
  }

  private drawEffects(w: School) {
    for (const e of w.effects) {
      if (this.seenFx.has(e)) continue;
      this.seenFx.add(e);
      if (SOUND_FX.has(e.type) && app.speed <= 4 && !app.paused) playSound(e.type);
      const icon = FX_ICON[e.type];
      if (!icon || !this.textures.exists('fx:' + icon)) continue;
      const x = e.x * T, y = e.y * T;
      const t = this.add.image(x, y, 'fx:' + icon).setOrigin(0.5).setScale(e.big ? 1.6 : 0.75).setDepth(4e6);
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
      const id = p.rightButtonDown() || app.placing ? null : this.kidAt(p.x, p.y);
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
      if (dn && !dn.moved && p.id === dn.pointerId && app.placing) {
        const wp = this.cameras.main.getWorldPoint(p.x, p.y);
        const ok = placeItem(app.world, app.placing, wp.x / T, wp.y / T);
        app.emit('placed', ok ? app.placing : null);
        if (ok) app.placing = null;
        return;
      }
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
