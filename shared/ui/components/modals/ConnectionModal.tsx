import React, { useEffect, useRef, useState } from 'react';
import { Avatar, Icon } from '../../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { Connection, DiscoverAgentItem } from '../../types.ts';

export const ConnectionModal: React.FC<{ store: StudioStore; connection: Connection | null; connKind: string }> = ({
  store,
  connection: c,
  connKind,
}) => {
  const st = useStoreState(store);
  const api = connKind === 'api' || connKind === 'local';
  const editing = !!c?.id;
  const choices: Array<[string, string]> =
    c?.kind === 'codex'
      ? [['auto', '自动'], ['codex', 'App Server'], ['cli', 'CLI']]
      : c?.kind === 'antigravity'
        ? [['auto', '优先使用 ACP'], ['acp', '仅使用 ACP'], ['desktop', '旧版桌面接口']]
        : [];

  const [name, setName] = useState(c?.name || '');
  const [url, setUrl] = useState(c?.url || (connKind === 'local' ? 'http://127.0.0.1:11434/v1' : ''));
  const [secret, setSecret] = useState('');
  const [priceIn, setPriceIn] = useState(c?.pricing?.inputPer1M != null ? String(c.pricing.inputPer1M) : '');
  const [priceOut, setPriceOut] = useState(c?.pricing?.outputPer1M != null ? String(c.pricing.outputPer1M) : '');
  const [priceCache, setPriceCache] = useState(c?.pricing?.cachePer1M != null ? String(c.pricing.cachePer1M) : '');
  const [priceCur, setPriceCur] = useState(c?.pricing?.currency || 'CNY');
  const [exe, setExe] = useState(c?.executable || '');
  const [args, setArgs] = useState((c?.args || []).join('\n'));
  const [electronNode, setElectronNode] = useState((c as any)?.env?.ELECTRON_RUN_AS_NODE === '1');
  const [transport, setTransport] = useState<string>(c?.transport || 'auto');
  const [discoverQ, setDiscoverQ] = useState('');
  const [manualOpen, setManualOpen] = useState(editing);
  const exeRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!api && !editing && connKind === 'acp') {
      const timer = window.setTimeout(() => {
        store.runDiscover({ query: discoverQ.trim() }).catch(store.fail);
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [discoverQ, api, editing, connKind, store]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const env = electronNode ? { ELECTRON_RUN_AS_NODE: '1' } : {};
    const pricing = api
      ? priceIn || priceOut
        ? {
            inputPer1M: Number(priceIn || 0),
            outputPer1M: Number(priceOut || 0),
            ...(priceCache !== '' ? { cachePer1M: Number(priceCache) } : {}),
            currency: priceCur || 'CNY',
          }
        : null
      : undefined;
    const payload: Record<string, any> = {
      id: c?.id || undefined,
      kind: api ? 'api' : connKind,
      name,
      url,
      secret,
      ...(pricing !== undefined ? { pricing } : {}),
      executable: exe,
      args: args.split('\n').map((s) => s.trim()).filter(Boolean),
      ...(connKind === 'acp' ? { env } : {}),
      transport: choices.length ? transport : undefined,
    };
    await store.api('connection.save', { connection: payload });
    store.closeModal();
    await store.reload();
    store.openSettings('connections');
    store.notice('连接已保存');
  };

  const connectDiscovered = async (item: DiscoverAgentItem) => {
    if (!item.executable) { store.notice('未找到该 Agent 的可执行程序'); return; }
    const saved = await store.api('connection.save', {
      connection: { kind: 'acp', name: item.name, executable: item.executable, args: item.args || [], env: item.env || {} },
    });
    store.closeModal();
    await store.reload();
    store.openSettings('connections');
    store.notice(`已添加 ${item.name}，正在检测连接与模型…`);
    await store.refreshConnection(saved.id);
  };

  const fillDiscovered = (item: DiscoverAgentItem) => {
    setManualOpen(true);
    setName(item.name || '');
    setExe(item.executable || '');
    setArgs((item.args || []).join('\n'));
    setElectronNode(item.env?.ELECTRON_RUN_AS_NODE === '1');
    setTimeout(() => exeRef.current?.focus(), 20);
    store.notice(`已填入 ${item.name} 模板，请选择或粘贴本机 .exe 路径`);
  };

  const renderDiscoverCard = (item: DiscoverAgentItem) => (
    <div className={`disc-card ${item.detected && item.supported ? 'hit' : ''}`} key={item.id}>
      <div className="disc-head">
        <Avatar agent={item} size={20} connections={st.connections} />
        <strong>{item.name}</strong>
        <span className="disc-proto">{item.protocol || 'ACP'}</span>
        {item.detected ? (
          item.supported ? <span className="disc-tag ok">本机已发现</span> : <span className="disc-tag warn">无 ACP 入口</span>
        ) : (
          <span className="disc-tag">未安装</span>
        )}
        <span className="grow" />
        {item.alreadyAdded ? (
          <button
            type="button"
            className="outline compact"
            data-a="manage-conn"
            data-v={item.connectionId}
            onClick={() => {
              const target = st.connections.find((x) => x.id === item.connectionId);
              if (target) store.openExtraModal({ kind: 'conn', connection: target, connKind: target.kind });
            }}
          >
            管理连接
          </button>
        ) : item.connectionDisabled && item.builtinId ? (
          <button
            type="button"
            className="primary compact"
            data-a="restore-conn"
            data-v={item.builtinId}
            onClick={() =>
              store.api('connection.save', { connection: { id: item.builtinId, disabled: false } })
                .then(() => { store.closeModal(); return store.reload(); })
                .catch(store.fail)
            }
          >
            恢复内置
          </button>
        ) : item.detected && item.supported && item.kind === 'acp' ? (
          <button type="button" className="primary compact" data-a="discover-connect" data-v={item.id} onClick={() => connectDiscovered(item).catch(store.fail)}>
            一键连接
          </button>
        ) : item.kind === 'unsupported' ? (
          <button type="button" className="outline compact" data-a="add-conn" data-v="api" onClick={() => store.openExtraModal({ kind: 'conn', connection: null, connKind: 'api' })}>
            改用 API
          </button>
        ) : item.kind === 'acp' ? (
          <button type="button" className="outline compact" data-a="discover-fill" data-v={item.id} onClick={() => fillDiscovered(item)}>
            填入模板
          </button>
        ) : null}
      </div>
      <p className="disc-desc">{item.summary || ''}</p>
      {item.location ? (
        <small className="disc-loc clip" data-tip={item.location}>
          <Icon name="Folder" size={12} /> {item.location}
        </small>
      ) : item.installHint ? (
        <small className="disc-loc">{item.installHint}</small>
      ) : null}
    </div>
  );

  const detected = st.discoverItems.filter((x) => x.detected);
  const catalog = st.discoverItems.filter((x) => !x.detected);

  const manualFields = !api && !c?.builtin && (
    <>
      <label>
        连接名称
        <input id="connection-name" autoComplete="off" placeholder="本地 Agent 名称" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        ACP 程序
        <div className="exe-pick-row">
          <input id="connection-exe" ref={exeRef} autoComplete="off" placeholder="本机可执行程序的完整路径 (.exe)" value={exe} onChange={(e) => setExe(e.target.value)} />
          <button
            type="button"
            className="outline compact with-label"
            data-a="pick-conn-exe"
            onClick={() =>
              store.pickLocalFiles({ multi: false, title: '选择本地 Agent 可执行程序 (.exe)' })
                .then((files) => files[0] && setExe(files[0]))
                .catch(store.fail)
            }
          >
            <Icon name="FolderOpen" size={16} />
            <span>浏览…</span>
          </button>
        </div>
      </label>
      <label>
        启动参数
        <textarea id="connection-args" placeholder="每行一个参数" value={args} onChange={(e) => setArgs(e.target.value)} />
      </label>
      <label className="radio">
        <input type="checkbox" id="connection-electron-node" checked={electronNode} onChange={(e) => setElectronNode(e.target.checked)} /> 以 Node 模式启动 Electron 应用（<code>ELECTRON_RUN_AS_NODE=1</code>）
      </label>
      <p className="hint">只连接你信任的本机程序，它会以当前 Windows 用户身份运行。</p>
    </>
  );

  return (
    <form id="connection-form" data-kind={api ? 'api' : connKind} data-id={c?.id || ''} onSubmit={(e) => handleSubmit(e).catch(store.fail)}>
      {!api && !editing && connKind === 'acp' && (
        <div className="discover-box">
          <div className="search-box">
            <Icon name="Search" size={16} />
            <input
              id="agent-discover-q"
              autoComplete="off"
              placeholder="输入名字自动匹配本机 Agent / Harness（如 DeepSeek、Claude、Gemini…）"
              aria-label="搜索本地 Agent"
              value={discoverQ}
              onChange={(e) => setDiscoverQ(e.target.value)}
              autoFocus
            />
            <button
              type="button"
              className="tiny icon-btn"
              data-a="discover-rescan"
              data-tip="重新扫描本机"
              onClick={() => store.runDiscover({ query: discoverQ.trim(), force: true }).catch(store.fail)}
            >
              <Icon name="RefreshCw" size={14} />
            </button>
          </div>
          <div className="disc-bar">
            <small className="muted">自动检索本机安装与常见目录，无需手填路径与启动参数</small>
            <button
              type="button"
              className="compact with-label"
              data-a="discover-registry"
              onClick={() => {
                store.notice('正在加载官方 ACP 目录…');
                store.runDiscover({ query: discoverQ.trim(), includeRegistry: true }).catch(store.fail);
              }}
            >
              <Icon name="Globe" size={13} />
              <span>加载官方目录</span>
            </button>
          </div>
          <div id="agent-discover-list" className="disc-list scroll">
            {st.discoverError ? (
              <div className="notice">{st.discoverError}</div>
            ) : st.discoverLoading ? (
              <p className="hint" style={{ padding: '16px 4px' }}>正在扫描本机已安装的 Agent 与 Harness…</p>
            ) : !st.discoverItems.length ? (
              <p className="hint" style={{ padding: '14px 4px' }}>未匹配到已知 Agent，可展开下方「手动配置」直接选择本机可执行程序。</p>
            ) : (
              <>
                {detected.length > 0 && <><div className="disc-group">本机已发现</div>{detected.map(renderDiscoverCard)}</>}
                {catalog.length > 0 && <><div className="disc-group">更多兼容 Agent / Harness</div>{catalog.map(renderDiscoverCard)}</>}
              </>
            )}
          </div>
        </div>
      )}

      {api ? (
        <>
          <label>
            连接名称
            <input id="connection-name" autoComplete="off" placeholder="服务名称" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </label>
          <label>
            服务地址
            <input id="connection-url" type="url" placeholder="https://example.com/v1" value={url} readOnly={editing} onChange={(e) => setUrl(e.target.value)} />
          </label>
          <label>
            API 密钥
            <input
              id="connection-key"
              type="password"
              autoComplete="new-password"
              placeholder={c?.hasKey ? '••••••••  留空保留原密钥' : '本地服务可留空'}
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
          </label>
          <div className="pricing-grid">
            <label>
              输入单价 / 百万 Token
              <input id="connection-price-in" type="number" step="0.01" min={0} placeholder="可选，如 2.0" value={priceIn} onChange={(e) => setPriceIn(e.target.value)} />
            </label>
            <label>
              输出单价 / 百万 Token
              <input id="connection-price-out" type="number" step="0.01" min={0} placeholder="可选，如 8.0" value={priceOut} onChange={(e) => setPriceOut(e.target.value)} />
            </label>
            <label>
              缓存单价 / 百万 Token
              <input id="connection-price-cache" type="number" step="0.01" min={0} placeholder="可选，默认同输入" value={priceCache} onChange={(e) => setPriceCache(e.target.value)} />
            </label>
            <label>
              计价币种
              <div className="seg-switch">
                <button type="button" className={priceCur === 'CNY' ? 'on' : ''} data-a="conn-price-cur" data-v="CNY" onClick={() => setPriceCur('CNY')}>
                  CNY ¥
                </button>
                <button type="button" className={priceCur === 'USD' ? 'on' : ''} data-a="conn-price-cur" data-v="USD" onClick={() => setPriceCur('USD')}>
                  USD $
                </button>
              </div>
            </label>
          </div>
          <p className="hint">密钥保存在 Windows 凭据管理器。</p>
        </>
      ) : !c?.builtin ? (
        editing ? (
          manualFields
        ) : (
          <details id="manual-acp-box" className="manual-acp" open={manualOpen} onToggle={(e) => setManualOpen(e.currentTarget.open)}>
            <summary>高级：手动填写程序路径与参数</summary>
            <div className="manual-acp-body">
              {manualFields}
              <div className="buttons">
                <button className="primary" type="submit">保存连接</button>
              </div>
            </div>
          </details>
        )
      ) : null}

      {choices.length > 0 && (
        <>
          <h4>新建底层会话时使用</h4>
          {choices.map(([v, n]) => (
            <label className="radio" key={v}>
              <input type="radio" name="transport" value={v} checked={transport === v} onChange={() => setTransport(v)} /> {n}
            </label>
          ))}
        </>
      )}

      {c?.id === 'antigravity' && (
        <button type="button" className="compact with-label" data-a="login" onClick={() => store.api('login').catch(store.fail)}>
          <Icon name="ExternalLink" size={16} />
          <span>登录官方 CLI</span>
        </button>
      )}

      {c?.id === 'pi' && <p>使用本机安装的 Pi RPC。模型及登录状态由 Pi 管理。</p>}

      {(api || editing || c?.builtin) && (
        <div className="buttons">
          {editing && c && (
            <button
              type="button"
              className="danger compact with-label"
              data-a="remove-conn"
              data-v={c.id}
              onClick={() =>
                store.confirm('移除连接', 'API 密钥将从系统凭据中删除。历史会话仍可查看。', '确认移除', async () => {
                  await store.api('connection.remove', { connection_id: c.id });
                  await store.reload();
                  store.openSettings('connections');
                })
              }
            >
              <Icon name="Trash2" size={16} />
              <span>{c.builtin ? '停用' : '移除'}</span>
            </button>
          )}
          <button className="primary" type="submit">保存连接</button>
        </div>
      )}
    </form>
  );
};
