// 第七輪介面＋第十一輪接線：雲端存檔（Firebase）。
//
// 誠實原則：
// - src/cloud-config.ts 的 CLOUD_SAVE_CONFIG 還是 null（等 Alan 照
//   FIREBASE_SETUP.md 在自己的 Google 帳號建 Firebase 專案、把 config 貼進來）
//   時，所有函式一律回 { ok:false, reason:'尚未設定…' }，絕不假裝上傳成功，
//   也不會把資料送到任何地方。
// - config 有值時，第一次呼叫才從 Google 官方 CDN（gstatic）動態載入
//   Firebase modular SDK（firebase-app / firebase-auth / firebase-firestore），
//   不新增 npm 依賴、不把 SDK 打進遊戲 bundle；沒設定雲端的人完全不會下載它。
// - Google 登入用 signInWithPopup；存檔寫進 Firestore 文件
//   users/{uid}/saves/{slotId}，只有本人能讀寫（規則見 FIREBASE_SETUP.md）。
// - 任何一步失敗（載入 SDK 失敗、登入被取消、Firestore 拒絕…）都誠實回
//   ok:false＋原因，遊戲照常只存本機。
//
// 型別說明：SDK 是執行期從 CDN 載入的，沒有 npm 型別可用，所以模組物件
// 一律用 any 並在呼叫前防呆；對外函式的回傳型別是寫死的。

import { CLOUD_SAVE_CONFIG } from '../cloud-config';

// Firebase JS SDK 版本（官方 CDN gstatic）。升級時改這一個常數即可。
const FIREBASE_SDK_VERSION = '10.12.2';
const FIREBASE_CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;

// Firestore 單一文件上限約 1MiB；先擋下明顯過大的存檔，給誠實原因而不是等它被拒。
const MAX_SAVE_JSON_CHARS = 900_000;

export interface CloudResult {
  ok: boolean;
  reason: string;
}

const NOT_CONFIGURED_REASON =
  '雲端存檔尚未設定，只存本機。請先照 FIREBASE_SETUP.md 完成設定。';

export function isCloudConfigured(): boolean {
  return (
    CLOUD_SAVE_CONFIG !== null &&
    typeof CLOUD_SAVE_CONFIG.apiKey === 'string' &&
    CLOUD_SAVE_CONFIG.apiKey.length > 0 &&
    typeof CLOUD_SAVE_CONFIG.authDomain === 'string' &&
    CLOUD_SAVE_CONFIG.authDomain.length > 0 &&
    typeof CLOUD_SAVE_CONFIG.projectId === 'string' &&
    CLOUD_SAVE_CONFIG.projectId.length > 0
  );
}

export function cloudStatusText(): string {
  if (!isCloudConfigured()) {
    return '雲端存檔尚未設定，目前只存本機（這台裝置的瀏覽器）。設定方法見 FIREBASE_SETUP.md。';
  }
  return `雲端存檔已設定（Firebase 專案：${CLOUD_SAVE_CONFIG!.projectId}），登入 Google 後可上傳／下載存檔。`;
}

function errorText(err: unknown): string {
  const e = err as { code?: unknown; message?: unknown } | null;
  const code = typeof e?.code === 'string' ? e.code : '';
  const message = typeof e?.message === 'string' ? e.message : String(err ?? '未知錯誤');
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google 登入視窗被關閉，沒有登入。';
  }
  if (code === 'auth/popup-blocked') {
    return '瀏覽器擋下了 Google 登入彈出視窗，請允許彈出視窗後再試。';
  }
  if (code === 'auth/unauthorized-domain') {
    return '這個網域還沒加入 Firebase 授權網域（Authentication → 設定 → 授權網域加入 hsiaoyujui114-code.github.io）。';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Firebase 還沒開啟這種登入方式（Authentication → 登入方式啟用 Google 與匿名）。';
  }
  if (code === 'permission-denied') {
    return 'Firestore 拒絕存取（permission-denied），請確認 FIREBASE_SETUP.md 的安全規則已發布。';
  }
  return code ? `${message}（${code}）` : message;
}

// ---------- Firebase SDK 動態載入（單例） ----------

interface FirebaseContext {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  auth: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  authMod: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fsMod: any;
}

let firebasePromise: Promise<FirebaseContext> | null = null;

