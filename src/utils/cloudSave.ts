// 第七輪：雲端存檔介面（Firebase）。
// 未設定 CLOUD_SAVE_CONFIG 時一律誠實回報「尚未設定、只存本機」，絕不假裝上傳成功。
// 已設定時也還需要接線組把 Firebase SDK 載入進來；在那之前同樣回報未完成，
// 不會把存檔送到任何地方。設定步驟見 FIREBASE_SETUP.md。

import { CLOUD_SAVE_CONFIG } from '../cloud-config';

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

export async function uploadSaveToCloud(
  slotId: string,
  data: unknown,
): Promise<{ ok: boolean; reason: string }> {
  void slotId;
  void data;
  if (!isCloudConfigured()) {
    return { ok: false, reason: '雲端存檔尚未設定，只存本機。請先照 FIREBASE_SETUP.md 完成設定。' };
  }
  // config 已填，但 Firebase SDK 尚未接線：誠實回報，不假裝成功。
  return { ok: false, reason: '雲端設定已填，但 Firebase 尚未接線完成，存檔仍只存本機。' };
}

export async function downloadSaveFromCloud(
  slotId: string,
): Promise<{ ok: boolean; reason: string; data?: unknown }> {
  void slotId;
  if (!isCloudConfigured()) {
    return { ok: false, reason: '雲端存檔尚未設定，只存本機。請先照 FIREBASE_SETUP.md 完成設定。' };
  }
  return { ok: false, reason: '雲端設定已填，但 Firebase 尚未接線完成，無法下載雲端存檔。' };
}
