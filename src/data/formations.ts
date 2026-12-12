// 第六輪：陣剋陣——每個陣對上不同的陣，效果／勝率都不同。
// 八陣組成一個相剋環（魚鱗→鋒矢→方圓→雁行→錐行→長蛇→鶴翼→魚鱗），
// 八卦陣是奇陣：剋包夾／機動（鶴翼、長蛇），但怕強攻破陣（鋒矢）。
// 每個陣至少有 1 個剋制對象、也至少有 1 個剋星，沒有「選了等於沒選」的空陣，
// 也沒有無敵陣。數值全部走這張表，傷害公式、AI、介面都讀同一張表，不寫死在個別地方。
import type { FormationId } from '../types/game';

export interface FormationCounterInfo {
  id: FormationId;
  name: string;
  role: string; // 定位：攻／守／包夾／機動／射／突／奇
  counters: FormationId[]; // 剋誰
  counteredBy: FormationId[]; // 被誰剋
  counterNote: string; // 白話說明：為什麼剋、為什麼被剋
}

export const FORMATION_COUNTERS: Record<FormationId, FormationCounterInfo> = {
  yulin: {
    id: 'yulin',
    name: '魚鱗陣',
    role: '守',
    counters: ['fengshi'],
    counteredBy: ['heyi'],
    counterNote: '厚盾鱗列擋住鋒矢尖鋒；但鶴翼兩翼包抄，盾牆顧得了正面顧不了側面。',
  },
  fengshi: {
    id: 'fengshi',
    name: '鋒矢陣',
    role: '攻',
    counters: ['fangyuan', 'bagua'],
    counteredBy: ['yulin'],
    counterNote: '箭頭鑿穿方圓、強攻破開八卦迷陣；但撞上魚鱗厚盾，尖鋒會被磨鈍。',
  },
  heyi: {
    id: 'heyi',
    name: '鶴翼陣',
    role: '包夾',
    counters: ['yulin'],
    counteredBy: ['changshe', 'bagua'],
    counterNote: '兩翼張開包住魚鱗盾陣；但長蛇拉長戰線讓鶴翼包不住，八卦迷陣讓包夾找不到主攻方向。',
  },
  fangyuan: {
    id: 'fangyuan',
    name: '方圓陣',
    role: '守',
    counters: ['yanxing'],
    counteredBy: ['fengshi'],
    counterNote: '圓陣盾牆不怕雁行箭雨；但鋒矢集中一點鑿陣，圓陣最怕被鑿穿。',
  },
  changshe: {
    id: 'changshe',
    name: '長蛇陣',
    role: '機動',
    counters: ['heyi'],
    counteredBy: ['zhuixing', 'bagua'],
    counterNote: '蛇身拉長、首尾呼應，鶴翼包夾包不住；但錐行直插蛇身中段、八卦迷陣斷了首尾呼應。',
  },
  yanxing: {
    id: 'yanxing',
    name: '雁行陣',
    role: '射',
    counters: ['zhuixing'],
    counteredBy: ['fangyuan'],
    counterNote: '雁行箭雨覆蓋錐行尖頭；但方圓盾牆頂著箭雨推進，箭射不穿。',
  },
  zhuixing: {
    id: 'zhuixing',
    name: '錐行陣',
    role: '突',
    counters: ['changshe'],
    counteredBy: ['yanxing'],
    counterNote: '錐尖直插長蛇中段，一擊切斷首尾；但雁行箭雨正好覆蓋錐尖必經之路。',
  },
  bagua: {
    id: 'bagua',
    name: '八卦陣',
    role: '奇',
    counters: ['heyi', 'changshe'],
    counteredBy: ['fengshi'],
    counterNote: '迷陣讓包夾與機動找不到方向；但鋒矢不講陣法、只管強攻，迷陣擋不住硬鑿。',
  },
};

/** 陣剋傷害倍率：我方陣剋對方陣 1.25；反被對方陣剋 0.8；無關 1.0。 */
export const FORMATION_COUNTER_MULT = 1.25;
export const FORMATION_COUNTERED_MULT = 0.8;
/** 陣剋勝率差：優勢 +12%、劣勢 −12%（顯示用估算，不是擲骰結果）。 */
export const FORMATION_WIN_CHANCE_DELTA = 12;

export function getFormationCounterMult(
  attackerFormation: FormationId,
  defenderFormation: FormationId
): number {
  if (attackerFormation === defenderFormation) return 1.0;
  if (FORMATION_COUNTERS[attackerFormation].counters.includes(defenderFormation)) {
    return FORMATION_COUNTER_MULT;
  }
  if (FORMATION_COUNTERS[defenderFormation].counters.includes(attackerFormation)) {
    return FORMATION_COUNTERED_MULT;
  }
  return 1.0;
}

export type FormationMatchup = 'advantage' | 'even' | 'disadvantage';

export interface FormationMatchupInfo {
  relation: FormationMatchup;
  label: string; // 優勢／平手／劣勢
  atkMult: number;
  winChanceDelta: number; // 勝率差（百分點）
  note: string;
}

/** 我方陣 vs 對方陣：優勢／平手／劣勢＋倍率＋勝率差，戰鬥介面直接顯示這份結果。 */
export function formationMatchup(
  myFormation: FormationId,
  enemyFormation: FormationId
): FormationMatchupInfo {
  const mult = getFormationCounterMult(myFormation, enemyFormation);
  if (mult > 1) {
    return {
      relation: 'advantage',
      label: '優勢',
      atkMult: mult,
      winChanceDelta: FORMATION_WIN_CHANCE_DELTA,
      note: `${FORMATION_COUNTERS[myFormation].name}剋${FORMATION_COUNTERS[enemyFormation].name}`,
    };
  }
  if (mult < 1) {
    return {
      relation: 'disadvantage',
      label: '劣勢',
      atkMult: mult,
      winChanceDelta: -FORMATION_WIN_CHANCE_DELTA,
      note: `${FORMATION_COUNTERS[enemyFormation].name}剋${FORMATION_COUNTERS[myFormation].name}`,
    };
  }
  return {
    relation: 'even',
    label: '平手',
    atkMult: 1.0,
    winChanceDelta: 0,
    note: '兩陣無相剋，比武將、兵力與地形',
  };
}

/** 反剋建議：對方用 X 陣時，我方換哪個陣能反剋（AI 變陣與介面提示共用）。 */
export function counterFormationsAgainst(enemyFormation: FormationId): FormationId[] {
  return (Object.keys(FORMATION_COUNTERS) as FormationId[]).filter((f) =>
    FORMATION_COUNTERS[f].counters.includes(enemyFormation)
  );
}
