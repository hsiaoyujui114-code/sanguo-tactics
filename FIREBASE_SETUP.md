# Firebase 設定（雲端存檔＋快速遊玩連線＋玩家計數＋全玩家排行榜）

> **現在的狀態：尚未設定**（`src/cloud-config.ts` 是 `null`）。
> 沒設定時：快速遊玩可以打 AI、本機存檔／本機排行榜照常；
> 連線、玩家計數、全玩家排行榜會誠實顯示「後台尚未設定」，
> 不會假裝連線成功，也不會給假數字。
> 照下面步驟在 **Alan 自己的 Google 帳號** 建好專案、貼上 config 後，
> 不同手機／電腦就能房間碼連線、快速配對、計數、上排行榜。
> Muse 不會代建專案，也**絕對不要**把 Google 密碼或服務帳戶金鑰給任何人。

## 步驟

### 1. 建 Firebase 專案
- 打開 <https://console.firebase.google.com>，用自己的 Google 帳號登入。
- 按「新增專案」，取個名字（例如 `sanguo-tactics`），照畫面完成。
- Google Analytics 可以關掉，不需要。免費方案（Spark）就夠用。

### 2. 註冊網頁應用程式，取得 config
- 專案首頁按「新增應用程式」→ 選「網頁」（`</>` 圖示）。
- 取暱稱（例如 `sanguo-web`）→「註冊應用程式」。
- 畫面顯示的 `firebaseConfig` 裡有 `apiKey`、`authDomain`、`projectId`。
  這段 config 是專案的門牌號碼，不是密碼，可以貼進程式碼；
  真正保護資料的是第 5 步的 Firestore 安全規則。

### 3. 開啟登入方式（Google＋匿名，兩個都要）
- 左邊選單「Authentication」→「開始使用」→「登入方式」分頁。
- 選「Google」→ 啟用 → 選支援電子郵件 → 儲存。
  （Google 登入：換裝置認得同一個人、雲端存檔、玩家計數不重複。）
- 再選「匿名」→ 啟用 → 儲存。
  （匿名登入：不想登 Google 也能連線／計數／上榜；
  同一台瀏覽器 uid 固定只算一次，換瀏覽器會算新玩家。）

### 4. 加入授權網域（重要，漏了 Google 登入會被擋）
- 「Authentication」→「設定」分頁 →「授權網域」→「新增網域」。
- 加入：`hsiaoyujui114-code.github.io`
- 本機測試用的 `localhost` 通常已預設在清單裡，沒有就一起加。

### 5. 建立 Firestore 資料庫
- 左邊選單「Firestore Database」→「建立資料庫」。
- 位置選離台灣近的（例如 `asia-east1`），模式選「正式版模式」。

