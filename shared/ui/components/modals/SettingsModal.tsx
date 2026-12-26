import React from 'react';
import { approvals, modes, strategies } from '../../../policy.mjs';
import { APP_VERSION } from '../../../version.mjs';
import { formatBytes, modelFull } from '../../lib/helpers.ts';
import { AppBrandIcon, Avatar, BrandLogo, DuotoneIcon, EmptyMini, Icon } from '../../lib/icons.tsx';
import { UsageNote } from '../../lib/policy-ui.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { Connection } from '../../types.ts';
import { UsageContent } from './UsageModal.tsx';

export const SETTINGS_NAV: Array<[string, string, string]> = [
  ['general', 'SlidersHorizontal', '通用'],
  ['appearance', 'Paintbrush', '外观'],
  ['connections', 'Plug', 'Agent 与模型'],
  ['playbooks', 'BookOpen', '协作剧本'],
  ['tools', 'Laptop', '本地工具'],
  ['permissions', 'ShieldCheck', '工作区与权限'],
  ['usage', 'Activity', '用量与额度'],
  ['storage', 'HardDrive', '存储与缓存'],
  ['keys', 'Keyboard', '快捷键'],
  ['about', 'Info', '关于'],
];

const CAT_NAMES: Record<string, string> = { research: '调研', media: '音视频', document: '文档', code: '开发', custom: '自定义' };

const stateLabel = (c: Connection) =>
  c.disabled
    ? '已停用'
    : ({ ready: '已连接', unknown: '待检测', detected: '已发现', missing: '未安装', error: '连接失败', login: '需登录' }[c.status] || '待配置');

const SettingRow: React.FC<{ title: string; hint?: string; control: React.ReactNode }> = ({ title, hint, control }) => (
  <div className="setting">
    <div className="grow">
      <b>{title}</b>
      {hint && <small>{hint}</small>}
    </div>
    {control}
  </div>
);

const ToggleSwitch: React.FC<{ checked: boolean; field: string; onToggle: () => void }> = ({ checked, field, onToggle }) => (
  <button
    type="button"
    className="switch"
    role="switch"
    aria-checked={checked}
    data-a="switch"
    data-v={field}
    onClick={onToggle}
  >
    <i />
  </button>
);

