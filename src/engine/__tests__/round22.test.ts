// 同學實玩 13 問題回歸：白話入口、排行榜、圖鑑、一鍵派兵、單挑、工事、官渡
import { describe, expect, it, vi } from 'vitest';
// @ts-ignore
import { readFileSync } from 'node:fs';
// @ts-ignore
import { fileURLToPath } from 'node:url';
// @ts-ignore
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');
import { createInitialGenerals } from '../../data/generals';
import { createMapNodes } from '../../data/maps';
import { buildDispatchWithReserveAssignments } from '../../utils/attackSetup';
import { ensurePlayerStartingGarrison } from '../../utils/startingGarrison';
import { collectionStats, emptyProfile, rolloverProfile } from '../../utils/round19';
import { leaderboardModeLabel } from '../../utils/leaderboard';
import { applyScenario } from '../../utils/round7';
import { createBattleState, endBattleSideTurn, resolveDuelRound, startBattleDuel } from '../battleEngine';

describe('同學實玩13問題', () => {
  it('入口白話、怎麼玩無輪次標題、雲端不露開發檔名', () => {
    const lobby = readSrc('../../components/Lobby.tsx');
    const howto = readSrc('../../components/HowToPlayModal.tsx');
    const cloud = readSrc('../../utils/cloudSave.ts');
    expect(lobby).toContain('主線統一（經營大地圖）');
    expect(lobby).toContain('快速對戰（1對1快速打／2對2）');
    expect(lobby).toContain('名戰役跳關');
    expect(lobby).toContain('養成抽卡中心');
    expect(lobby).toContain('先點一位已選武將取消');
    expect(lobby).toContain('已登記但還沒打完');
    expect(howto).not.toMatch(/title: '[^']*第(十一|十四|十六|十八|十九)輪/);
    expect(cloud).toContain('Google 雲端存檔尚未開放');
    expect(cloud).not.toContain("reason =\n  '雲端存檔尚未設定，只存本機。請先照 FIREBASE_SETUP.md");
  });
  it('排行榜模式中文、圖鑑分母加總92、賽季跨月動態', () => {
    expect(leaderboardModeLabel('quick1v1')).toContain('每邊3將');
    const stats = collectionStats(emptyProfile());
    expect(stats.byRarity.SSR.total + stats.byRarity.SR.total + stats.byRarity.R.total).toBe(92);
    expect(stats.total).toBe(92);
    const old = { ...emptyProfile(), season: { id: '2026-12', points: 101, wins: 3, losses: 1 } };
    const rolled = rolloverProfile(old as any, new Date('2027-01-02T00:00:00'));
    expect(rolled.season.id).toBe('2027-01');
    expect(rolled.season.points).toBe(50);
  });
  it('一鍵填兵派5將含諸葛亮，總數6萬留守3萬', () => {
    const nodes0 = createMapNodes('standard_3k', false, 'shu');
    const econ: any = { shu: { faction:'shu', name:'蜀漢', isPlayer:true, gold:1000, food:1200, troopPool:{t1_militia:40000,t1_light_cav:15000,t1_short_bow:15000,t2_heavy_spear:10000}, actionPoints:3,maxActionPoints:3,kills:0,score:0,eliminated:false,inventoryEquipment:[],reputation:70 } };
    const start = ensurePlayerStartingGarrison(nodes0, econ, 'shu');
    const owned = createInitialGenerals('shu', false, ['liubei','zhugeliang','guanyu','zhangfei','zhaoyun']).filter((g:any)=>g.owned&&g.faction==='shu').map((g:any)=>({...g,cityId:start.cityId}));
    const chengdu = start.nodes.find((n:any)=>n.id==='chengdu')!;
    const a = buildDispatchWithReserveAssignments({ origin: chengdu, generals: owned, nodes: start.nodes, troopPool: start.economies.shu.troopPool });
    expect(a).toHaveLength(5);
    expect(a.map((x:any)=>x.generalId)).toContain('zhugeliang');
    expect(a.reduce((s:any,x:any)=>s+x.troops,0)).toBe(60000);
    const modal = readSrc('../../components/AttackSetupModal.tsx');
    expect(modal).toContain('一鍵填好兵力');
    expect(modal).toContain('這一步還沒開打');
    const cityTotal=start.nodes.filter((n:any)=>n.owner==='shu').reduce((sum:any,n:any)=>sum+Object.values(n.garrisonTroops).reduce((a:any,c:any)=>a+c,0),0); const poolTotal=Object.values(start.economies.shu.troopPool).reduce((a:any,c:any)=>a+c,0); expect(poolTotal).toBeGreaterThanOrEqual(cityTotal);
  });
  it('單挑關羽97猛攻遇反擊不再只打28被反71', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const gens = createInitialGenerals('shu', false, ['guanyu']);
    const guanyu = gens.find((g:any)=>g.id==='guanyu')!;
    const militia = { ...guanyu, id:'militia', name:'民兵隊', faction:'qun', stats:{...guanyu.stats,wu:38} };
    let b:any = createBattleState({ mode:'quick', node:nodes.find((n:any)=>n.id==='changan')!, attackerFaction:'shu', defenderFaction:'qun', attackers:[{general:guanyu,unitId:'t1_militia',troops:10000,x:2,y:2}], defenders:[{general:militia,unitId:'t1_militia',troops:10000,x:3,y:2}], weather:'sunny', isAutoAttacker:false,isAutoDefender:false } as any);
    b = startBattleDuel(b, b.units[0].id, b.units[1].id);
    const spy = vi.spyOn(Math,'random').mockReturnValue(0.99);
    const after:any = resolveDuelRound(b,'heavy'); spy.mockRestore();
    const log = after.duel.logs.join('\n');
    expect(log).toContain('基礎傷依武力');
    expect(after.duel.defenderHp).toBeLessThan(after.duel.defenderMaxHp - 40);
    expect(after.duel.attackerHp).toBeGreaterThan(after.duel.attackerMaxHp - 60);
    expect(readSrc('../../components/BattleBoard.tsx')).toContain('duel-fighter');
  });
  it('箭樓只打敵軍並標攻方、野戰補給不寫守城', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const gens = createInitialGenerals('shu', false, ['liubei','guanyu']);
    const g=(id:string)=>gens.find((x:any)=>x.id===id)!;
    const enemy={...g('guanyu'),id:'enemy',name:'敵將',faction:'wei'};
    let b:any=createBattleState({mode:'quick',node:nodes.find((n:any)=>n.id==='guandu')!,attackerFaction:'shu',defenderFaction:'wei',attackers:[{general:g('liubei'),unitId:'t1_militia',troops:10000,x:2,y:2},{general:g('guanyu'),unitId:'t1_militia',troops:10000,x:3,y:3}],defenders:[{general:enemy,unitId:'t1_militia',troops:10000,x:3,y:2}],weather:'sunny',isAutoAttacker:false,isAutoDefender:false} as any);
    b.fortifications=[{id:'f',kind:'arrowTower',side:'attacker',x:3,y:3,hp:2500,maxHp:2500,builtBy:'關羽'}];
    // 工事格與友軍同格只為測選目標；齊射應打敵將不打劉備/關羽
    const after:any=endBattleSideTurn(b);
    expect(after.logs.join('\n')).toContain('攻方箭樓齊射');
    expect(after.logs.join('\n')).toContain('只打敵軍');
    expect(after.units.find((u:any)=>u.generalId==='enemy').troops).toBeLessThan(10000);
    expect(after.logs.join('\n')).not.toContain('守城補給');
  });
  it('官渡守軍7.2萬大於派兵6萬且出戰上限不截斷；戰場toast/返回/結算明細接線', () => {
    const nodes=createMapNodes('standard_3k',false,'wei');
    const gens=createInitialGenerals('wei',false,['caocao']);
    const applied=applyScenario(nodes,gens,{} as any,'guandu','wei');
    const guandu=applied.nodes.find((n:any)=>n.id==='guandu')!;
    const total=Object.values(guandu.garrisonTroops).reduce((a:number,c:any)=>a+c,0);
    expect(total).toBe(72000); expect(guandu.defensePreset.maxTroops).toBeGreaterThanOrEqual(72000);
    const board=readSrc('../../components/BattleBoard.tsx'); const app=readSrc('../../App.tsx');
    expect(board).toContain('battle-toast'); expect(board).toContain('返回大廳'); expect(board).toContain('還打不到');
    expect(app).toContain('結算明細'); expect(app).toContain('未駐城');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v17');
  });
});
