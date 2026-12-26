import React from 'react';
import { capability, currentPreset, effectiveApproval, strategies } from '../../policy.mjs';
import { baseName, statusLabel } from './helpers.ts';
import { FileTypeIcon } from './filetypes.tsx';
import { Icon } from './icons.tsx';
import type { FollowupItem, PermissionMode, RunAccounting, StrategyMode, TaskBrief } from '../types.ts';
import type { StoreState, StudioStore } from '../store.ts';

export const scopeOf = (st: StoreState): PermissionMode =>
  (st.room?.thread?.permission_mode || st.config.permission_mode || 'workspace-write') as PermissionMode;

export const approvalScopeOf = (st: StoreState) =>
  st.room?.thread?.approval_policy || st.config.approval_policy || 'ask';

export const strategyOf = (st: StoreState): StrategyMode =>
  (st.room?.thread?.strategy || st.config.strategy || 'auto') as StrategyMode;

export const strategyName = (mode: string): string =>
  (strategies.find(([id]: [string, string, string]) => id === mode)?.[1] as string) || '';

export const SHORT_PRESET_LABEL: Record<string, string> = {
  'read-only': '只读审查',
  standard: '请求批准',
  'auto-edit': '常规自主',
  'full-auto': '完全自主',
  worktree: '独立工作树',
};

export const SHORT_APPROVAL_LABEL: Record<string, string> = {
  inherit: '跟随',
  ask: '批准',
  'auto-edit': '常规',
  'full-auto': '自主',
};

export const APPROVAL_MENU_ITEMS: Array<[string, string]> = [
  ['inherit', '跟随统一'],
  ['ask', '请求批准'],
  ['auto-edit', '常规自主'],
  ['full-auto', '完全自主'],
];

export function computeModeMeta(store: StudioStore, st: StoreState) {
  const mode = scopeOf(st);
  const ap = approvalScopeOf(st);
  const preset = currentPreset(mode, ap);
  const lead = store.lead;
  const leadAp = effectiveApproval(lead, st.room?.thread, st.config);
  const denied = !!(lead && !capability(lead, mode, store.conn(lead), leadAp).allowed);
  const members = st.room?.thread?.participants || [];
  const overrides = members.filter((p) => p.kind !== 'api' && p.approval_policy && p.approval_policy !== 'inherit').length;
  const baseLbl = SHORT_PRESET_LABEL[preset.id] || preset.label;
  return {
    mode,
    ap,
    preset,
    denied,
    labelText: baseLbl + (overrides ? ` · ${overrides} 定制` : ''),
    warnCls: denied ? ' warn' : ap === 'full-auto' && mode !== 'read-only' ? ' warn-soft' : '',
  };
}

export const FileLine: React.FC<{
  store: StudioStore;
  file: string;
  showLocate?: boolean;
}> = ({ store, file, showLocate = true }) => {
  const doc = /\.(docx?|md|pdf|txt|xlsx|pptx|json|yml|yaml|toml|log|csv)$/i.test(file);
  const img = /\.(png|jpe?g|webp|gif|svg)$/i.test(file);
  const isAbs = /^[a-z]:[\\/]/i.test(file);
  return (
    <div className="file-line" data-tip={file}>
      <span className="file-ico">
        <FileTypeIcon name={file} size={20} />
      </span>
      <div className="grow clip">
        <strong>{baseName(file)}</strong>
        <small>{img ? '图片' : doc && !isAbs ? '文档' : file}</small>
      </div>
      <button
        type="button"
        className="compact with-label"
        data-a="open-ref"
        data-v={file}
        aria-label="在侧边栏预览"
        data-tip="在侧边栏预览"
        onClick={() => store.openFileInSidebar(file).catch(store.fail)}
      >
        <Icon name="Eye" size={13} />
        <span>查看</span>
      </button>
      {!img && !isAbs && (
        <button
          type="button"
          className="icon-btn"
          data-a="diff-file"
          data-v={file}
          aria-label="查看变更"
          data-tip="查看变更"
          onClick={() => {
            if (store.state.panel !== 'diff') store.showPanel('diff');
            store.loadDiff(file).catch(store.fail);
          }}
        >
          <Icon name="FileDiff" size={16} />
        </button>
      )}
      {showLocate && (
        <button
          type="button"
          className="icon-btn"
          data-a={isAbs ? 'locate-any' : 'locate'}
          data-v={file}
          aria-label="在文件夹中显示"
          data-tip="在文件夹中显示"
          onClick={() =>
            store.api('file.open', {
              id: store.id,
              relative: file,
              reveal: true,
              ...(isAbs ? { allow_external: true } : { root: store.state.activeRoot || '' }),
            }).catch(store.fail)
          }
        >
          <Icon name="FolderOpen" size={16} />
        </button>
      )}
    </div>
  );
};

