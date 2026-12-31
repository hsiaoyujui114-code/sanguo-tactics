// 第二十一輪：新手介紹（Alan：現在有點難玩，一開始要介紹如何玩）。
// 第一次進遊戲自動跳白話分步介紹，可跳過、跳過會記住，老玩家不被擋；
// 大廳隨時可重看。另有新手推薦設定一鍵、第一場引導提示條、難度說明。
import type { ArmyLevelMode, Difficulty } from '../types/game';

export const ONBOARDING_SEEN_KEY = 'sanguo_onboarding_seen_v1';
export const FIRST_GUIDE_DONE_KEY = 'sanguo_first_guide_done_v1';

export interface OnboardingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): OnboardingStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null; // 隱私模式碰 localStorage 可能丟錯，介紹照跳、不擋遊戲
  }
}

/** 第一次進遊戲才自動跳介紹；看過或跳過就不再自動跳。 */
export function shouldShowOnboarding(storage: OnboardingStorage | null = defaultStorage()): boolean {
  try {
    return !storage || storage.getItem(ONBOARDING_SEEN_KEY) !== '1';
  } catch {
    return true;
  }
}

export function markOnboardingSeen(storage: OnboardingStorage | null = defaultStorage()): void {
  try {
    storage?.setItem(ONBOARDING_SEEN_KEY, '1');
  } catch { /* 記不住就算了，不擋遊戲 */ }
}

/** 第一場引導提示條：關掉就記住，之後不再出現。 */
export function shouldShowFirstGuide(storage: OnboardingStorage | null = defaultStorage()): boolean {
  try {
    return !storage || storage.getItem(FIRST_GUIDE_DONE_KEY) !== '1';
  } catch {
    return true;
  }
}

export function markFirstGuideDone(storage: OnboardingStorage | null = defaultStorage()): void {
  try {
    storage?.setItem(FIRST_GUIDE_DONE_KEY, '1');
  } catch { /* 同上 */ }
}

/** 新手推薦設定一鍵：簡單 AI＋我軍等級追上最高（敵軍不變），先贏幾場再調難。 */
export const BEGINNER_PRESET: { difficulty: Difficulty; armyLevelMode: ArmyLevelMode; label: string } = {
  difficulty: 'easy',
  armyLevelMode: 'catch_up',
  label: '新手推薦：簡單 AI＋我軍等級追上最高',
};

export interface OnboardingStep { icon: string; title: string; body: string; tip: string }

/** 白話分步介紹：目標→選勢力武將→大地圖派兵留守→戰場→快速遊玩→養成抽卡排行榜。 */
export const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    icon: '🎯',
    title: '先講目標：打下城池、統一中原',
    body: '你選一個勢力（曹魏／蜀漢／東吳／群雄），帶 5 位大將，從自己的城出發，一座一座打下別人的城。失去所有城池就輸了；打到只剩你、或達成你選的勝利條件就贏。',
    tip: '第一次玩不用想太遠：先打下旁邊一座城，就是很好的開始。',
  },
  {
    icon: '👥',
    title: '選勢力、選武將：不用自己挑也行',
    body: '武將有武力（打人痛）、統率（帶兵多、守得穩）、智力（放計謀）。看不懂沒關係，畫面已經幫你選好推薦 5 大將，直接按出征就可以。',
    tip: '新手推薦蜀漢：劉備、諸葛亮、關羽、張飛、趙雲，攻守計謀都有。',
  },
  {
    icon: '🗺️',
    title: '大地圖：點敵城進攻，記得留守',
    body: '進遊戲先看到大地圖。點一座敵人的城，按「我要進攻」，會出現派兵畫面：勾武將、選兵種和兵力，或直接按「一鍵派兵」——派 6 萬出去打、留 3 萬守城，不會變空城。主城開局有 9 萬兵。',
    tip: '每回合只有 3 點政令點，做事要挑著做；不夠就按「結束回合」。',
  },
  {
    icon: '⚔️',
    title: '戰場：移動 → 攻擊／計謀／單挑',
    body: '打仗在棋盤上：先點自己的武將，藍色格子是能走的範圍，走完跳出選單，選攻擊、計謀、道具或休息。攻城先打城門再打城牆。跟敵將貼在一起（相鄰 1 格）可以單挑，贏了敵軍大損。打不過時用「全體攻擊」全部武將一起上。',
    tip: '按攻擊前都有預覽，看得到預估傷害，不用猜。',
  },
  {
    icon: '⚡',
    title: '時間不多：快速對戰先打 AI',
    body: '不想經營大地圖，就用大廳「⚡ 快速對戰」：選 1 對 1 或 2 對 2、攻城／野戰／水戰、武將武器，一頁選完直接開打，幾分鐘一場。先打 AI 練手，之後再用房間碼跟朋友不同機連線。也可以用「名戰役跳關」直接打官渡、赤壁等歷史戰役。',
    tip: '新手第一場最推薦：快速對戰 1 對 1（每邊 3 將） 打 AI，回合上限選 8。',
  },
  {
    icon: '🌟',
    title: '養成、抽卡、排行榜：慢慢變強',
    body: '大廳「🌟 養成抽卡中心」可以抽卡收集武將、每日簽到領券、訓練武將升級學技能。打完一局分數會自動上全玩家排行榜（Cloudflare），大廳按「🏆 排行榜」看名次和玩家總數。',
    tip: '每天進來先簽到領券，抽卡有保底，不用怕抽不到好將。',
  },
  {
    icon: '🌱',
    title: '太難就先這樣：新手推薦設定',
    body: '下面按「一鍵新手設定」：AI 改簡單（兵力只有 0.7 倍、不會主動打你的城）、我軍等級追上最高（至少 Lv10，敵軍不變）。先贏幾場、看懂流程，再自己調回普通或困難。',
    tip: '介紹隨時可在大廳按「🌱 新手介紹」重看；細節查「❓ 怎麼玩」。',
  },
];

/** 難度說明：數字與 utils/round7 difficultyParams 一致（測試有對照）。 */
export const DIFFICULTY_GUIDE: { id: Difficulty; name: string; desc: string }[] = [
  { id: 'easy', name: '簡單（新手推薦）', desc: 'AI 兵力 0.7 倍、每次只派 1 位武將進攻、不會主動打你的城。適合第一次玩，慢慢學。' },
  { id: 'normal', name: '普通', desc: 'AI 兵力 1 倍、每次派 2 位武將，會正常進攻和擴張，也會打你的城。看懂流程後選這個。' },
  { id: 'hard', name: '困難', desc: 'AI 兵力 1.3 倍、每次派 3 位武將，會圍攻、斷糧道、挑弱城打，戰場還會用合擊和變陣剋你。老手挑戰用。' },
];

/** 第一場引導提示條：一步一步告訴玩家點哪裡，可關、關了記住。 */
export const FIRST_GAME_GUIDE_STEPS: string[] = [
  '👉 第一步：點地圖上你自己的城（有你勢力顏色的），看守軍和武將。主城開局 9 萬兵。',
  '👉 第二步：點旁邊一座敵人的城，按「我要進攻」，再按「一鍵派兵」——派 6 萬打、留 3 萬守城。',
  '👉 第三步：進戰場後點自己的武將，走藍色格子，移動完選「攻擊」或「計謀」。攻城先打城門。',
  '👉 第四步：跟敵將貼在一起可以「單挑」；打不過就用「全體攻擊」或道具回血。',
  '👉 第五步：打完或沒事做就按右上「結束回合」。記得每回合只有 3 點政令點。',
];
