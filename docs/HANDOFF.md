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
- `version.js`：目前為 `v002`（仍保留 `· Beta` 標記）。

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
- `v002` 修繕摘要（依 `docs/REVIEW.md` Top 3 與關鍵 Bug 批次校準）：
  - **死胡同提示精準回溯**：`engine.js` `findCompletionFrom` 改以有界 DFS 沿 `currentPath` 往回搜尋真正可解的最近節點（解決走替代路線時被誤判退回起點的問題），並在 `status === 'unknown'` 時亦標出建議回溯圈；新增 `verify.mjs` 單元測試鎖定。
  - **首屏大瘦身與 80/20 整理**：將 `<select id="language">` 移入 `#helpDialog` 頂端；縮減 `--top-gap`（10–20px）並將棋盤 `.board-frame` 放大至 `62dvh`（桌機 `64dvh`）；取消主頁底列 `#shareBtn` 的 `.ctrl-btn-accent` 強調色。
  - **觸控回饋、防誤觸與進度保護**：誤點非相鄰格／牆壁時脈動起點圓環或筆頭並顯示輕提示；`#resetBtn` 支援 R098 Top Layer Toast + R099 3.6 秒一鍵「復原」與 `Z` 鍵復原，並修正重設已通關每日關卡的狀態一致性；支援多關進行中進度保存（`runs`）與無盡尺寸種子記憶；過關後支援 `Enter` / `N` 直接進下一關。
  - **關卡張力與種子裂變**：`scoreCandidate` 改獎勵窄通道（degree-2）、強制轉角與內牆分割，懲罰空曠 2×2 開放區塊；無盡 `#seedTag` 升級為可點擊複製挑戰連結按鈕，旁附 `#seedInputBtn`＋`#seedDialog` 支援輸入種子碼或貼上分享連結；分享卡移除硬編碼英文 `Seed #` 改走 18 語系詞庫。
- `node tools/prepare-preview.mjs`：PASS（升版 `v002` 並重建 `offline.html`）。
- `node --test tools/verify.mjs`：PASS（17/17，含 18 語系新鍵值、替代路線死胡同回溯、300 每日＋120 無盡 Hamiltonian 驗證、離線單檔零外連、R042 等）。
- `node tools/smoke.mjs`：PASS（拖曳通關、不離屏原路倒退、重整保留進度、提示／分享／說明／無盡切換、1280×800 / 390×844 / 844×390 × zh-TW/de/ar RTL 無溢位、損毀 `localStorage` 容錯、`file://` `offline.html` 啟動、0 console error / pageerror）。
- `node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs one-stroke`：PASS（0 error, 0 warn）。
- `node C:\projects\webApp\webapp-kit\tools\stability-smoke.mjs one-stroke`：PASS（5/5 gates）。
- 待實機驗證：iPhone Safari / 主畫面頂端安全區清晰度、觸控拖曳體感、系統靜音鍵對 Web Audio 的行為、Android Chrome 安裝與原生分享圖片。

## 已知限制與下一步
- 6×6 無盡關在離題很遠的分支上按提示時，有界 DFS 超過 50,000 節點會退回建議往回退至最近可解格或 1～2 格，不卡主執行緒。
- 下一步：待日後實機回饋與視覺細磨完成後，移除 `· Beta` 標記並編下一版轉正；公開目錄佇列由 `webApps` 專屬窗口統一處理。
