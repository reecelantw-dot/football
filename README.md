# 三對三戰術足球

純網頁的 2.5D 足球遊戲：賽前佈陣、設定球隊方針、用積木（Google Blockly）寫每位球員的行動邏輯，開場後自動對戰 AI。

## 公開遊玩（GitHub Pages）

1. 合併到 `main`（或直接選用目前分支）。
2. GitHub → Settings → Pages → Source 選 **Deploy from a branch**，選分支與 `/ (root)`。
3. 免費方案需要先把儲存庫改為 Public（Settings → General → Danger Zone）。

網址：`https://reecelantw-dot.github.io/football/`

## 本機執行

不需要建置步驟，直接用瀏覽器開 `index.html`，或：

    python3 -m http.server

## 開發

- `js/sim.js` 比賽模擬（不依賴 DOM）
- `js/brain.js` 積木程式直譯器與範例
- `js/render.js` 2.5D 繪圖
- `js/ui.js`、`js/coder.js` 介面與積木編輯器
- `node test/balance.js 150` 大量模擬，檢查平衡

Blockly 13.5.1 放在 `vendor/blockly/`（Apache-2.0）。
