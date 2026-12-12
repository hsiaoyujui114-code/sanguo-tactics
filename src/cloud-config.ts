// 雲端存檔設定。預設 null = 尚未設定，遊戲只存本機（localStorage）。
// 要啟用雲端存檔，請照 FIREBASE_SETUP.md 在自己的 Google 帳號建 Firebase 專案，
// 再把 Firebase 給的 config 貼進來，格式如下（這裡絕不放任何密鑰／密碼）：
// export const CLOUD_SAVE_CONFIG: null | { apiKey: string; authDomain: string; projectId: string } = {
//   apiKey: '貼上你的 apiKey',
//   authDomain: '你的專案.firebaseapp.com',
//   projectId: '你的專案 id',
// };
export const CLOUD_SAVE_CONFIG: null | { apiKey: string; authDomain: string; projectId: string } = null;
