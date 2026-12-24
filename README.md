# 三對三戰術足球

純網頁的 2.5D 足球遊戲：賽前佈陣、設定球隊方針、用積木（Google Blockly）寫每位球員的行動邏輯，開場後自動對戰 AI。

## 連線對戰

按「邀請朋友對戰」，把連結傳給朋友；雙方佈陣後都按「準備好了」，兩邊會看到同一場比賽。

- 只傳戰術資料，比賽在雙方瀏覽器各自計算。雙方都送出指紋後才公開戰術。
- 點對點連線（PeerJS / WebRTC）：雙方看得到彼此的 IP，只建議和認識的人玩。
- 使用 PeerJS 的免費公用配對伺服器；部分公司、學校或行動網路可能無法直接連線。
- 修改模擬邏輯時，記得把 `js/net.js` 的 `VERSION` 加一。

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
- `js/net.js` 連線資料檢查與交換流程、`js/peer.js` PeerJS 連線
- `js/render.js` 2.5D 繪圖
- `js/ui.js`、`js/coder.js` 介面與積木編輯器
- `node test/balance.js 150` 大量模擬，檢查平衡
- `node test/net.js` 連線流程與雙方結果一致性

Blockly 13.5.1 放在 `vendor/blockly/`（Apache-2.0），PeerJS 1.5.5 放在 `vendor/peerjs/`（MIT）。