export const SettingsModal: React.FC<{ store: StudioStore; activeTab: string }> = ({ store, activeTab }) => {
  const st = useStoreState(store);
  const cfg = st.config;
  const activeNav = SETTINGS_NAV.find(([id]) => id === activeTab) || SETTINGS_NAV[0];

  const renderConnection = (c: Connection) => (
    <div className="connection" key={c.id}>
      <div className="connection-head">
        <Avatar agent={c} size={29} connections={st.connections} />
        <div className="grow clip">
          <strong>{c.name}</strong>
          <small className="clip">
            {c.kind === 'api' ? c.url : c.source || '本地 Agent'}
            {c.hasKey ? ' · ••••••••' : ''}
          </small>
        </div>
        <small className={`conn-state ${!c.disabled && c.status === 'ready' ? 'ready' : ''}`}>{stateLabel(c)}</small>
        {!c.disabled && (
          <button
            type="button"
            className={`icon-btn ${st.refreshingConnId === c.id ? 'spin' : ''}`}
            data-a="refresh-model"
            data-v={c.id}
            data-tip="检测连接并刷新模型"
            onClick={() => store.refreshConnection(c.id).catch(store.fail)}
          >
            <Icon name="RefreshCw" size={16} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          data-a={c.disabled ? 'restore-conn' : 'manage-conn'}
          data-v={c.id}
          data-tip={c.disabled ? '恢复连接' : '管理连接'}
          onClick={() => {
            if (c.disabled) {
              store.api('connection.save', { connection: { id: c.id, disabled: false } }).then(() => store.reload()).catch(store.fail);
            } else {
              store.openExtraModal({ kind: 'conn', connection: c, connKind: c.kind });
            }
          }}
        >
          <Icon name={c.disabled ? 'Plug' : 'SlidersHorizontal'} size={16} />
        </button>
      </div>
      {!c.disabled && (
        <>
          <div className="conn-detail">
            {c.models?.length > 0 && (
              <button
                type="button"
                className="compact with-label"
                data-a="default-model"
                data-v={c.id}
                data-tip="默认模型"
                onClick={(e) =>
                  store.openModelPopover(
                    e.currentTarget,
                    { model: c.defaultModel, effort: c.defaultEffort },
                    c,
                    true,
                    `default-model:${c.id}`,
                  ).catch(store.fail)
                }
              >
                <span>{modelFull({ model: c.defaultModel, effort: c.defaultEffort }, c)}  ﹀</span>
              </button>
            )}
            <small>{c.models?.length || 0} 个模型</small>
            {c.id === 'antigravity' && c.status !== 'ready' && (
              <button
                type="button"
                className="compact with-label"
                data-a="login"
                onClick={() => store.api('login').catch(store.fail)}
              >
                <Icon name="ExternalLink" size={16} />
                <span>登录 CLI</span>
              </button>
            )}
            {c.desktopReady && <small>桌面桥已连接</small>}
          </div>
          {c.error && <div className="notice">{c.error}</div>}
        </>
      )}
    </div>
  );

  const renderContent = (): React.ReactNode => {
    switch (activeNav[0]) {
      case 'general': {
        const leadConn = st.connections.find((c) => c.id === cfg.lead_provider);
        return (
          <>
            <div className="settings-group">
              <SettingRow
                title="新会话主 Agent"
                control={
                  <button
                    type="button"
                    className="pill-select-btn"
                    data-a="default-lead"
                    onClick={(e) => store.openMenuPopover('default-lead', e.currentTarget, {}, { triggerKey: 'default-lead:' })}
                  >
                    {leadConn && <Avatar agent={leadConn} size={15} connections={st.connections} />}
                    <span className="clip">{leadConn?.name || '选择成员'}</span>
                    <Icon name="ChevronDown" size={12} />
                  </button>
                }
              />
              <SettingRow
                title="回车发送"
                hint="Shift + Enter 换行"
                control={<ToggleSwitch checked={!!cfg.enter_send} field="enter_send" onToggle={() => store.saveConfig({ enter_send: !cfg.enter_send }).catch(store.fail)} />}
              />
              <SettingRow
                title="保存草稿"
                control={<ToggleSwitch checked={!!cfg.save_drafts} field="save_drafts" onToggle={() => store.saveConfig({ save_drafts: !cfg.save_drafts }).catch(store.fail)} />}
              />
              <SettingRow
                title="自动展开活动"
                hint="宽屏协作时自动打开右侧栏"
                control={<ToggleSwitch checked={!!cfg.show_activity} field="show_activity" onToggle={() => store.saveConfig({ show_activity: !cfg.show_activity }).catch(store.fail)} />}
              />
              <SettingRow
                title="已归档会话"
                control={
                  <button type="button" className="outline with-label" data-a="search" data-v="archive" onClick={() => store.openModal({ kind: 'search', filter: 'archive' })}>
                    <Icon name="Archive" size={16} />
                    <span>查看</span>
                  </button>
                }
              />
            </div>
            <div className="settings-sec-head"><h4>默认协作方式</h4></div>
            <div className="settings-group">
              {(strategies as Array<[string, string, string]>).map(([v, n, d]) => {
                const on = (cfg.strategy || 'auto') === v;
                return (
                  <SettingRow
                    key={v}
                    title={n}
                    hint={d}
                    control={
                      <button
                        type="button"
                        className={`icon-btn ${on ? 'accent' : ''}`}
                        data-a="default-strategy"
                        data-v={v}
                        data-tip={n}
                        onClick={() => store.saveConfig({ strategy: v }).catch(store.fail)}
                      >
                        <Icon name={on ? 'CircleCheck' : 'Network'} size={16} />
                      </button>
                    }
                  />
                );
              })}
            </div>
          </>
        );
      }

      case 'appearance':
        return (
          <>
            <div className="settings-sec-head"><h4>主题</h4></div>
            <div className="themes">
              {([['light', 'Sun', '浅色'], ['dark', 'Moon', '深色'], ['system', 'Monitor', '跟随系统']] as const).map(([id, icon, lbl]) => (
                <button
                  key={id}
                  type="button"
                  className={`theme-swatch ${id} ${cfg.theme === id ? 'on' : ''}`}
                  data-a={`theme-${id}`}
                  onClick={() => store.saveConfig({ theme: id }).catch(store.fail)}
                >
                  <div className="sample"><div /><span /><b /></div>
                  <span>
                    <Icon name={icon} size={16} /> {lbl} {cfg.theme === id && <Icon name="Check" size={16} className="accent" />}
                  </span>
                </button>
              ))}
            </div>
            <div className="settings-sec-head"><h4>强调色</h4></div>
            <div className="accent-swatches">
              {([
                ['blue', '极昼蓝', '#2563eb'],
                ['indigo', '榫卯靛紫', '#5e6ad2'],
                ['emerald', '松烟青绿', '#158063'],
                ['amber', '暖曜琥珀', '#c26d18'],
              ] as const).map(([id, lbl, color]) => (
                <button
                  key={id}
                  type="button"
                  className={`accent-pill${st.accent === id ? ' on' : ''}`}
                  data-a={`accent-${id}`}
                  onClick={() => store.setAccent(id)}
                >
                  <i style={{ background: color }} />
                  <span>{lbl}</span>
                </button>
              ))}
            </div>
            <div className="settings-group">
              <SettingRow
                title="减少动态效果"
                control={<ToggleSwitch checked={!!cfg.reduce_motion} field="reduce_motion" onToggle={() => store.saveConfig({ reduce_motion: !cfg.reduce_motion }).catch(store.fail)} />}
              />
              <SettingRow
                title="侧栏宽度"
                hint="恢复默认布局比例"
                control={
                  <button type="button" className="outline with-label" data-a="restore-width" onClick={store.restoreWidths}>
                    <Icon name="RotateCcw" size={16} />
                    <span>恢复默认</span>
                  </button>
                }
              />
            </div>
          </>
        );

      case 'connections': {
        const localConns = st.connections.filter((c) => c.kind !== 'api');
        const apiConns = st.connections.filter((c) => c.kind === 'api');
        return (
          <>
            <div className="settings-sec-head">
              <h4>本地 Agent</h4>
              <button
                type="button"
                className="compact with-label"
                data-a="add-conn"
                data-v="acp"
                onClick={() => {
                  store.setState({ discoverWithRegistry: false });
                  store.openExtraModal({ kind: 'conn', connection: null, connKind: 'acp' });
                  store.runDiscover({ query: '' }).catch(store.fail);
                }}
              >
                <Icon name="Search" size={16} />
                <span>搜索 / 添加</span>
              </button>
            </div>
            {localConns.map(renderConnection)}
            <div className="settings-sec-head">
              <h4>模型 API 服务</h4>
              <div className="inline">
                <button
                  type="button"
                  className="compact with-label"
                  data-a="add-conn"
                  data-v="local"
                  onClick={() => store.openExtraModal({ kind: 'conn', connection: null, connKind: 'local' })}
                >
                  <Icon name="Laptop" size={16} />
                  <span>本地服务</span>
                </button>
                <button
                  type="button"
                  className="compact with-label"
                  data-a="add-conn"
                  data-v="api"
                  onClick={() => store.openExtraModal({ kind: 'conn', connection: null, connKind: 'api' })}
                >
                  <Icon name="Plus" size={16} />
                  <span>添加服务</span>
                </button>
              </div>
            </div>
            {apiConns.length > 0 ? apiConns.map(renderConnection) : <p className="hint">暂无 API 服务，点击右上角添加</p>}
          </>
        );
      }

      case 'playbooks': {
        const list = st.playbooks || [];
        const hasHiddenOrMod = list.filter((x) => x.builtin && !x.modified).length < 4;
        return (
          <>
            <div className="settings-sec-head">
              <h4>全部剧本 ({list.length})</h4>
              <div className="inline">
                {hasHiddenOrMod && (
                  <button type="button" className="compact with-label" data-a="pb-restore" onClick={() => store.restorePlaybooks().catch(store.fail)}>
                    <Icon name="RotateCcw" size={13} />
                    <span>恢复默认</span>
                  </button>
                )}
                <button type="button" className="primary compact with-label" data-a="pb-new" onClick={() => store.openPlaybookEditor(null)}>
                  <Icon name="Plus" size={13} />
                  <span>新建剧本</span>
                </button>
              </div>
            </div>
            {list.length > 0 ? (
              list.map((pb) => (
                <div className="pb-card" key={pb.id}>
                  <div className="pb-card-head">
                    <strong>{pb.name}</strong>
                    <span className={`pb-tag ${pb.builtin && !pb.modified ? '' : 'custom'}`}>
                      {pb.builtin && !pb.modified ? (CAT_NAMES[pb.category] || '内置') : '自定义'}
                    </span>
                    <span className="grow" />
                    <button type="button" className="tiny icon-btn" data-a="pb-edit" data-v={pb.id} data-tip="编辑剧本" onClick={() => store.openPlaybookEditor(pb)}>
                      <Icon name="Pencil" size={13} />
                    </button>
                    <button type="button" className="tiny icon-btn" data-a="pb-del" data-v={pb.id} data-tip="删除剧本" onClick={() => store.deletePlaybook(pb.id).catch(store.fail)}>
                      <Icon name="Trash2" size={13} />
                    </button>
                  </div>
                  {pb.description && !pb.description.includes('→') && <p>{pb.description}</p>}
                  <div className="pb-steps-mini">
                    {(pb.steps || []).map((step, idx) => <span key={idx}>{idx + 1}. {step.title}</span>)}
                  </div>
                </div>
              ))
            ) : (
              <EmptyMini icon="BookOpen" title="暂无协作剧本" note="点击右上角新建，或恢复默认剧本" />
            )}
          </>
        );
      }

      case 'tools': {
        const tc = st.localTools || { apps: [], rules: [] };
        const apps = tc.apps || [];
        const appOf = (id: string) => apps.find((a) => a.id === id) || { id: 'system', name: '系统默认关联程序' };
        return (
          <>
            <div className="settings-sec-head"><h4>文件打开方式</h4></div>
            <div className="settings-group">
              {(tc.rules || []).map((r) => {
                const cur = appOf(r.preferredAppId);
                return (
                  <div className="tool-rule-row" key={r.id}>
                    <div className="grow">
                      <b>{r.label}</b>
                      <small>
                        {r.extensions.slice(0, 8).join(' ')}
                        {r.extensions.length > 8 ? ' …' : ''}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="pill-select-btn"
                      data-a="tool-rule-menu"
                      data-v={r.id}
                      data-tool-rule={r.id}
                      data-value={r.preferredAppId}
                      aria-label={`${r.label}打开程序`}
                      onClick={(e) => store.openMenuPopover('tool-rule', e.currentTarget, { ruleId: r.id }, { triggerKey: `tool-rule:${r.id}` })}
                    >
                      <AppBrandIcon appId={cur.id} size={14} />
                      <span className="clip">{cur.name}</span>
                      <Icon name="ChevronDown" size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="settings-sec-head">
              <h4>已探测与自定义应用</h4>
              <button type="button" className="compact with-label" data-a="tool-add" onClick={() => store.openExtraModal({ kind: 'tool-add' })}>
                <Icon name="Plus" size={16} />
                <span>添加应用</span>
              </button>
            </div>
            <div className="settings-group">
              {apps
                .filter((a) => a.id !== 'system')
                .map((a) => (
                  <SettingRow
                    key={a.id}
                    title={a.name + (a.detected ? ' · 已就绪' : ' · 未安装')}
                    hint={a.executable || '未检测到安装路径'}
                    control={
                      !a.builtin ? (
                        <button
                          type="button"
                          className="tiny icon-btn"
                          data-a="tool-del"
                          data-v={a.id}
                          data-tip="移除应用"
                          onClick={() =>
                            store.api('tools.save', { removeAppId: a.id })
                              .then((next) => { store.setState({ localTools: next }); store.notice('已移除自定义应用'); })
                              .catch(store.fail)
                          }
                        >
                          <Icon name="Trash2" size={16} />
                        </button>
                      ) : null
                    }
                  />
                ))}
            </div>
          </>
        );
      }

      case 'permissions': {
        const apShort: Record<string, [string, string]> = {
          ask: ['请求批准', '写入或执行命令前先确认'],
          'auto-edit': ['常规自主', '工作区内自动放行，越界仍询问'],
          'full-auto': ['完全自主', '全程自动执行，不再逐次确认'],
        };
        return (
          <>
            <div className="settings-group">
              <SettingRow
                title="默认工作区"
                hint={cfg.default_workspace}
                control={
                  <button
                    type="button"
                    className="outline with-label"
                    data-a="default-dir"
                    onClick={() =>
                      store.api('pick').then((picked) => picked?.path && store.saveConfig({ default_workspace: picked.path })).catch(store.fail)
                    }
                  >
                    <Icon name="FolderOpen" size={16} />
                    <span>更改</span>
                  </button>
                }
              />
            </div>
            <div className="settings-sec-head"><h4>默认工作区模式</h4></div>
            <div className="settings-group">
              {(modes as Array<[string, string, string]>).map(([v, n, d]) => {
                const on = cfg.permission_mode === v;
                return (
                  <SettingRow
                    key={v}
                    title={n}
                    hint={d}
                    control={
                      <button
                        type="button"
                        className={`icon-btn ${on ? 'accent' : ''}`}
                        data-a="default-permission"
                        data-v={v}
                        onClick={() => store.saveConfig({ permission_mode: v }).catch(store.fail)}
                      >
                        <Icon name={on ? 'CircleCheck' : 'Shield'} size={16} />
                      </button>
                    }
                  />
                );
              })}
            </div>
            <div className="settings-sec-head"><h4>默认审批策略</h4></div>
            <div className="settings-group">
              {(approvals as Array<[string, string, string]>).map(([v, n, d]) => {
                const [lbl, desc] = apShort[v] || [n, d];
                const on = (cfg.approval_policy || 'ask') === v;
                return (
                  <SettingRow
                    key={v}
                    title={lbl}
                    hint={desc}
                    control={
                      <button
                        type="button"
                        className={`icon-btn ${on ? 'accent' : ''}`}
                        data-a="default-approval"
                        data-v={v}
                        onClick={() => store.saveConfig({ approval_policy: v }).catch(store.fail)}
                      >
                        <Icon name={on ? 'CircleCheck' : 'ShieldCheck'} size={16} />
                      </button>
                    }
                  />
                );
              })}
            </div>
          </>
        );
      }

      case 'usage':
        return (
          <>
            <UsageContent store={store} />
            <UsageNote accounting={store.runs[0]?.accounting} expand tasks={store.runs[0]?.tasks} />
            <div className="settings-sec-head"><h4>当前会话公开用量</h4></div>
            <div className="settings-group">
              {store.members.map((m) => {
                const totals = store
                  .tasks()
                  .filter((t) => t.member_id === m.id && t.usage?.totalTokens)
                  .map((t) => t.usage!.totalTokens!);
                return (
                  <SettingRow
                    key={m.id}
                    title={m.name}
                    control={totals.length ? `${totals.reduce((a, b) => a + b, 0).toLocaleString()} tokens` : <span className="hint">暂无数据</span>}
                  />
                );
              })}
            </div>
          </>
        );

      case 'storage': {
        const labels: Record<string, string> = { data: '设置、会话与活动', cache: '浏览器与构建缓存', logs: '运行日志', backups: '迁移备份' };
        return (
          <div className="settings-group">
            {st.storageInfo ? (
              st.storageInfo.map((x) => (
                <SettingRow
                  key={x.key}
                  title={labels[x.key] || x.key}
                  hint={x.folder}
                  control={
                    <button
                      type="button"
                      className="compact with-label"
                      data-a="open-storage"
                      data-v={x.key}
                      onClick={() => store.api('system.open', { folder: x.key }).catch(store.fail)}
                    >
                      <Icon name="FolderOpen" size={16} />
                      <span>{formatBytes(x.bytes)}</span>
                    </button>
                  }
                />
              ))
            ) : (
              <div className="setting"><span className="hint">统计中…</span></div>
            )}
          </div>
        );
      }

      case 'keys':
        return (
          <div className="settings-group">
            {[
              ['新建会话', 'Ctrl + N'],
              ['搜索会话与聊天全文', 'Ctrl + K'],
              ['选择模型与推理强度', 'Ctrl + Shift + M'],
              ['设置', 'Ctrl + ,'],
              ['切换导航栏', 'Ctrl + B'],
              ['切换活动栏', 'Ctrl + Shift + A'],
              ['发送', cfg.enter_send ? 'Enter' : 'Ctrl + Enter'],
              ['换行', 'Shift + Enter'],
              ['选择成员', '@'],
              ['关闭浮层', 'Esc'],
            ].map(([n, k]) => (
              <SettingRow key={n} title={n} control={<kbd>{k}</kbd>} />
            ))}
          </div>
        );

      case 'about':
        return (
          <div className="about">
            <BrandLogo size={64} />
            <h2>
              榫合 <span className="brand-divider" aria-hidden="true">|</span> Tenmor
            </h2>
            <p className="muted">Agent 协作室 · Where Agents Work Together</p>
            <p>{APP_VERSION} · Windows x64</p>
            <button
              type="button"
              className="outline with-label"
              data-a="open-storage"
              data-v="root"
              onClick={() => store.api('system.open', { folder: 'root' }).catch(store.fail)}
            >
              <Icon name="Folder" size={16} />
              <span>安装目录</span>
            </button>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="prefs">
      <div className="settings-nav">
        <h3>设置</h3>
        {SETTINGS_NAV.map(([id, icon, name]) => (
          <button
            key={id}
            type="button"
            className={`row ${id === activeNav[0] ? 'chosen' : ''}`}
            data-a={`prefs-${id}`}
            onClick={() => store.openSettings(id)}
          >
            <DuotoneIcon name={icon} size={16} />
            <span className="grow clip">{name}</span>
          </button>
        ))}
      </div>
      <main>
        <header>
          <h3>{activeNav[2]}</h3>
          <button type="button" className="icon-btn" data-a="close-dialog" aria-label="关闭设置" data-tip="关闭设置" onClick={store.closeModal}>
            <Icon name="X" size={16} />
          </button>
        </header>
        <section className="scroll">{renderContent()}</section>
      </main>
    </div>
  );
};
