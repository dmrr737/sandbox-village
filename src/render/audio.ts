/** 用 Web Audio 合成的音效：上課鐘、下課吵鬧、全班慘叫、直笛、警報、歡呼。不需要音檔。 */

let ctx: AudioContext | null = null;
let master: GainNode;
let crowdGain: GainNode;
let crowdLevel = 0;
let enabled = true;
let noiseBuf: AudioBuffer;

export function soundEnabled() { return enabled; }
export function setSound(on: boolean) {
  enabled = on;
  try { localStorage.setItem('sv-sound', on ? '1' : '0'); } catch { /* 無痕模式 */ }
  if (ctx) master.gain.value = on ? 0.9 : 0;
}

/** 瀏覽器規定要使用者先點一下才能出聲 */
export function initAudio() {
  try { enabled = localStorage.getItem('sv-sound') !== '0'; } catch { /* 無痕模式 */ }
  const start = () => {
    if (ctx) { void ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = enabled ? 0.9 : 0;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6; }
    // 下課吵鬧聲：粉紅雜訊經過帶通濾波，音量隨時間起伏
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.6;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.7;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 300;
    lfo.connect(lfoGain).connect(bp.frequency);
    crowdGain = ctx.createGain(); crowdGain.gain.value = 0;
    src.connect(bp).connect(crowdGain).connect(master);
    src.start(); lfo.start();
  };
  window.addEventListener('pointerdown', start);
  window.addEventListener('keydown', start);
}

/** 0～1：有多少人在吵 */
export function setCrowd(level: number) {
  if (!ctx) return;
  crowdLevel += (level - crowdLevel) * 0.05;
  crowdGain.gain.setTargetAtTime(crowdLevel * 0.08, ctx.currentTime, 0.3);
}

function tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, dest: AudioNode = master) {
  const c = ctx!;
  const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
  const g = c.createGain();
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(dest); o.start(at); o.stop(at + dur + 0.05);
  return o;
}

function noise(at: number, dur: number, freq: number, vol: number, q = 1) {
  const c = ctx!;
  const s = c.createBufferSource(); s.buffer = noiseBuf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(f).connect(g).connect(master); s.start(at, Math.random()); s.stop(at + dur + 0.05);
}

let lastBell = 0;
const last: Record<string, number> = {};

export function playSound(type: string) {
  if (!ctx || !enabled || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  // 同一種音效不要疊太多
  if ((last[type] ?? -9) > now - (type === 'bell' ? 6 : 0.8)) return;
  last[type] = now;
  switch (type) {
    case 'bell': {
      if (now - lastBell < 6) return;
      lastBell = now;
      // 學校鐘聲（西敏寺鐘聲）
      const N = { E5: 659.3, C5: 523.3, D5: 587.3, G4: 392 };
      const seq = [N.E5, N.C5, N.D5, N.G4, N.G4, N.D5, N.E5, N.C5];
      seq.forEach((f, i) => {
        const t = now + i * 0.55 + (i >= 4 ? 0.4 : 0);
        tone(f, t, 1.6, 'sine', 0.12);
        tone(f * 2.76, t, 0.6, 'sine', 0.025);
        tone(f * 5.4, t, 0.25, 'sine', 0.01);
      });
      break;
    }
    case 'scream': {
      // 全班慘叫：很多聲音一起往上滑
      for (let i = 0; i < 7; i++) {
        const c = ctx;
        const t = now + Math.random() * 0.15;
        const o = c.createOscillator(); o.type = 'sawtooth';
        const base = 500 + Math.random() * 500;
        o.frequency.setValueAtTime(base, t);
        o.frequency.linearRampToValueAtTime(base * 1.8, t + 0.18);
        o.frequency.linearRampToValueAtTime(base * 1.4, t + 0.9);
        const vib = c.createOscillator(); vib.frequency.value = 6 + Math.random() * 3;
        const vg = c.createGain(); vg.gain.value = 25; vib.connect(vg).connect(o.frequency);
        const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 1.2;
        const g = c.createGain();
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.035, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 1);
        o.connect(f).connect(g).connect(master);
        o.start(t); vib.start(t); o.stop(t + 1.05); vib.stop(t + 1.05);
      }
      noise(now, 0.9, 2000, 0.06, 0.8);
      break;
    }
    case 'recorder': {
      // 直笛：三角波加一點氣音和顫音，偶爾破音
      const melody = [523.3, 587.3, 659.3, 523.3, 659.3, 698.5, 784, 784, 698.5, 659.3, 587.3, 523.3];
      melody.forEach((f, i) => {
        const t = now + i * 0.32;
        const o = tone(f, t, 0.3, 'triangle', 0.06);
        const vib = ctx!.createOscillator(); vib.frequency.value = 5;
        const vg = ctx!.createGain(); vg.gain.value = 4; vib.connect(vg).connect(o.frequency); vib.start(t); vib.stop(t + 0.35);
        noise(t, 0.12, 3000, 0.008, 2);
      });
      if (Math.random() < 0.5) tone(1900, now + melody.length * 0.32 - 1, 0.25, 'square', 0.025);
      break;
    }
    case 'alarm':
      for (let i = 0; i < 6; i++) tone(i % 2 ? 660 : 880, now + i * 0.35, 0.33, 'square', 0.035);
      break;
    case 'cheer':
      noise(now, 1.2, 1800, 0.12, 0.7);
      noise(now + 0.1, 1, 900, 0.08, 0.8);
      break;
    case 'bang':
      noise(now, 0.25, 600, 0.3, 0.5);
      break;
    case 'gift':
      tone(784, now, 0.3, 'sine', 0.06); tone(1046.5, now + 0.12, 0.4, 'sine', 0.06);
      break;
  }
}