async function loadFirebase(): Promise<FirebaseContext> {
  if (!firebasePromise) {
    firebasePromise = (async () => {
      // 用變數組網址＋@vite-ignore：讓 bundler 不要試著在打包時解析 CDN 網址，
      // 瀏覽器執行期才真的去 gstatic 載入官方 SDK。
      const appUrl = `${FIREBASE_CDN}/firebase-app.js`;
      const authUrl = `${FIREBASE_CDN}/firebase-auth.js`;
      const fsUrl = `${FIREBASE_CDN}/firebase-firestore.js`;
      const [appMod, authMod, fsMod] = await Promise.all([
        import(/* @vite-ignore */ appUrl),
        import(/* @vite-ignore */ authUrl),
        import(/* @vite-ignore */ fsUrl),
      ]);
      const app =
        typeof appMod.getApps === 'function' && appMod.getApps().length > 0
          ? appMod.getApp()
          : appMod.initializeApp(CLOUD_SAVE_CONFIG);
      return {
        auth: authMod.getAuth(app),
        db: fsMod.getFirestore(app),
        authMod,
        fsMod,
      } as FirebaseContext;
    })();
    // 載入失敗不要把失敗的 promise 快取住，下次呼叫可以重試。
    firebasePromise.catch(() => {
      firebasePromise = null;
    });
  }
  return firebasePromise;
}

function browserGuard(): CloudResult | null {
  if (!isCloudConfigured()) return { ok: false, reason: NOT_CONFIGURED_REASON };
  if (typeof window === 'undefined') {
    return { ok: false, reason: '雲端存檔需要在瀏覽器環境使用（Google 登入彈出視窗）。' };
  }
  return null;
}

/** 等 Firebase 把上次登入狀態還原完（頁面剛開時 currentUser 可能還沒回來）。 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function waitForRestoredUser(ctx: FirebaseContext): Promise<any | null> {
  if (ctx.auth.currentUser) return Promise.resolve(ctx.auth.currentUser);
  return new Promise((resolve) => {
    let done = false;
    const finish = (user: unknown) => {
      if (done) return;
      done = true;
      try {
        unsubscribe();
      } catch {
        // 忽略
      }
      resolve(user ?? null);
    };
    const unsubscribe = ctx.authMod.onAuthStateChanged(
      ctx.auth,
      (user: unknown) => finish(user),
      () => finish(null),
    );
    setTimeout(() => finish(ctx.auth.currentUser ?? null), 5000);
  });
}

/**
 * 確保已用 Google 登入，回傳 Firestore db 與 uid。
 * 雲端排行榜（leaderboard.ts）共用這個 helper。未設定時誠實回 ok:false。
 */
export async function ensureCloudSignedIn(options?: {
  /** 連線／計數／排行榜可用匿名登入；雲端存檔預設仍要 Google（換裝置才找得回）。 */
  allowAnonymous?: boolean;
  preferGoogle?: boolean;
}): Promise<
  CloudResult & {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db?: any;
    uid?: string;
    displayName?: string;
    isAnonymous?: boolean;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fs?: any;
  }
> {
  const guard = browserGuard();
  if (guard) return guard;
  try {
    const ctx = await loadFirebase();
    let user = await waitForRestoredUser(ctx);
    if (!user && options?.allowAnonymous && !options?.preferGoogle) {
      const credential = await ctx.authMod.signInAnonymously(ctx.auth);
      user = credential?.user ?? null;
    }
    if (!user) {
      const provider = new ctx.authMod.GoogleAuthProvider();
      const credential = await ctx.authMod.signInWithPopup(ctx.auth, provider);
      user = credential?.user ?? null;
    }
    if (!user || typeof user.uid !== 'string' || !user.uid) {
      return { ok: false, reason: '登入沒有完成，雲端功能未執行。' };
    }
    return {
      ok: true,
      reason: user.isAnonymous ? '已匿名登入（同帳戶計數用）。' : '已登入 Google。',
      db: ctx.db, uid: user.uid, fs: ctx.fsMod,
      displayName: typeof user.displayName === 'string' ? user.displayName : undefined,
      isAnonymous: Boolean(user.isAnonymous),
    };
  } catch (err) {
    return { ok: false, reason: `雲端登入失敗：${errorText(err)}` };
  }
}

