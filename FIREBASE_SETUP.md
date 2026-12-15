# 雲端存檔設定（Firebase）

> **現在的狀態：尚未設定，遊戲只存本機**（這台裝置瀏覽器的 localStorage）。
> 換裝置或清除瀏覽器資料，本機存檔就會不見。照下面步驟設定好之後，
> 才能用 Google 帳號登入、把存檔上傳到雲端、在別台裝置下載回來。

設定要在 **Alan 自己的 Google 帳號** 裡做，專案和資料都屬於 Alan。
Muse 不會代建專案，也不會接觸 Alan 的 Google 密碼。

## 步驟

1. **建 Firebase 專案**
   - 打開 <https://console.firebase.google.com>，用自己的 Google 帳號登入。
   - 按「新增專案」，取個名字（例如 `sanguo-tactics-save`），照畫面完成建立。
     Google Analytics 可以關掉，不需要。

2. **註冊網頁應用程式，取得 config**
   - 在專案首頁按「新增應用程式」→ 選「網頁」（`</>` 圖示）。
   - 取個暱稱（例如 `sanguo-web`），按「註冊應用程式」。
   - 畫面會顯示一段 `firebaseConfig`，裡面有 `apiKey`、`authDomain`、`projectId` 等欄位。
     這段 config 是「專案的門牌號碼」，不是密碼，可以貼進程式碼；
     真正保護資料的是下面的 Firestore 規則。

3. **開啟 Google 登入**
   - 左邊選單「Authentication」→「開始使用」。
   - 「登入方式」分頁 → 選「Google」→ 啟用 → 選支援電子郵件 → 儲存。

4. **建立 Firestore 資料庫**
   - 左邊選單「Firestore Database」→「建立資料庫」。
   - 位置選離台灣近的（例如 `asia-east1`），模式先選「正式版模式」。

5. **貼上 Firestore 規則**（只讓本人讀寫自己的存檔）
   - 「Firestore Database」→「規則」分頁，貼上下面的規則後按「發布」。
   - 存檔路徑是 `users/{uid}/saves/{slotId}`（第十一輪接線的實際路徑）：
     只有登入者本人（`request.auth.uid` 等於路徑裡的 uid）能讀寫自己的存檔。
   - 雲端排行榜在 `leaderboard` 集合：任何人可讀前幾名（顯示排行榜用），
     只有登入者能新增自己 uid 的成績，不能改／刪別人的。

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /users/{uid}/saves/{slotId} {
         allow read, write: if request.auth != null && request.auth.uid == uid;
       }
       match /leaderboard/{entryId} {
         allow read: if true;
         allow create: if request.auth != null
           && request.resource.data.uid == request.auth.uid;
         allow update, delete: if false;
       }
     }
   }
   ```

6. **把 config 貼進程式**
   - 打開 `src/cloud-config.ts`，把 `null` 換成你的 config，格式照檔案裡的註解：

   ```ts
   export const CLOUD_SAVE_CONFIG: null | { apiKey: string; authDomain: string; projectId: string } = {
     apiKey: '貼上你的 apiKey',
     authDomain: '你的專案.firebaseapp.com',
     projectId: '你的專案 id',
   };
   ```

   - **絕對不要**把 Google 密碼、服務帳戶金鑰（service account key）之類的密鑰貼進任何檔案。

7. **告訴 Muse**
   - 第十一輪已把 Firebase SDK 接線完成：填好 config 後，遊戲會在第一次
     用到雲端時從 Google 官方 CDN 載入 SDK、跳 Google 登入視窗，
     把存檔寫進 `users/{uid}/saves/{slotId}`，排行榜寫進 `leaderboard` 集合。
   - 貼好 config 後跟 Muse 說一聲，Muse 會陪你實際測試一次
     上傳／下載／排行榜（在那之前沒有實測過你的專案，不會假裝已驗證）。
   - config 只要 `apiKey`、`authDomain`、`projectId` 三個欄位就夠了；
     `storageBucket`、`messagingSenderId`、`appId` 不用貼。

## 未設定時會怎樣？

- `src/cloud-config.ts` 保持 `null`：雲端存檔顯示「尚未設定，只存本機」。
- 上傳／下載按鈕會回報尚未設定，**不會**把資料送到任何地方，也不會假裝成功。
- 本機存檔（3 個手動檔 + 自動存檔）照常運作，不受影響。
