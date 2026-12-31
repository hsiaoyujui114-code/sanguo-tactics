# 把三國戰棋放到 Google Search Console（給 Alan 的步驟）

網站：https://hsiaoyujui114-code.github.io/sanguo-tactics/

先說清楚：SEO 準備（標題說明、robots.txt、sitemap.xml）已經做好放在草稿區，
要先推上 GitHub 合併、線上版更新之後，下面步驟才會成功。
驗證碼只有你在 Search Console 裡拿得到，我不能自己編，也不會登入你的 Google。

## 步驟

1. 開 https://search.google.com/search-console ，用你的 Google 帳號登入。
2. 左上角選「新增資源」，選右邊的「網址前置字元」（不要選「網域」，那個要改 DNS，我們的 GitHub Pages 改不了）。
3. 網址貼上：`https://hsiaoyujui114-code.github.io/sanguo-tactics/`，按繼續。
4. 驗證方式二選一：
   - **HTML 檔案（推薦，比較簡單）**：下載它給的 `googleXXXXXXXX.html` 檔案，把檔案給我（或告訴我檔名和內容），我放進網站根目錄推上去，你再回來按「驗證」。
   - **HTML 標記（meta）**：複製它給的那一行 `<meta name="google-site-verification" content="..." />` 貼給我，我加進 index.html 推上去，你再回來按「驗證」。
   - 注意：驗證檔案或 meta 要一直留著，刪掉會失去驗證。
5. 驗證成功後，左邊選單找「Sitemap」，輸入 `sitemap.xml`，按提交。狀態變「成功」就好。
6. 左邊上方搜尋框貼上網站網址，按 Enter 檢查，再按「要求建立索引」，讓 Google 快一點來抓。
7. 之後可以在「成效」看有多少人從 Google 搜尋點進來、「網頁」看索引狀態。剛提交通常要等幾天才有資料，這是正常的。

## 常見問題

- 驗證失敗：多半是檔案還沒推上線或網址打錯。先開
  https://hsiaoyujui114-code.github.io/sanguo-tactics/robots.txt
  和 .../sitemap.xml 確認看得到內容，再按驗證。
- 搜尋不到：新網站要等 Google 索引，幾天到幾週都有可能。把網址分享給朋友點一點也有幫助。