/** 連線／玩家計數／排行榜身分：已有 Google 登入就用它，沒有就匿名（uid 固定在這台瀏覽器）。 */
export async function ensureOnlineIdentity(preferGoogle = false) {
  return ensureCloudSignedIn({ allowAnonymous: true, preferGoogle });
}

/**
 * 只拿 Firestore db、不要求登入（雲端排行榜讀取用；能不能讀由
 * FIREBASE_SETUP.md 的安全規則決定，讀不到會誠實回錯誤）。
 */
export async function getCloudFirestore(): Promise<
  CloudResult & {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db?: any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fs?: any;
  }
> {
  const guard = browserGuard();
  if (guard) return guard;
  try {
    const ctx = await loadFirebase();
    return { ok: true, reason: '已連上 Firestore。', db: ctx.db, fs: ctx.fsMod };
  } catch (err) {
    return { ok: false, reason: `連不上雲端（Firebase SDK 載入失敗）：${errorText(err)}` };
  }
}

/** 主動觸發 Google 登入（給大廳的 Google 按鈕用）。未設定時誠實回 ok:false。 */
export async function signInToCloud(): Promise<CloudResult & { uid?: string }> {
  const res = await ensureCloudSignedIn();
  return { ok: res.ok, reason: res.reason, uid: res.uid };
}

// ---------- 存檔上傳／下載 ----------

function isValidSlotId(slotId: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(slotId);
}

export async function uploadSaveToCloud(slotId: string, data: unknown): Promise<CloudResult> {
  const guard = browserGuard();
  if (guard) return guard;
  if (!isValidSlotId(String(slotId ?? ''))) {
    return { ok: false, reason: `存檔槽位名稱不合法：${String(slotId)}` };
  }
  if (data === undefined || data === null) {
    return { ok: false, reason: '沒有存檔資料可上傳。' };
  }
  let json: string;
  try {
    json = JSON.stringify(data);
  } catch {
    return { ok: false, reason: '存檔資料無法轉成 JSON，沒有上傳。' };
  }
  if (json.length > MAX_SAVE_JSON_CHARS) {
    return {
      ok: false,
      reason: `存檔太大（約 ${Math.round(json.length / 1024)}KB），超過 Firestore 單一文件上限，沒有上傳，仍只存本機。`,
    };
  }
  const signed = await ensureCloudSignedIn();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  try {
    const fs = signed.fs;
    const ref = fs.doc(signed.db, 'users', signed.uid, 'saves', slotId);
    // 存檔本體放在 data 欄位，避免和文件自己的欄位撞名；非物件（陣列／數字…）
    // 包一層 __wrapped，下載時再拆回來。
    const isPlainObject = typeof data === 'object' && !Array.isArray(data);
    await fs.setDoc(ref, {
      version: 1,
      slotId,
      updatedAt: fs.serverTimestamp(),
      data: isPlainObject ? data : { __wrapped: true, value: data },
    });
    return { ok: true, reason: `已上傳到雲端存檔（槽位 ${slotId}）。` };
  } catch (err) {
    return { ok: false, reason: `雲端上傳失敗：${errorText(err)}` };
  }
}

export async function downloadSaveFromCloud(
  slotId: string,
): Promise<CloudResult & { data?: unknown }> {
  const guard = browserGuard();
  if (guard) return guard;
  if (!isValidSlotId(String(slotId ?? ''))) {
    return { ok: false, reason: `存檔槽位名稱不合法：${String(slotId)}` };
  }
  const signed = await ensureCloudSignedIn();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  try {
    const fs = signed.fs;
    const ref = fs.doc(signed.db, 'users', signed.uid, 'saves', slotId);
    const snap = await fs.getDoc(ref);
    if (!snap.exists()) {
      return { ok: false, reason: `雲端沒有槽位 ${slotId} 的存檔（可能還沒上傳過）。` };
    }
    const docData = snap.data() as { data?: unknown } | undefined;
    if (!docData || docData.data === undefined) {
      return { ok: false, reason: '雲端存檔文件格式不對，無法下載。' };
    }
    const inner = docData.data as { __wrapped?: unknown; value?: unknown };
    const data =
      inner && typeof inner === 'object' && inner.__wrapped === true ? inner.value : docData.data;
    return { ok: true, reason: `已從雲端下載存檔（槽位 ${slotId}）。`, data };
  } catch (err) {
    return { ok: false, reason: `雲端下載失敗：${errorText(err)}` };
  }
}
