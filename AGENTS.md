# one-stroke 專案規則

此為獨立的 GitHub Pages Web App（一筆清場 / One-Stroke Path）。先讀相鄰的 `../webapp-kit/AGENTS.md` 及其共用章節，並依序讀取本專案的 `README.md`、`docs/HANDOFF.md`、`docs/KNOWLEDGE.md`（先讀第一、二層且不擅改真人原話與憲法）、`docs/RIGHTS.md`。預設嚴格隔離不讀其他專案。

## 開發與驗收指令

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/smoke.mjs
node tools/preview.mjs
```

## 本專案特有規範與邊界

- **核心定位**：4×4～6×6 無印白紙墨線一筆畫解謎。單指不離屏滑動、滑錯直接原路倒退、單格微壓縮與可靜音五聲音階（Web Audio 即時合成，嚴禁無聲防休眠音訊）。
- **關卡保證**：所有關卡由 `engine.js` 以 Hamiltonian Backbite + 端點裁剪生成，保證 100% 有解；每日 3 關（4×4 / 5×5 / 6×6）使用當地日期確定性種子。
- **Beta 標記**：`version.js` 保持純 `'v001'` 格式，頁首顯示 `v001 · Beta by TaiOne`。轉正時移除 `· Beta` 標記並依流程編下一版。
- **分享歸類（R053）**：屬於成果／每日戰績／可分享種子型，分享鍵固定置於主頁底列與通關橫幅。
- **觸控選字範圍**：僅 `#boardSvg` 棋盤區設 `touch-action: none; user-select: none`，周圍文字保留原生選取與複製。
- **目錄同步**：一律透過 `../webapp-kit/tools/publish-app.mjs one-stroke --publish --queue` 入投遞佇列，不搶 `webApps` 鎖。
