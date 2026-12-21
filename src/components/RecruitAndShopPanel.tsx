import React, { useState } from 'react';
import { EQUIPMENT_LIST } from '../data/equipment';
import { UNIT_DEFINITIONS, UNIT_MAP } from '../data/units';
import { formatTroops } from '../utils/format';
import { BATTLE_ITEMS } from '../data/round16';
import { FactionEconomy, GameMode, General, ShopSlot } from '../types/game';

interface RecruitAndShopPanelProps {
  mode: GameMode;
  economy: FactionEconomy;
  allGenerals: General[];
  shopSlots: ShopSlot[];
  shopRefreshSec: number;
  gachaPity: number;
  shopSaleActive: boolean;
  onRecruitTroops: (unitId: string, amount: number) => void;
  onTrainUpgrade: (fromUnitId: string, toUnitId: string, amount: number) => void;
  onBuyGeneral: (slotIndex: number) => void;
  onRefreshShop: () => void;
  onGachaPull: () => void;
  onBuyEquipment: (eqId: string) => void;
  onBuyItem?: (itemId: string) => void; // 第十六輪消耗道具
  recruitCityName?: string; // 第五輪：招募地——選哪座城招募，兵就進駐哪座城守軍
}

export const RecruitAndShopPanel: React.FC<RecruitAndShopPanelProps> = ({
  mode,
  economy,
  allGenerals,
  shopSlots,
  shopRefreshSec,
  gachaPity,
  shopSaleActive,
  onRecruitTroops,
  onTrainUpgrade,
  onBuyGeneral,
  onRefreshShop,
  onGachaPull,
  onBuyEquipment,
  onBuyItem,
  recruitCityName,
}) => {
  const [subTab, setSubTab] = useState<'troops' | 'shop' | 'equip' | 'items'>('troops');
  const [tierFilter, setTierFilter] = useState<1 | 2 | 3>(1);

  const hasT3Rank = allGenerals.some(
    (g) => g.owned && g.faction === economy.faction && g.rank >= 1
  );

  // 訓練費 = 目標兵種造價 - 原兵種造價（與 UNIT_MAP 資料一致，不寫死數字）
  const trainCost = (fromId: string, toId: string) =>
    Math.max(0, (UNIT_MAP[toId]?.costGold || 0) - (UNIT_MAP[fromId]?.costGold || 0));

  const filteredUnits = UNIT_DEFINITIONS.filter((u) => {
    if (u.tier !== tierFilter) return false;
    if (mode === 'quick' && u.factionRestriction && u.factionRestriction !== economy.faction && u.factionRestriction !== 'nanman') {
      return false;
    }
    return true;
  });

  return (
    <div className="panel-stack">
      <div className="sub-tabs">
        <button className={subTab === 'troops' ? 'active' : ''} onClick={() => setSubTab('troops')}>
          兵營／兵力池
        </button>
        <button className={subTab === 'shop' ? 'active' : ''} onClick={() => setSubTab('shop')}>
          聚賢閣／點將台
        </button>
        <button className={subTab === 'equip' ? 'active' : ''} onClick={() => setSubTab('equip')}>
          神兵名馬庫
        </button>
        <button className={subTab === 'items' ? 'active' : ''} onClick={() => setSubTab('items')}>
          道具背包
        </button>
      </div>

      {subTab === 'troops' && (
        <>
          <div className="hint-text">
            📍 招募地：{recruitCityName ? `${recruitCityName}（兵直接進駐${recruitCityName}守軍，也進總兵力池）` : '⚠️ 目前選的不是自己的城，不能招募——請先到「據點／出征」點一座己方城'}。
          </div>
          <div className="btn-wrap">
            {([1, 2, 3] as const).map((t) => (
              <button
                key={t}
                className={`btn-mini ${tierFilter === t ? 'active' : ''}`}
                onClick={() => setTierFilter(t)}
              >
                T{t} 兵種
              </button>
            ))}
          </div>
          {tierFilter === 3 && !hasT3Rank && (
            <div className="hint-text">
              提示：快速模式需有武將達 Lv.10 突破「偏將軍」才可指揮 T3 特種兵（大亂鬥可直接招募）。
            </div>
          )}

          <div className="unit-list">
            {filteredUnits.map((u) => {
              const ownedCount = economy.troopPool[u.id] || 0;
              const locked = mode === 'quick' && u.tier === 3 && !hasT3Rank;
              return (
                <div key={u.id} className="unit-row">
                  <div className="unit-info">
                    <strong>
                      [T{u.tier}] {u.name}
                    </strong>{' '}
                    <span className="badge">庫存 {formatTroops(ownedCount)}</span>
                    <div className="unit-stats">
                      攻{u.atk} 防{u.def} 移{u.move} 程{u.rangeMin}-{u.rangeMax}｜造價 {u.costGold * 10}金/萬｜維護{' '}
                      {u.upkeepFood}糧/萬
                    </div>
                    <div className="hint-text">{u.traitDesc}</div>
                  </div>
                  <div className="unit-actions">
                    <button
                      className="btn-primary btn-sm"
                      disabled={!recruitCityName || locked || economy.gold < u.costGold * 10 || (mode === 'quick' && economy.actionPoints < 1)}
                      onClick={() => onRecruitTroops(u.id, 10000)}
                    >
                      徵 1萬 ({u.costGold * 10}金)
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="sub-box">
            <div className="sub-title">兵種訓練（花差價將 T1 升級為 T2，耗 1 政令）</div>
            <div className="btn-wrap">
              <button
                className="btn-mini"
                disabled={(economy.troopPool['t1_militia'] || 0) < 10000 || economy.gold < trainCost('t1_militia', 't2_heavy_spear') || (mode === 'quick' && economy.actionPoints < 1)}
                onClick={() => onTrainUpgrade('t1_militia', 't2_heavy_spear', 10000)}
              >
                民兵→重甲槍盾 ({trainCost('t1_militia', 't2_heavy_spear')}金)
              </button>
              <button
                className="btn-mini"
                disabled={(economy.troopPool['t1_light_cav'] || 0) < 10000 || economy.gold < trainCost('t1_light_cav', 't2_iron_cav') || (mode === 'quick' && economy.actionPoints < 1)}
                onClick={() => onTrainUpgrade('t1_light_cav', 't2_iron_cav', 10000)}
              >
                輕騎→重裝鐵騎 ({trainCost('t1_light_cav', 't2_iron_cav')}金)
              </button>
              <button
                className="btn-mini"
                disabled={(economy.troopPool['t1_short_bow'] || 0) < 10000 || economy.gold < trainCost('t1_short_bow', 't2_crossbow') || (mode === 'quick' && economy.actionPoints < 1)}
                onClick={() => onTrainUpgrade('t1_short_bow', 't2_crossbow', 10000)}
              >
                短弓→強弩兵 ({trainCost('t1_short_bow', 't2_crossbow')}金)
              </button>
            </div>
          </div>
        </>
      )}

      {subTab === 'shop' && (
        <>
          <div className="sub-box">
            <div className="row-between">
              <div className="sub-title">
                聚賢閣直購（{shopRefreshSec}s 後免費刷新）{shopSaleActive ? ' 🔥半價中' : ''}
              </div>
              <button
                className="btn-mini"
                disabled={economy.gold < 100}
                onClick={onRefreshShop}
              >
                手動刷新 (100金)
              </button>
            </div>
            <div className="shop-grid">
              {shopSlots.map((slot, idx) => {
                const g = allGenerals.find((x) => x.id === slot.generalId);
                if (!g) return null;
                const price = shopSaleActive ? Math.round(slot.price * 0.5) : slot.price;
                return (
                  <div key={idx} className="shop-card">
                    <strong>{g.name}</strong>
                    <div className="hint-text">
                      武{g.stats.wu} 統{g.stats.tong} 智{g.stats.zhi}
                    </div>
                    <button
                      className="btn-primary btn-sm"
                      disabled={slot.sold || economy.gold < price}
                      onClick={() => onBuyGeneral(idx)}
                    >
                      {slot.sold ? '已招募' : `${price} 金購買`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="sub-box">
            <div className="sub-title">點將台（抽卡招募｜每 10 抽保底五維≥90 頂級名將）</div>
            <div className="row-between">
              <span>目前保底進度：{gachaPity} / 10</span>
              <button
                className="btn-warning"
                disabled={economy.gold < (shopSaleActive ? 150 : 300)}
                onClick={onGachaPull}
              >
                抽將 1 次（{shopSaleActive ? 150 : 300} 金）
              </button>
            </div>
          </div>
        </>
      )}

      {subTab === 'items' && (
        <div className="unit-list">
          <div className="hint-text">開局配給回春草 3、壯行酒 2、清心丹 2；戰鬥中在「移動後選單／道具」使用，用掉本回合行動。</div>
          {BATTLE_ITEMS.map((item) => (
            <div key={item.id} className="unit-row">
              <div className="unit-info">
                <strong>{item.icon} {item.name}</strong> <span className="badge">背包 {economy.items?.[item.id] || 0} 個</span>
                <div className="hint-text">{item.desc}</div>
              </div>
              <button className="btn-primary btn-sm" disabled={economy.gold < item.price || !onBuyItem} onClick={() => onBuyItem?.(item.id)}>
                {item.price} 金買 1 個
              </button>
            </div>
          ))}
        </div>
      )}

      {subTab === 'equip' && (
        <div className="unit-list">
          {EQUIPMENT_LIST.map((eq) => (
            <div key={eq.id} className="unit-row">
              <div className="unit-info">
                <strong>
                  [{eq.slot === 'weapon' ? '神兵' : eq.slot === 'horse' ? '名馬' : eq.slot === 'treasure' ? '國寶' : '兵書'}]{' '}
                  {eq.name}
                </strong>
                <div className="hint-text">{eq.effectDesc}</div>
              </div>
              <button
                className="btn-primary btn-sm"
                disabled={economy.gold < eq.costGold}
                onClick={() => onBuyEquipment(eq.id)}
              >
                {eq.costGold} 金
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
