# Sandbox School：六年丙班

像素風的校園觀察沙盒：二十位個性不同的六年級學生依照課表上課、下課、吃午餐、午休、考試。玩家可以觀察他們、取名字、下指令，或把他們抓起來丟，並查看各科成績折線圖。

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
| `src/school/` | 模擬核心（純 TypeScript，不碰畫面）：作息與課表、學生行為、衝突、考試成績、存檔 |
| `src/school/data/students.json` | 學生設定（後台隱藏數值） |
| `src/school/profiles.ts` | 由角色特性轉成的行為規則 |
| `src/school/lines.ts` | 台詞模板 |
| `src/school/growth.ts` | 成長：玩家的陪伴讓學生慢慢改變 |
| `src/school/play.ts` | 玩家這一側：貼紙簿、星星、稱讚、每日小考驗、本週任務、生日、秩序比賽 |
| `src/sim/` | 共用工具：亂數、尋路 |
| `src/render/` | Phaser 畫面：地圖、角色合成、動畫、輸入 |
| `src/ui/` | HTML 介面：資訊面板、日誌、選單 |
| `tools/` | 素材整理腳本 |

模擬核心用固定步長和可重現的亂數，同一個種子跑出來的結果一樣。在瀏覽器主控台可以用 `__sv.world` 查看世界狀態。

## 操作

- 點學生：看狀態、成績折線圖、作業、常在一起的同學，並下指令
- 拖曳學生（手機長按後拖）：抓起來，甩一下放開就丟出去
- 拖曳空地／方向鍵／WASD：移動鏡頭；滾輪／雙指：縮放
- 空白鍵暫停，1～4 切換 1×、2×、4×、8× 速度