export const FollowItemView: React.FC<{ store: StudioStore; item: FollowupItem }> = ({ store, item: f }) => {
  if (f.linked) {
    return (
      <div className="fu">
        <div className="split">
          <small>{statusLabel(f.status)}</small>
          <button
            type="button"
            className="compact with-label"
            data-a="show-run"
            data-v={f.next_run_id || ''}
            aria-label="查看补充轮次"
            data-tip="查看补充轮次"
            onClick={() => {
              const rid = f.next_run_id || '';
              store.setState({ runFilter: rid === store.runs[0]?.id ? '' : rid });
              store.showPanel('activity');
            }}
          >
            <Icon name="ArrowRight" size={16} />
            <span>查看补充轮次</span>
          </button>
        </div>
        <span>{f.text}</span>
      </div>
    );
  }
  const pending = ['queued', 'failed', 'paused'].includes(f.status);
  return (
    <div className="fu">
      <div className="split">
        <small>
          {f.status === 'queued'
            ? (f.forReview ? '待主 Agent 核验时送达' : '等待下一轮')
            : statusLabel(f.status)}
        </small>
        <span>
          {pending && (
            <>
              <button
                type="button"
                className="tiny icon-btn"
                data-a="fu-edit"
                data-v={f.id}
                aria-label="编辑"
                data-tip="编辑"
                onClick={() =>
                  store.renameDialog('编辑补充要求', f.text, (text) =>
                    store.api('edit', { id: store.id, follow_id: f.id, text, resolveMention: true }),
                  )
                }
              >
                <Icon name="Pencil" size={16} />
              </button>
              <button
                type="button"
                className="tiny icon-btn"
                data-a="fu-withdraw"
                data-v={f.id}
                aria-label="撤回"
                data-tip="撤回"
                onClick={() => store.api('edit', { id: store.id, follow_id: f.id, withdraw: true }).catch(store.fail)}
              >
                <Icon name="X" size={16} />
              </button>
            </>
          )}
          {pending && f.status !== 'queued' && (
            <button
              type="button"
              className="tiny icon-btn"
              data-a="fu-retry"
              data-v={f.id}
              aria-label="重新发送"
              data-tip="重新发送"
              onClick={() => store.api('resend', { id: store.id, follow_id: f.id }).catch(store.fail)}
            >
              <Icon name="RotateCcw" size={16} />
            </button>
          )}
        </span>
      </div>
      <span>{f.text}</span>
      {f.error && <small className="warn">{f.error}</small>}
    </div>
  );
};

export const UsageNote: React.FC<{ accounting?: RunAccounting; expand?: boolean; tasks?: TaskBrief[] }> = ({
  accounting: a,
  expand = false,
  tasks = [],
}) => {
  if (!a || !a.calls) return null;
  const fmt = (n?: number) => (Number.isSafeInteger(n) ? Number(n).toLocaleString() : '—');
  const labels: Record<string, string> = {
    direct: '直连',
    plan: a.calls === 1 ? '主 Agent' : '分工',
    work: '执行',
    verify: '核验',
    clarify: '补问',
  };
  let gap = 0;
  let inconsistent = false;
  const usageRows = tasks
    .filter((t) => Number.isSafeInteger(t.usage?.totalTokens))
    .map((t) => {
      const { inputTokens: i, outputTokens: o, cachedInputTokens: k, thoughtTokens: r, totalTokens: n, partial } = t.usage!;
      let cacheLabel = '缓存读取';
      if (Number.isSafeInteger(i) && Number.isSafeInteger(o) && Number.isSafeInteger(n)) {
        if (k && n === i! + o! + k) cacheLabel = '另列缓存读取';
        else if (n! > i! + o!) gap += n! - i! - o!;
        else if (k && n === i! + o! && k <= i!) cacheLabel = '输入含缓存';
        if (n! < i! + o!) inconsistent = true;
      }
      return (
        <div className="usage-part" key={t.id}>
          <span>{(t.integratedReview ? '执行与核验' : labels[t.phase] || '请求') + ' · ' + t.name}</span>
          <strong>{(partial ? '已知 ' : '') + fmt(n)}</strong>
          <small>
            输入 {fmt(i)} · 输出 {fmt(o)}
            {k ? ` · ${cacheLabel} ${fmt(k)}` : ''}
            {r ? ` · 推理 ${fmt(r)}` : ''}
          </small>
        </div>
      );
    });
  const value = a.reported ? `${a.complete ? '' : '已知 '}${a.totalTokens.toLocaleString()} tokens` : '引擎未返回用量';
  return (
    <details className="round-meter" data-key="cost" open={expand || undefined}>
      <summary>
        <Icon name="Activity" size={14} />
        <span>本轮 {a.calls} 次请求 · {value}</span>
        <Icon name="ChevronDown" size={13} />
      </summary>
      <div>
        {a.dispatched} 项成员任务 · {a.reported}/{a.calls} 次返回用量
        {usageRows}
        {gap > 0 && <p>引擎总量中有 {fmt(gap)} tokens 未在输入和输出中拆分。</p>}
        {inconsistent && <p>分项与总量不一致，以引擎总量为准。</p>}
        {tasks.some((t) => t.usage?.cachedInputTokens || t.usage?.thoughtTokens) && (
          <p>以引擎总量为准，缓存与推理不重复累加。</p>
        )}
        {!!a.reusedChars && <p>已复用附件原文 {a.reusedChars.toLocaleString()} 字符</p>}
        {!!a.addedChars && <p>调度与转交 {a.addedChars.toLocaleString()} 字符（不含附件）</p>}
        {!a.complete ? (
          <p>部分请求没有完整用量，只展示已知数据。</p>
        ) : a.baseline ? (
          <p>历史同条件直连记录 · {a.baseline.toLocaleString()} tokens</p>
        ) : null}
      </div>
    </details>
  );
};
