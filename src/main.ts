import Phaser from 'phaser';
import { app, Manifest } from './app';
import { GameScene } from './render/GameScene';
import { initUI } from './ui/ui';

async function boot() {
  const res = await fetch('assets/manifest.json');
  app.manifest = (await res.json()) as Manifest;
  if (!app.loadSaved()) app.newWorld();

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    pixelArt: true,
    roundPixels: true,
    backgroundColor: '#1a1c2c',
    scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
    input: { activePointers: 3 },
    scene: [GameScene],
  });
  initUI();
  // 除錯用：在主控台可以用 __sv 看世界狀態
  (window as unknown as { __sv: unknown }).__sv = {
    app,
    get world() { return app.world; },
    cam: () => game.scene.getScene('game').cameras.main,
    scene: () => game.scene.getScene('game'),
  };
  document.getElementById('loading')?.remove();
}

boot().catch((e) => {
  const el = document.getElementById('loading');
  if (el) el.textContent = '載入失敗：' + (e as Error).message;
  console.error(e);
});
