import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { capability, effectiveApproval, routingTarget } from '../../policy.mjs';
import {
  effectiveEffort,
  effortLabel,
  isTopEffort,
  isUnassignedThread,
  modelName,
  stripMdPreview,
  workspaceLabelOf,
} from '../lib/helpers.ts';
import { Avatar, BrandLogo, GreetingLockup, Icon, MiniRing } from '../lib/icons.tsx';
import { computeModeMeta, FollowItemView, scopeOf, strategyName, strategyOf } from '../lib/policy-ui.tsx';
import { useStoreState, type StudioStore } from '../store.ts';

const InlineApprovalCard: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const pendingTasks = (st.room?.runs || [])
    .flatMap((r) => r.tasks || [])
    .filter((t) => t.status === 'attention' && t.request?.id);
  const idx = Math.max(0, Math.min(pendingTasks.length - 1, st.inlineApprovalIdx || 0));
  const t = pendingTasks[idx];
  const q = t?.request;

  const [textVal, setTextVal] = useState('');
  const [selectedMats, setSelectedMats] = useState<string[]>([]);
  const [includeCtx, setIncludeCtx] = useState(false);

  useEffect(() => {
    if (!q) return;
    setTextVal(q.text || '');
    setSelectedMats(Array.isArray(q.preselected) ? [...q.preselected] : []);
    setIncludeCtx(!!q.includeContext);
  }, [q?.id]);

  if (!t || !q) return <div id="inline-approval" />;
  const consent = q.type === 'materials';
  const isQuestion = q.type === 'question' || q.type === 'decision';
  const hasOpts = Array.isArray(q.options) && q.options.length > 0;
  const key = `${store.id}|${t.id}|${q.id}`;

  const submitAnswer = async (allow: boolean, remember = false) => {
    await store.api('answer', {
      id: store.id,
      task_id: t.id,
      request_id: q.id,
      allow,
      remember,
      text: consent || isQuestion ? textVal : undefined,
      attachments: consent ? selectedMats : undefined,
      includeContext: consent ? includeCtx : undefined,
    });
    store.notice(allow ? (remember ? '已允许，本会话同类操作自动放行' : '已允许本次操作') : '已拒绝本次操作');
    if (st.panel === 'activity' && st.taskId === t.id) store.loadTaskDetail(true);
  };

  return (
    <div id="inline-approval">
      <div className="inline-approval" data-inline-req={q.id} data-inline-task={t.id} data-inline-thread={store.id}>
        <div className="inline-app-head">
          <Avatar agent={t} size={20} members={store.members} connections={st.connections} />
          <strong className="clip">{t.name} · {q.title || '需要你的确认'}</strong>
          <span className="grow" />
          {pendingTasks.length > 1 && (
            <div className="inline-pager">
              <button
                type="button"
                className="tiny icon-btn"
                data-a="inline-prev"
                data-tip="上一条"
                onClick={() => store.setState({ inlineApprovalIdx: Math.max(0, idx - 1) })}
              >
                <Icon name="ChevronLeft" size={13} />
              </button>
              <small>{idx + 1}/{pendingTasks.length}</small>
              <button
                type="button"
                className="tiny icon-btn"
                data-a="inline-next"
                data-tip="下一条"
                onClick={() => store.setState({ inlineApprovalIdx: Math.min(pendingTasks.length - 1, idx + 1) })}
              >
                <Icon name="ChevronRight" size={13} />
              </button>
            </div>
          )}
          <button
            type="button"
            className="compact with-label"
            data-a="task"
            data-v={t.id}
            data-tip="在右侧查看完整活动详情"
            onClick={() => store.showPanel('activity', t.id)}
          >
            <Icon name="ExternalLink" size={12} />
            <span>详情</span>
          </button>
        </div>

        {q.detail && <p className="inline-app-detail">{q.detail}</p>}
        {q.command && <pre className="inline-app-cmd">{q.command}</pre>}

        {consent && (
          <div className="inline-app-materials">
            <small className="muted">接收方：{q.service || ''} · {q.model || ''}</small>
            <textarea id="inline-answer" rows={2} value={textVal} onChange={(e) => setTextVal(e.target.value)} />
            {q.available && q.available.length > 0 && (
              <div className="inline-mat-list">
                {q.available.map((a) => (
                  <label key={a.id}>
                    <input
                      type="checkbox"
                      name="inline-materials"
                      value={a.id}
                      checked={selectedMats.includes(a.id)}
                      onChange={(e) =>
                        setSelectedMats((prev) =>
                          e.target.checked ? [...prev, a.id] : prev.filter((x) => x !== a.id),
                        )
                      }
                    />{' '}
                    <span className="clip">{a.name}</span>
                  </label>
                ))}
              </div>
            )}
            <label className="sync">
              <input
                type="checkbox"
                id="inline-answer-ctx"
                checked={includeCtx}
                onChange={(e) => setIncludeCtx(e.target.checked)}
              />{' '}
              附带该 API 成员最近公开历史
            </label>
          </div>
        )}

        {isQuestion && (
          <div className="inline-app-q">
            {hasOpts && (
              <div className="inline-opts">
                {q.options!.map((o, i) => {
                  const lbl = typeof o === 'string' ? o : o.label;
                  return (
                    <button
                      key={i}
                      type="button"
                      className="inline-opt"
                      data-a="inline-opt"
                      data-v={lbl}
                      onClick={() => setTextVal(lbl)}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            )}
            <input
              id="inline-answer"
              autoComplete="off"
              placeholder="输入答复或点击上方快捷选项…"
              value={textVal}
              onChange={(e) => setTextVal(e.target.value)}
            />
          </div>
        )}

        <div className="inline-app-foot">
          <button
            type="button"
            className="outline compact with-label"
            data-a="inline-answer"
            data-v={`${key}|no|0`}
            onClick={() => submitAnswer(false, false).catch(store.fail)}
          >
            <span>{consent ? '不发送' : q.type === 'clarify' ? '暂不补问' : q.type === 'dispatch' ? '取消分工' : '拒绝'}</span>
          </button>
          {q.type === 'permission' && q.canRemember && (
            <button
              type="button"
              className="outline compact with-label"
              data-a="inline-answer"
              data-v={`${key}|yes|1`}
              onClick={() => submitAnswer(true, true).catch(store.fail)}
            >
              <Icon name="CheckCheck" size={13} />
              <span>本会话允许此类</span>
            </button>
          )}
          <button
            type="button"
            className="primary compact with-label"
            data-a="inline-answer"
            data-v={`${key}|yes|0`}
            onClick={() => submitAnswer(true, false).catch(store.fail)}
          >
            <Icon name="Check" size={13} />
            <span>{consent ? '确认发送' : q.type === 'dispatch' ? '开始分工' : q.type === 'clarify' ? '同意补问' : isQuestion ? '确认回复' : '允许本次'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export const Composer: React.FC<{ store: StudioStore; dropActive: boolean }> = ({ store, dropActive }) => {
  const st = useStoreState(store);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const [bottomHeight, setBottomHeight] = useState(140);

  useEffect(() => {
    store.composerEl = textareaRef.current;
    return () => { store.composerEl = null; };
  }, [store]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(184, Math.max(42, el.scrollHeight))}px`;
  }, [st.composerText]);

  useEffect(() => {
    const el = bottomRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBottomHeight(el.offsetHeight || 140));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const thread = st.room?.thread || null;
  const members = thread?.participants || [];
  const lead = store.lead;
  const leadConn = store.conn(lead);
  const strat = strategyOf(st);
  const modeMeta = computeModeMeta(store, st);
  const tagTarget = routingTarget(members, st.composerText)?.target;
  const tag = members.find((p) => p.id === tagTarget);
  const pendingLeadId = thread?.pending_lead_id || '';
  const pendingFollowups = (st.room?.followups || []).filter(
    (f) => !f.task_id && ['sending', 'failed', 'queued', 'paused'].includes(f.status),
  );

  const minLeft = st.usage.length
    ? Math.min(...st.usage.map((u) => Math.max(0, Math.round(100 - (Number(u.used) || 0)))))
    : null;
  const usageTip = st.usage
    .map((u) => `${u.provider === 'antigravity' ? 'Antigravity' : 'Codex'} 剩余 ${Math.max(0, Math.round(100 - (Number(u.used) || 0)))}%`)
    .join(' · ');

  const modelObj = leadConn?.models?.find((x) => x.id === lead?.model);
  const effort = effectiveEffort(lead, leadConn);
  const ultra = isTopEffort(modelObj, effort);
  const unassigned = isUnassignedThread(st.config, thread);
  const wsTip = unassigned
    ? `无项目归属 · 默认工作区：${thread?.workspace || st.config.app_workspace || st.config.default_workspace || ''}`
    : (thread?.workspace || st.config.default_workspace || '');

  const routeTarget = tag || lead;
  const routeAccess = routeTarget
    ? capability(routeTarget, scopeOf(st), store.conn(routeTarget), effectiveApproval(routeTarget, thread, st.config))
    : null;

  const placeholder = st.memo
    ? '记录备忘，仅在会话中保存…'
    : store.busy
      ? '补充要求，或 @ 提及成员…'
      : strat === 'solo'
        ? '交给主 Agent，或 @ 指定成员…'
        : strat === 'confirm'
          ? '描述目标，派单前先看分工…'
          : '直接描述目标，或 @ 指定成员…';

  const openWorkspaceMenu = async (el: HTMLElement) => {
    const [ws, projs] = await Promise.all([
      store.api('workspaces'),
      store.api('projects').catch(() => st.projects),
    ]);
    store.setState({ workspaces: ws || [], projects: projs || [] });
    store.openMenuPopover('workspace-menu', el, {}, { triggerKey: 'workspace-menu:' });
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    store.setComposerText(value);
    if ((e.nativeEvent as InputEvent).isComposing) return;
    const caret = e.target.selectionStart ?? value.length;
    const match = value.slice(0, caret).match(/(?:^|\s)@([^@\n]*)$/);
    if (match && match[1].length < 35) {
      const filtered = members.filter((p) => p.name.toLowerCase().startsWith(match[1].toLowerCase()));
      if (filtered.length) {
        store.openMenuPopover('mention', e.target, { query: match[1] }, { triggerKey: 'mention:auto' });
      } else if (st.popover?.kind === 'menu' && st.popover.name === 'mention') {
        store.closePopover();
      }
    } else if (st.popover?.kind === 'menu' && st.popover.name === 'mention') {
      store.closePopover();
    }
  };

  return (
    <div id="bottom" ref={bottomRef}>
      <button
        id="to-bottom"
        type="button"
        className={st.pinnedScroll ? '' : 'show'}
        style={{ bottom: `${Math.max(46, bottomHeight + 24)}px` }}
        data-a="end"
        data-v=""
        data-tip="回到底部"
        onClick={() => store.scrollToBottomHandler?.()}
      >
        <Icon name="ArrowDown" size={15} />
      </button>

      <div className="greeting">
        <div className="brand-stage">
          <BrandLogo size={116} />
        </div>
        <GreetingLockup />
      </div>

      <InlineApprovalCard store={store} />

      <div id="pending">
        {pendingFollowups.map((f) => (
          <FollowItemView key={f.id} store={store} item={f} />
        ))}
      </div>

      <div id="composer-meta">
        <button
          type="button"
          className="workspace-pill workspace-name"
          data-a="workspace-menu"
          data-v=""
          data-tip={wsTip}
          onClick={(e) => openWorkspaceMenu(e.currentTarget).catch(store.fail)}
        >
          <Icon name={unassigned ? 'Inbox' : 'Folder'} size={15} />
          <span className="clip">{workspaceLabelOf(st.config, thread)}</span>
          <Icon name="ChevronDown" size={13} />
        </button>
      </div>

      <div id="composer-wrap" className={dropActive ? 'drop' : ''}>
        <div id="quote-chips">
          {st.quotes.map((q) => {
            const snippet = stripMdPreview(q.excerpt || '');
            const short = snippet.length > 32 ? snippet.slice(0, 32) + '…' : snippet;
            return (
              <div className="quote-chip" key={q.id} data-tip={snippet + (q.comment ? `\n批注：${q.comment}` : '')}>
                <button
                  type="button"
                  className="quote-chip-main"
                  data-a="edit-quote"
                  data-v={q.id}
                  onClick={(e) => store.editQuoteHandler?.(q.id, e.currentTarget)}
                >
                  <Icon name="MessageSquare" size={13} className="thin" />
                  <span className="clip">{short}</span>
                  {q.comment && <small className="quote-note-dot" data-tip="已添加批注">评</small>}
                </button>
                <button
                  type="button"
                  className="tiny icon-btn"
                  data-a="del-quote"
                  data-v={q.id}
                  aria-label="移除引用"
                  data-tip="移除引用"
                  onClick={() => store.removeQuote(q.id)}
                >
                  <Icon name="X" size={12} />
                </button>
              </div>
            );
          })}
        </div>

        <div id="attachments">
          {st.memo && (
            <button
              type="button"
              className="chip with-label"
              data-a="memo"
              data-v=""
              aria-label="退出备忘模式"
              data-tip="退出备忘模式"
              onClick={store.toggleMemo}
            >
              <Icon name="StickyNote" size={16} />
              <span>备忘 ×</span>
            </button>
          )}
          {st.files.map((a) => (
            <div className="chip" key={a.id}>
              <button
                type="button"
                className="with-label"
                data-a="preview"
                data-v={a.id}
                aria-label={a.name}
                data-tip={a.name}
                onClick={() =>
                  store.api('preview', { id: store.id, attachment: a.id })
                    .then((att) => store.openModal({ kind: 'preview', attachment: att }))
                    .catch(store.fail)
                }
              >
                <Icon name="FileText" size={16} />
                <span>{a.name}</span>
              </button>
              <button
                type="button"
                className="tiny icon-btn"
                data-a="detach"
                data-v={a.id}
                aria-label="移除附件"
                data-tip="移除附件"
                onClick={() => store.detachFile(a.id)}
              >
                <Icon name="X" size={16} />
              </button>
            </div>
          ))}
        </div>

        <textarea
          id="composer"
          ref={textareaRef}
          rows={2}
          placeholder={placeholder}
          aria-label="群聊消息"
          value={st.composerText}
          onChange={handleInputChange}
          onPaste={(e) => {
            if (e.clipboardData?.files?.length) {
              e.preventDefault();
              store.acceptFiles([...e.clipboardData.files], 'compose').catch(store.fail);
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter' && !e.shiftKey) {
              if (st.popover?.kind === 'menu' && st.popover.name === 'mention') {
                e.preventDefault();
                const btn = document.querySelector<HTMLButtonElement>('#menu-layer .popover button.chosen, #menu-layer .popover button');
                btn?.click();
                return;
              }
              if (e.ctrlKey || e.metaKey || st.config.enter_send) {
                e.preventDefault();
                store.sendMessage(false).catch(store.fail);
              }
            }
          }}
        />

        <div id="toolbar">
          <div className="compose-left">
            <button
              type="button"
              className="add icon-btn"
              data-a="add"
              data-v=""
              aria-label="添加文件、技能或引用"
              data-tip="添加文件、技能或引用"
              onClick={(e) => store.openMenuPopover('add', e.currentTarget, {}, { triggerKey: 'add:' })}
            >
              <Icon name="Plus" size={16} />
            </button>

            <button
              type="button"
              className="model-btn compact"
              data-a="model"
              data-v={lead?.id || ''}
              data-tip="选择推理强度与模型"
              data-tip-kbd="Ctrl+Shift+M"
              onClick={(e) => store.openModelPopover(e.currentTarget, lead, leadConn, false, `model:${lead?.id || ''}`).catch(store.fail)}
            >
              <Avatar agent={leadConn || lead || 'antigravity'} size={15} members={members} connections={st.connections} />
              <span className="clip">{modelName(lead, leadConn)}</span>
              {effort && <small className={ultra ? 'effort-ultra' : ''}>{effortLabel(modelObj, effort)}</small>}
              <Icon name="ChevronDown" size={11} />
            </button>

            <button
              type="button"
              className="compact members-btn with-label"
              data-a="members"
              data-v=""
              aria-label="选择成员"
              data-tip="选择成员"
              onClick={() => store.ensureRoom().then(() => store.openModal({ kind: 'members' })).catch(store.fail)}
            >
              <Icon name="Users" size={14} />
              <span>成员</span>
            </button>

            <button
              type="button"
              className="compact strategy"
              data-a="strategy"
              data-v=""
              aria-label="协作方式"
              data-tip={`协作方式：${strategyName(strat)}`}
              onClick={(e) => store.openMenuPopover('strategy', e.currentTarget, {}, { triggerKey: 'strategy:', cls: 'strategy-menu' })}
            >
              <Icon name={strat === 'solo' ? 'AtSign' : strat === 'confirm' ? 'ListChecks' : 'Network'} size={14} />
              <span>{strategyName(strat)}</span>
              <Icon name="ChevronDown" size={11} />
            </button>

            <button
              type="button"
              className="compact with-label"
              data-a="playbooks"
              data-v=""
              aria-label="协作剧本模板"
              data-tip="协作剧本模板"
              onClick={() => store.openPlaybooks().catch(store.fail)}
            >
              <Icon name="BookOpen" size={14} />
              <span>剧本</span>
            </button>
          </div>

          <div className="compose-right">
            <button
              type="button"
              className={`icon-btn meter ${minLeft !== null && minLeft <= 10 ? 'danger' : minLeft !== null && minLeft <= 25 ? 'warn' : ''}`}
              data-a="usage"
              data-v=""
              data-tip="多 Agent 额度与 API 消耗"
              data-tip-sub={usageTip || undefined}
              onClick={store.openUsageModal}
            >
              {minLeft !== null ? <MiniRing left={minLeft} /> : <Icon name="Activity" size={14} />}
            </button>

            <button
              type="button"
              className={`compact perms${modeMeta.warnCls} with-label`}
              data-a="permission"
              data-v=""
              aria-label="执行权限与审批策略"
              data-tip="执行权限与审批策略"
              onClick={(e) => store.openPermissionPopover(e.currentTarget)}
            >
              <Icon name={modeMeta.denied ? 'TriangleAlert' : modeMeta.ap === 'full-auto' ? 'Shield' : 'ShieldCheck'} size={14} />
              <span>{modeMeta.labelText}</span>
            </button>

            {store.busy && (
              <button
                type="button"
                className="stop icon-btn"
                data-a="stop"
                data-v=""
                aria-label="停止本轮"
                data-tip="停止本轮"
                onClick={() => store.api('stop', { id: store.id }).catch(store.fail)}
              >
                <Icon name="Square" size={12} />
              </button>
            )}

            <button
              type="button"
              className="send icon-btn"
              data-a="send"
              data-v=""
              aria-label={st.memo ? '保存备忘' : store.busy ? '补充要求' : '发送'}
              data-tip={st.memo ? '保存备忘' : store.busy ? '补充要求' : '发送'}
              disabled={!st.composerText.trim() || st.requesting || !!thread?.archived}
              onClick={() => store.sendMessage(false).catch(store.fail)}
            >
              <Icon name="ArrowUp" size={16} />
            </button>
          </div>
        </div>
      </div>

      <div id="caption">
        {!st.online ? (
          '正在重新连接…'
        ) : st.memo ? (
          '备忘仅保存在当前会话'
        ) : routeTarget && routeAccess && !routeAccess.allowed ? (
          <button type="button" className="warn" data-a="permission" onClick={(e) => store.openPermissionPopover(e.currentTarget)}>
            <Icon name="TriangleAlert" size={13} /> {routeTarget.name} · {routeAccess.note}
          </button>
        ) : tag?.kind === 'api' ? (
          `将发给 ${tag.name} · 仅发送本条正文与所选附件`
        ) : pendingLeadId ? (
          `下一轮主 Agent · ${members.find((p) => p.id === pendingLeadId)?.name || ''}`
        ) : store.busy ? (
          '可继续发送补充要求，送达状态见活动'
        ) : lead ? (
          <button
            type="button"
            data-a="members"
            onClick={() => store.ensureRoom().then(() => store.openModal({ kind: 'members' })).catch(store.fail)}
          >
            由 {lead.name} 主持
            <Icon name="ChevronDown" size={11} />
          </button>
        ) : (
          '选择工作项目后即可开始'
        )}
      </div>
    </div>
  );
};