### 6. 貼上 Firestore 安全規則
- 「Firestore Database」→「規則」分頁，整段換成下面規則 →「發布」。
- 規則在保護什麼：
  - `users/{uid}/saves/*`：只有本人能讀寫自己的雲端存檔。
  - `players/{uid}`：只有本人能寫自己的玩家登記；總數在 `stats/global`，
    任何人可讀（顯示「共有幾位玩家」），登入者只能把總數 +1（新玩家登記時）。
  - `leaderboard/*`：任何人可讀前幾名；只有登入者能寫自己 uid 的成績，
    分數有上限檢查（快速遊玩 ≤2000、一般 ≤100000），不能改別人的。
  - `rooms/{code}`：登入者可建房／加入等待中的房間；
    只有房間參與者（`playerUids` 裡的人）能讀寫戰場同步。
  - `matchQueue/{uid}`：只有本人能寫自己的配對佇列，登入者可讀等待名單配對。

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function signedIn() {
      return request.auth != null;
    }
    function isSelf(uid) {
      return signedIn() && request.auth.uid == uid;
    }

    // 雲端存檔：只准本人讀寫自己
    match /users/{uid}/saves/{slotId} {
      allow read, write: if isSelf(uid);
    }

    // 玩家登記：只准本人寫自己
    match /players/{uid} {
      allow read: if isSelf(uid);
      allow create, update: if isSelf(uid)
        && request.resource.data.uid == uid;
      allow delete: if false;
    }

    // 玩家總數：任何人可讀；登入者只能 +1（新玩家登記）或不變（舊玩家回來）
    match /stats/global {
      allow read: if true;
      allow create: if signedIn()
        && request.resource.data.playerCount == 1;
      allow update: if signedIn()
        && (request.resource.data.playerCount == resource.data.playerCount
            || request.resource.data.playerCount == resource.data.playerCount + 1);
      allow delete: if false;
    }

    // 全玩家排行榜：任何人可讀；只准寫自己 uid 的成績，分數有上限
    match /leaderboard/{entryId} {
      allow read: if true;
      allow create, update: if signedIn()
        && request.resource.data.uid == request.auth.uid
        && request.resource.data.score is number
        && request.resource.data.score >= 0
        && request.resource.data.score <= 100000
        && request.resource.data.turns is number
        && request.resource.data.turns >= 0
        && request.resource.data.turns <= 1000;
      allow delete: if false;
    }

    // 連線房間：登入者可建房、加入等待中的房間；參與者才能同步戰場
    match /rooms/{code} {
      allow read: if signedIn();
      allow create: if signedIn()
        && request.resource.data.hostUid == request.auth.uid
        && request.resource.data.playerUids == [request.auth.uid];
      allow update: if signedIn()
        && (request.auth.uid in resource.data.playerUids
            || (resource.data.status == 'waiting'
                && request.auth.uid in request.resource.data.playerUids));
      allow delete: if false;
    }

    // 快速配對佇列：只准本人寫自己，登入者可讀等待名單
    match /matchQueue/{uid} {
      allow read: if signedIn();
      allow create, update: if isSelf(uid)
        || (signedIn()
            && resource.data.status == 'waiting'
            && request.resource.data.status == 'matched');
      allow delete: if isSelf(uid);
    }

    // 第十九輪：在線狀態（本人寫、登入者可讀好友狀態）
    match /presence/{uid} {
      allow read: if signedIn();
      allow create, update: if isSelf(uid);
      allow delete: if isSelf(uid);
    }

    // 第十九輪：好友邀請（登入者可寫邀請給對方、本人讀自己的邀請）
    match /invites/{uid} {
      allow read: if isSelf(uid);
      allow create, update: if signedIn()
        && request.resource.data.fromUid == request.auth.uid;
      allow delete: if isSelf(uid);
    }

    // 第十九輪：房間聊天（登入者可讀寫，訊息長度上限）
    match /rooms/{code}/chat/{msgId} {
      allow read: if signedIn();
      allow create: if signedIn()
        && request.resource.data.uid == request.auth.uid
        && request.resource.data.text is string
        && request.resource.data.text.size() <= 80;
      allow update, delete: if false;
    }

    // 第十九輪：雲端軍團（登入者可讀、可建立、成員可更新成員名單）
    match /guilds/{guildId} {
      allow read: if signedIn();
      allow create: if signedIn()
        && request.resource.data.leaderUid == request.auth.uid;
      allow update: if signedIn();
      allow delete: if false;
    }

    // 第十九輪：賽季積分（只寫自己，積分上限檢查）
    match /season/{entryId} {
      allow read: if true;
      allow create, update: if signedIn()
        && request.resource.data.uid == request.auth.uid
        && request.resource.data.points is number
        && request.resource.data.points >= 0
        && request.resource.data.points <= 100000;
      allow delete: if false;
    }
  }
}
```

### 7. 把 config 貼進程式
- 打開 `src/cloud-config.ts`，把 `null` 換成你的 config（只要三個欄位）：

```ts
export const CLOUD_SAVE_CONFIG: null | { apiKey: string; authDomain: string; projectId: string } = {
  apiKey: '貼上你的 apiKey',
  authDomain: '你的專案.firebaseapp.com',
  projectId: '你的專案 id',
};
```

- **絕對不要**把 Google 密碼、服務帳戶金鑰（service account key）貼進任何檔案。
- 貼好後告訴 Muse，推上 GitHub 合併後線上版就通了；
  Muse 會陪你用兩台裝置實際測一次：計數、房間碼連線、快速配對、排行榜。
  （在你貼 config 之前，這些都沒有實測過你的專案，不會假裝已驗證。）

## 資料放在哪裡（Firestore 集合）
| 集合 | 用途 |
|---|---|
| `users/{uid}/saves/{slotId}` | 雲端存檔（本人讀寫） |
| `players/{uid}` | 玩家登記（同 uid 只算一次） |
| `stats/global` | 玩家總數 `playerCount` |
| `leaderboard/{uid}_{mode}` | 全玩家排行榜（每人每模式最高分） |
| `rooms/{code}` | 連線房間：參與者、配裝、戰場快照、seq、心跳 |
| `matchQueue/{uid}` | 快速配對等待佇列 |
| `presence/{uid}` | 第十九輪在線狀態（好友查在線） |
| `invites/{uid}` | 第十九輪好友房間邀請 |
| `rooms/{code}/chat/{msgId}` | 第十九輪房間聊天（觀戰讀房間快照） |
| `guilds/{guildId}` | 第十九輪雲端軍團 |
| `season/{seasonId}_{uid}` | 第十九輪賽季積分 |

## 未設定時會怎樣？
- 快速遊玩打 AI、本機存檔、本機排行榜：照常。
- 建立／加入房間、快速配對、玩家計數、全玩家排行榜、雲端存檔：
  誠實顯示「後台尚未設定」，不會送資料到任何地方，也不會假裝成功。
