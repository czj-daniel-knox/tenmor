import React from 'react';
import { Avatar, DonutRing, Icon } from '../../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { ProviderQuotaSummary } from '../../types.ts';

function resetCountdown(ts?: number | string, compact = false): string {
  const num = Number(ts);
  if (!num) return '';
  const diffSec = Math.max(0, Math.floor(num - Date.now() / 1000));
  const clock = new Date(num * 1000).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (diffSec < 60) return compact ? '即将重置' : `即将重置（${clock}）`;
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const days = Math.floor(hrs / 24);
  const span = days >= 1 ? `${days}天${hrs % 24}时后重置` : hrs >= 1 ? `${hrs}时${mins}分后重置` : `${mins}分钟后重置`;
  return compact ? span : `${span} · ${clock}`;
}

function bucketLabels(x: { label?: string; minutes?: number }, cardName = '') {
  const win = x.minutes === 10080 ? '每周窗口' : x.minutes && x.minutes >= 60 ? `${x.minutes / 60} 小时窗口` : x.minutes ? `${x.minutes} 分钟窗口` : '';
  const raw = String(x.label || '').trim();
  const full = raw && !/^(codex|antigravity)$/i.test(raw)
    ? (win && !raw.includes('窗口') && !raw.includes('小时') && !raw.includes('周') ? `${raw} · ${win}` : raw)
    : (win || raw || cardName || '配额窗口');
  const short = full
    .replace(/Claude and GPT models/i, 'Claude / GPT')
    .replace(/Gemini Models/i, 'Gemini')
    .replace(/\s*·\s*5\s*小时窗口/, ' · 5h')
    .replace(/\s*·\s*每周窗口/, ' · 每周')
    .replace(/5\s*小时窗口/, '5 小时窗口');
  return { full, short };
}

function renderCosts(costs?: Record<string, number>, kind = 'api'): React.ReactNode {
  const entries = Object.entries(costs || {}).filter(([, v]) => v > 0);
  if (!entries.length) {
    return <span className="ledger-muted">{kind && kind !== 'api' ? '订阅制' : '未配置单价'}</span>;
  }
  return entries
    .map(([c, v]) => `${c === 'CNY' ? '¥' : c === 'USD' ? '$' : `${c} `}${v.toFixed(v < 0.0001 ? 8 : v < 0.01 ? 4 : 2)}`)
    .join(' + ');
}

