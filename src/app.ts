import { World, CharParts } from './sim/world';

/** 畫面層和介面層共用的狀態 */
export interface Manifest {
  tiles: { dirt: string; water: string; grass: string; grassVariants: number };
  objects: Record<string, { file: string; w: number; h: number; frames?: number }>;
  char: Record<'body' | 'eyes' | 'outfit' | 'hair' | 'acc', string[]>;
}

export const SAVE_KEY = 'sandbox-village-save-v1';

class App {
  world!: World;
  manifest!: Manifest;
  selected: number | null = null;
  follow = false;
  speed = 1;
  paused = false;
  showNames = true;
  private listeners: Record<string, ((arg?: unknown) => void)[]> = {};

  on(ev: string, fn: (arg?: unknown) => void) {
    (this.listeners[ev] ??= []).push(fn);
  }
  emit(ev: string, arg?: unknown) {
    this.listeners[ev]?.forEach((f) => f(arg));
  }

  select(id: number | null) {
    this.selected = id;
    if (id === null) this.follow = false;
    this.emit('select', id);
  }

  parts(): CharParts {
    return this.manifest.char;
  }

  newWorld() {
    const w = new World(Date.now() >>> 0);
    w.populate(this.parts(), 10);
    this.setWorld(w);
  }

  setWorld(w: World) {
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
      this.setWorld(World.deserialize(s));
      return true;
    } catch (e) {
      console.warn('讀檔失敗', e);
      return false;
    }
  }
}

export const app = new App();
