# Sandbox Village

像素風的「生態觀察沙盒」：一群有個性的小人在小鎮裡自己過日子，玩家可以觀察、改名、把他們抓起來丟。

企劃書：見 claude.ai 上的「Sandbox Village 企劃書」。

## 開發

```bash
npm install
npm run dev        # 開發伺服器，手機在同一個 Wi-Fi 下也能用顯示的網址打開
npm run build      # 輸出到 dist/
npm test           # 模擬核心的測試
```

素材由 `tools/build_assets.py` 從 LimeZu 的素材 zip 擷取，輸出到 `public/assets/`：

```bash
python3 tools/build_assets.py <放 modernexteriors-win.zip 和 moderninteriors-win.zip 的資料夾>
```

素材授權不允許散布素材包本身，所以這個 repo 請保持**私人**。

## 架構

| 資料夾 | 內容 |
| --- | --- |
| `src/sim/` | 模擬核心（純 TypeScript，不碰畫面）：數值、個性、行為 AI、關係、拋擲、存檔 |
| `src/data/` | 可直接修改的遊戲資料：個性特質、職業、名字、對話模板 |
| `src/render/` | Phaser 畫面：地圖、角色合成、動畫、輸入 |
| `src/ui/` | HTML 介面：資訊面板、日誌、選單 |
| `tools/` | 素材整理腳本 |

模擬核心用固定步長和可重現的亂數，同一個種子跑出來的結果一樣。在瀏覽器主控台可以用 `__sv.world` 查看世界狀態。

## 操作

- 點小人：看狀態、個性、人際關係、最近的事
- 拖曳小人（手機長按後拖）：抓起來，甩一下放開就丟出去
- 拖曳空地／方向鍵／WASD：移動鏡頭；滾輪／雙指：縮放
- 空白鍵暫停，1、2、3 切換速度
