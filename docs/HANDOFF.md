# one-stroke 專案交接

## 目標與使用情境
- 顯示名稱：**一筆清場 / One-Stroke Path**（獨立資料夾／GitHub 儲存庫／Pages 路徑皆為 `one-stroke`）。
- 4×4～6×6 無印白紙墨線一筆畫解謎，支援手機單手觸控與桌面滑鼠／鍵盤（方向鍵 / WASD、`Z` 回退、`H` 提示、`R` 重設、`M` 靜音、`Ctrl/⌘+S` 下載離線版）。
- 含 **每日 3 關**（當地日期確定性種子 + 連勝 Streak + 文字／Canvas PNG 戰績分享卡）與 **無盡關**（Backbite Hamiltonian 路徑保證有解，支援 `#mode=endless&size=5&seed=CODE` 直達分享）。

## 使用者已確認的偏好、專案例外及原因
- 使用者授權（排程 #1/12）：直接開工實作、自動化驗收、本機 Git 提交、GitHub 建倉推送並啟用 Pages（`v001 · Beta`）、投遞公開目錄佇列、收尾並 archive 對話。
- R053 分享動機歸類：**成果／每日戰績／帶參數種子型**，分享鍵放主頁操作列與通關橫幅。
- Beta 標記：`version.js` 維持 `'v001'`，頁首與說明／分享卡顯示 `v001 · Beta`。

## 檔案分工、資料保存、版本與快取機制
- `engine.js`：零 DOM 純演算法模組（確定性 PRNG、Backbite Hamiltonian 關卡生成、有界 Warnsdorff DFS 提示與死胡同偵測、Streak、分享文字、Hash 解析）。
- `app.js`：SVG 棋盤互動、指標拖曳與插值、原路倒退、Web Audio 五聲音階、Canvas 戰績卡、安全 `localStorage`（`one-stroke:state:v1`, `schemaVersion: 1`）與全域錯誤逃生列。
- `locales.js`：18 語系完整翻譯與語言偵測（`one-stroke:lang`）。
- `site.js`、`sw.js`、`download.js`、`versions.js`：雙模式快取隔離（瀏覽器自動更新／安裝版手動更新）、GoatCounter 固定路徑 `/one-stroke/`、單檔下載與歷史版本。
- `version.js`：目前為 `v001`。

## 單檔離線版產生與驗收、授權和素材來源
- `node tools/offline.mjs` 產生 `offline.html`（內嵌樣式、腳本與完整 MIT LICENSE，R042 連結轉純文字網址避免 `href=` 違反離線檢查）。
- 圖示由 `node tools/icons.mjs`（純 Node `zlib`）自行繪製 180 / 192 / 512 PNG；音效由 Web Audio 即時合成；無任何外部執行期 CDN 或第三方套件。

## 本機預覽、測試、建置及發布指令
```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/smoke.mjs
node tools/preview.mjs
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 儲存庫：`https://github.com/peterkuo/one-stroke`（公開，分支 `main`，Pages 來源 `main` 根目錄 `/`）
- 首版提交：`aa2ee4741602db16ad3c9391cd5831ee76de0026`；交接更新：`82a66f51a8a09b470170c6da65c17bdc492231cb`
- 正式網址：`https://peterkuo.github.io/one-stroke/`（`https_enforced: true`，`gh api` 確認 `pages/builds/latest` 為 `status: built`）
- 發布與公開目錄狀態：`v001 · Beta` 已建倉推送並啟用 Pages，已入公開目錄投遞佇列（`directory_queue` `#15`，`pending`）；Local 清單已登記 `one-stroke`（因當下本機網路對 `*.github.io` 逾時，線上 HTTP smoke 與 `catalog.mjs --refresh` 列為待複查項）。

## 已測項目與結果、實機待測項目
- `node tools/icons.mjs` + `node tools/prepare-preview.mjs`：PASS（`v001`，產生 `icons/app-180/192/512.png` 與 `offline.html`）。
- `node --test tools/verify.mjs`：PASS（17/17，含 18 語系、離線單檔零外連、雙模式 SW 快取、GoatCounter、R042、300 關每日＋120 關無盡 Hamiltonian 數學驗證、Hint 求解與 Streak）。
- `node tools/stability-lint.mjs one-stroke`：PASS（0 error, 0 warn）。
- `node tools/knowledge-check.mjs one-stroke`：PASS（0 error, 0 warn）。
- `node tools/stability-smoke.mjs one-stroke`：PASS（5/5 gates）。
- `node tools/smoke.mjs`：PASS（拖曳通關、不離屏原路倒退、重整保留進度、提示／分享／說明／無盡切換、1280×800 / 390×844 / 844×390 × zh-TW/de/ar RTL 無溢位、損毀 `localStorage` 容錯、`file://` `offline.html` 啟動、0 console error / pageerror）。
- 待實機驗證：iPhone Safari / 主畫面頂端安全區清晰度、觸控拖曳體感、系統靜音鍵對 Web Audio 的行為、Android Chrome 安裝與原生分享圖片。

## 已知限制與下一步
- 6×6 無盡關在離題很遠的分支上按提示時，有界 DFS 超過 50,000 節點會退回建議往回退 1～2 格，不卡主執行緒。
- 下一步：待日後實機回饋與視覺細磨完成後，移除 `· Beta` 標記並編 `v002` 轉正；公開目錄佇列由 `webApps` 專屬窗口以 `directory-queue.mjs flush` 合併發布。