export const UsageContent: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const tab = st.usageTab;
  const range = st.ledgerRange;
  const providers = st.usageDetail?.providers || [];
  const items = st.usage || [];
  const ledger = st.ledger;
  const curBucket = ledger?.totals?.[range] || { calls: 0, input: 0, output: 0, cached: 0, total: 0, costs: {} };

  const cards: ProviderQuotaSummary[] = providers.length
    ? providers
    : (() => {
        const grouped = new Map<string, any[]>();
        for (const x of items) {
          const k = x.provider || 'codex';
          const list = grouped.get(k) || [];
          list.push(x);
          grouped.set(k, list);
        }
        return [...grouped].map(([prov, buckets]) => ({
          provider: prov,
          name: prov === 'antigravity' ? 'Antigravity' : 'Codex',
          kind: prov as any,
          status: 'ok' as const,
          source: buckets[0]?.source || '',
          updatedAt: Date.now(),
          buckets,
        }));
      })();

  const subCards = cards.filter((c) => (c.buckets?.length || 0) > 0 || !!c.error);
  const balanceCards = cards.filter((c) => !(c.buckets?.length) && !c.error && (c.balance?.entries?.length || 0) > 0);
  const localOnlyCards = cards.filter((c) => !(c.buckets?.length) && !(c.balance?.entries?.length) && !c.error);

  const cacheRate = curBucket.input > 0 ? Math.round((curBucket.cached / curBucket.input) * 100) : 0;
  const connKindMap = new Map((ledger?.byConnection || []).map((c) => [c.connection_id, c.kind]));

  return (
    <div className="usage">
      <div className="usage-bar">
        <div className="usage-tabs">
          <button
            type="button"
            className={`usage-tab ${tab === 'quotas' ? 'on' : ''}`}
            data-a="usage-tab"
            data-v="quotas"
            onClick={() => store.setUsageTab('quotas')}
          >
            订阅额度总览
          </button>
          <button
            type="button"
            className={`usage-tab ${tab === 'ledger' ? 'on' : ''}`}
            data-a="usage-tab"
            data-v="ledger"
            onClick={() => store.setUsageTab('ledger')}
          >
            API 与 Token 消耗
          </button>
        </div>
        <span className="grow" />
        {tab === 'ledger' ? (
          <div className="ledger-ranges">
            {([['today', '今日'], ['week', '近 7 天'], ['month', '近 30 天'], ['all', '全部']] as const).map(([k, n]) => (
              <button
                key={k}
                type="button"
                className={`wb-chip ${range === k ? 'on' : ''}`}
                data-a="ledger-range"
                data-v={k}
                onClick={() => store.setLedgerRange(k).catch(store.fail)}
              >
                {n}
              </button>
            ))}
          </div>
        ) : st.usageLoading ? (
          <span className="usage-sync"><i className="led pulse" />同步中</span>
        ) : null}
      </div>

      {tab === 'quotas' ? (
        subCards.length || balanceCards.length || localOnlyCards.length ? (
          <>
            {subCards.length > 0 && (
              <div className={subCards.length === 1 ? 'quota-grid single' : 'quota-grid'}>
                {subCards.map((card) => {
                  const connObj = st.connections.find((c) => c.id === card.provider) || card;
                  return (
                    <div className="quota-card" key={card.provider}>
                      <div className="quota-card-head">
                        <Avatar agent={connObj} size={20} connections={st.connections} />
                        <strong className="clip">{card.name || card.provider}</strong>
                        <small className="clip">{card.source || ''}</small>
                      </div>
                      {card.buckets?.length > 0 && (
                        <div className="quota-ring-list">
                          {card.buckets.map((x, idx) => {
                            const used = Math.max(0, Math.min(100, Math.round(Number(x.used) || 0)));
                            const pct = Math.max(0, Math.min(100, 100 - used));
                            const { full, short } = bucketLabels(x, card.name || card.provider);
                            const pctCls = pct <= 10 ? 'danger' : pct <= 25 ? 'warn' : '';
                            const resetShort = resetCountdown(x.resets, true) || '实时配额';
                            const resetFull = resetCountdown(x.resets, false) || '实时配额';
                            return (
                              <div
                                className="quota-ring-item"
                                key={x.id || idx}
                                data-tip={full}
                                data-tip-sub={`剩余 ${pct}%（已用 ${used}%）· ${resetFull}`}
                              >
                                <div className="quota-ring-meta">
                                  <span className="quota-ring-tag">{short}</span>
                                  <span className="quota-ring-reset">{resetShort}</span>
                                </div>
                                <div className="quota-ring-stat">
                                  <span className={`quota-ring-pct ${pctCls}`}>剩余 {pct}%</span>
                                  <DonutRing left={pct} size={26} />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {card.balance?.entries?.length ? (
                        <div className="quota-bar-row">
                          <div className="quota-bar-top">
                            <span>账户余额</span>
                            <strong>
                              {card.balance.entries.map((e) => `${e.currency} ${Number(e.total || 0).toFixed(2)}`).join(' · ')}
                            </strong>
                          </div>
                        </div>
                      ) : null}
                      {card.error && <div className="quota-err">{card.error}</div>}
                    </div>
                  );
                })}
              </div>
            )}

            {balanceCards.length > 0 && (
              <div className="quota-balance-list">
                {balanceCards.map((card) => {
                  const connObj = st.connections.find((c) => c.id === card.provider) || card;
                  const balText = (card.balance?.entries || []).map((e) => `${e.currency} ${Number(e.total || 0).toFixed(2)}`).join(' · ');
                  return (
                    <div className="quota-card quota-balance-bar" key={card.provider}>
                      <Avatar agent={connObj} size={20} connections={st.connections} />
                      <div className="grow clip">
                        <strong>{card.name || card.provider}</strong>
                        <small>{card.source || '账户余额'}</small>
                      </div>
                      <strong className="quota-balance-val">{balText}</strong>
                    </div>
                  );
                })}
              </div>
            )}

            {localOnlyCards.length > 0 && (
              <div className="quota-local-strip">
                <small>无远端订阅额度</small>
                {localOnlyCards.map((c) => {
                  const connObj = st.connections.find((x) => x.id === c.provider) || c;
                  return (
                    <span
                      key={c.provider}
                      className="quota-local-pill"
                      data-tip={c.name || c.provider}
                      data-tip-sub={c.note || '无远端订阅额度查询，Token 消耗见「API 与 Token 消耗」'}
                    >
                      <Avatar agent={connObj} size={15} connections={st.connections} />
                      <span>{c.name || c.provider}</span>
                    </span>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <div className="ledger-empty">
            <Icon name={st.usageLoading ? 'LoaderCircle' : 'Activity'} size={20} className={st.usageLoading ? 'spin' : ''} />
            <span>{st.usageLoading ? '正在获取实时额度…' : '暂无可展示的订阅额度'}</span>
          </div>
        )
      ) : (
        <>
          <div className="ledger-kpis">
            <div className="ledger-kpi">
              <small>调用次数</small>
              <strong>{curBucket.calls.toLocaleString()}</strong>
            </div>
            <div className="ledger-kpi">
              <small>Token 总量</small>
              <strong>{curBucket.total.toLocaleString()}</strong>
              {curBucket.total > 0 && <span className="kpi-sub">缓存命中 {cacheRate}%</span>}
            </div>
            <div className="ledger-kpi">
              <small>API 估算费用</small>
              <strong>{renderCosts(curBucket.costs, 'api')}</strong>
            </div>
          </div>

          {ledger?.byConnection?.length ? (
            <div className="ledger-section">
              <h4>按服务汇总</h4>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>服务</th>
                    <th className="num">调用</th>
                    <th className="num">输入 / 缓存</th>
                    <th className="num">输出</th>
                    <th className="num">估算费用</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.byConnection.map((r) => (
                    <tr key={r.connection_id}>
                      <td>{r.name}</td>
                      <td className="num">{r.calls}</td>
                      <td className="num">{r.input.toLocaleString()} / {r.cached.toLocaleString()}</td>
                      <td className="num">{r.output.toLocaleString()}</td>
                      <td className="num">{renderCosts(r.costs, r.kind)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="ledger-empty">
              <Icon name="Activity" size={18} />
              <span>所选时段暂无调用记录</span>
            </div>
          )}

          {ledger?.byModel?.length ? (
            <div className="ledger-section">
              <h4>按模型明细</h4>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>模型</th>
                    <th>来源</th>
                    <th className="num">总 Token</th>
                    <th className="num">估算费用</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.byModel.slice(0, 12).map((r) => (
                    <tr key={`${r.connection_id}:${r.model}`}>
                      <td>{r.model}</td>
                      <td>{r.connection_name}</td>
                      <td className="num">{r.total.toLocaleString()}</td>
                      <td className="num">{renderCosts(r.costs, connKindMap.get(r.connection_id) || 'api')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
};
