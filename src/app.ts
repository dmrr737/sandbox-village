import { School } from './school/world';
import type { ItemKind } from './school/items';

/** 畫面層和介面層共用的狀態 */
export interface Manifest {
  tiles: Record<string, string>;
  objects: Record<string, { file: string; w: number; h: number; frames?: number }>;
  char: Record<'body' | 'eyes' | 'outfit' | 'hair' | 'acc', string[]>;
}

export const SAVE_KEY = 'sandbox-school-save-v1';

class App {
  world!: School;
  manifest!: Manifest;
  selected: string | null = null;
  follow = false;
  speed = 1;
  paused = false;
  showNames = true;
  /** 正在放道具 */
  placing: ItemKind | null = null;
  /** 鏡頭目前看到的範圍（格） */
  view = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private listeners: Record<string, ((arg?: unknown) => void)[]> = {};

  on(ev: string, fn: (arg?: unknown) => void) {
    (this.listeners[ev] ??= []).push(fn);
  }
  emit(ev: string, arg?: unknown) {
    this.listeners[ev]?.forEach((f) => f(arg));
  }

  select(id: string | null) {
    this.selected = id;
    if (id === null) this.follow = false;
    this.emit('select', id);
  }

  newWorld() {
    const w = new School(Date.now() >>> 0);
    w.populate(this.manifest.char);
    this.setWorld(w);
  }

  setWorld(w: School) {
    this.world = w;
    this.selected = null;
    this.follow = false;
    this.emit('world', w);
  }

  save() {
    try {
      localStorage.setItem(SAVE_KEY, this.world.serialize());
      return true;
    } catch {
      return false;
    }
  }

  loadSaved(): boolean {
    try {
      const s = localStorage.getItem(SAVE_KEY);
      if (!s) return false;
      const w = School.deserialize(s);
      w.ensureStaffLooks(this.manifest.char);
      this.setWorld(w);
      return true;
    } catch (e) {
      console.warn('讀檔失敗', e);
      return false;
    }
  }
}

export const app = new App();
