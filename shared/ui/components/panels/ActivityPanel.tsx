import React, { useEffect, useState } from 'react';
import { elapsed, modelFull, savedPref, savePref, shortTime, statusLabel } from '../../lib/helpers.ts';
import { Avatar, EmptyMini, Icon } from '../../lib/icons.tsx';
import { renderProseHtml } from '../../lib/markdown.ts';
import { FileLine, FollowItemView, UsageNote } from '../../lib/policy-ui.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { RunOverview, TaskBrief, TaskDetail } from '../../types.ts';
import { DiffBlock } from './DocumentViews.tsx';

export const ACTIVITY_GROUPS: Array<[string, string[]]> = [
  ['待我处理', ['attention', 'failed', 'blocked']],
  ['正在进行', ['running']],
  ['等待执行', ['queued']],
  ['等待额度或已暂停', ['quota', 'paused']],
  ['已完成', ['completed']],
  ['已停止或未授权', ['cancelled', 'declined']],
];

const CONTEXT_NAMES: Record<string, string> = {
  goal: '核心目标',
  decisions: '已确认决定',
  contracts: '接口约定',
  modified_files: '关联文件',
  known_pitfalls: '注意事项',
  todos: '后续事项',
};

const EvidenceCard: React.FC<{ store: StudioStore; run?: RunOverview }> = ({ store, run }) => {
  const ev = run?.evidence;
  if (!run || !ev || !ev.total_tasks) return null;
  const done = !['running', 'attention'].includes(run.status);
  const vState = ev.verification_state || (ev.verified ? 'passed' : 'unverified');
  const rState = ev.review_state || 'not_applicable';
  const hasFault = vState === 'failed' || vState === 'stale' || ev.failed_tasks > 0 || ev.blocked_tasks > 0;
  const icon = vState === 'passed' ? 'CircleCheck' : vState === 'failed' ? 'TriangleAlert' : vState === 'stale' ? 'RefreshCw' : done ? 'ListChecks' : 'LoaderCircle';
  const cls = vState === 'passed' ? 'ready' : hasFault ? 'warn' : 'accent';
  const title = vState === 'passed' ? '交付已验收通过' : vState === 'failed' ? '交付验收未通过' : vState === 'stale' ? '产物已变更，需重新验收' : done ? '本轮交付概要（待验收）' : '协作执行中';
  const approvedDone = ev.human_signoff?.status === 'approved' && vState === 'passed';
  const shownUnverified = done
    ? (ev.unverified_items || [])
    : (ev.unverified_items || []).filter((x) => !/（(?:进行中|等待执行)）$/.test(x));

  return (
    <section className="evidence-card">
      <div className="evidence-head">
        <Icon name={icon} size={15} className={cls + (done ? '' : ' spin')} />
        <span>{title}</span>
      </div>
      <div className="evidence-tri">
        <div className="evidence-row">
          <b>任务执行</b>
          {ev.execution_state === 'completed' ? (
            <span className="ev-badge ok"><Icon name="Check" size={11} />已完成 {ev.completed_tasks}/{ev.total_tasks}</span>
          ) : ev.execution_state === 'failed' ? (
            <span className="ev-badge fail"><Icon name="TriangleAlert" size={11} />失败 {ev.failed_tasks} · 完成 {ev.completed_tasks}/{ev.total_tasks}</span>
          ) : ev.blocked_tasks ? (
            <span className="ev-badge warn"><Icon name="Clock" size={11} />完成 {ev.completed_tasks}/{ev.total_tasks} · 受阻 {ev.blocked_tasks}</span>
          ) : (
            <span className="ev-badge info"><Icon name="LoaderCircle" size={11} className={done ? '' : 'spin'} />已完成 {ev.completed_tasks}/{ev.total_tasks}</span>
          )}
        </div>
        <div className="evidence-row">
          <b>主控审阅</b>
          {rState === 'approved' ? (
            <span className="ev-badge ok"><Icon name="Check" size={11} />主控已审阅</span>
          ) : rState === 'failed' ? (
            <span className="ev-badge fail"><Icon name="TriangleAlert" size={11} />终审发现问题</span>
          ) : rState === 'pending' ? (
            <span className={done ? 'ev-badge warn' : 'ev-badge'}><Icon name="Clock" size={11} />{done ? '待主控审阅' : '等待任务完成'}</span>
          ) : (
            <span className="ev-badge">无独立终审</span>
          )}
        </div>
        <div className="evidence-row">
          <b>实际验收</b>
          {vState === 'passed' ? (
            <span className="ev-badge ok">
              <Icon name="CircleCheck" size={11} />
              {ev.human_signoff?.status === 'approved' ? '人工确认通过' : '核验通过'}
              {ev.commands_run ? ` · 命令 ${ev.commands_run}` : ''}
            </span>
          ) : vState === 'failed' ? (
            <span className="ev-badge fail">
              <Icon name="TriangleAlert" size={11} />
              {ev.human_signoff?.status === 'rejected' ? '人工已退回' : '检查失败'}
              {ev.commands_failed ? ` (${ev.commands_failed})` : ''}
            </span>
          ) : vState === 'stale' ? (
            <span className="ev-badge warn"><Icon name="RefreshCw" size={11} />产物已更新，旧验收失效</span>
          ) : vState === 'pending' ? (
            <span className={done ? 'ev-badge warn' : 'ev-badge'}><Icon name="Clock" size={11} />{done ? '存在待核实项' : '执行完成后验收'}</span>
          ) : (
            <span className="ev-badge">待人工确认或命令验证</span>
          )}
        </div>
      </div>
      {(ev.files_touched?.length || run.contextFields?.length) ? (
        <div className="evidence-metrics" style={{ marginTop: 6 }}>
          {ev.files_touched?.length ? (
            <span className="evidence-pill"><Icon name="FileCode" size={12} />涉及 {ev.files_touched.length} 产物</span>
          ) : null}
          {run.contextFields?.length ? (
            <span className="evidence-pill"><Icon name="BookOpen" size={12} />已引用状态卡</span>
          ) : null}
        </div>
      ) : null}
      {shownUnverified.length > 0 && (
        <ul className="evidence-list">
          {shownUnverified.slice(0, 4).map((x, i) => <li key={i}>{x}</li>)}
        </ul>
      )}
      {run.status === 'completed' && (
        <div className="evidence-signoff">
          {approvedDone ? (
            <button type="button" className="compact ready" disabled>
              <Icon name="CircleCheck" size={12} />
              <span>已确认验收</span>
            </button>
          ) : (
            <button
              type="button"
              className="compact outline with-label"
              data-a="run-signoff-ok"
              data-v={run.id}
              data-tip="人工确认本轮产物验收通过"
              onClick={() =>
                store.api('run.signoff', { id: store.id, run_id: run.id, status: 'approved', note: '人工审阅确认通过' })
                  .then((signed) => store.notice(signed.evidence.verified ? '已标记本轮交付验收通过' : '已记录人工签收，其他检查仍未通过'))
                  .catch(store.fail)
              }
            >
              <Icon name="Check" size={12} />
              <span>确认验收</span>
            </button>
          )}
          <button
            type="button"
            className="compact outline with-label"
            data-a="run-signoff-reject"
            data-v={run.id}
            data-tip={approvedDone ? '重新审阅或退回修订' : '退回本轮成果并记录意见'}
            onClick={() =>
              store.renameDialog('退回修订意见', '', async (note) => {
                await store.api('run.signoff', { id: store.id, run_id: run.id, status: 'rejected', note: note || '请按审阅意见修订' });
                store.notice('已记录退回修订状态');
              })
            }
          >
            <Icon name="RotateCcw" size={12} />
            <span>{approvedDone ? '重新审阅' : '退回修订'}</span>
          </button>
          {ev.files_touched?.length ? (
            <button
              type="button"
              className="compact with-label"
              data-a="files"
              data-v={run.id}
              data-tip="去产物工作台审阅"
              onClick={() => store.showPanel('files')}
            >
              <Icon name="Layers" size={12} />
              <span>打开产物</span>
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
};

export const ActivityListView: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const runs = store.runs;
  const run = runs.find((r) => r.id === st.runFilter) || runs[0];
  const tasks = (st.runFilter === 'all' ? store.tasks() : run?.tasks || []).filter(
    (v) => !st.personFilter || v.member_id === st.personFilter,
  );
  const watches = st.watches.filter((w) => w.thread_id === store.id && w.status !== 'cancelled');
  const filtered = Boolean(st.personFilter || st.statusFilter !== '');
  const legacy = st.room?.thread?.live_run;
  const hasAnyVisible =
    tasks.length > 0 &&
    (st.statusFilter === '' || tasks.some((t) => ACTIVITY_GROUPS[Number(st.statusFilter)]?.[1]?.includes(t.status)));

  const openWatchAdd = async () => {
    await store.ensureRoom();
    const sessions = await store.api('codex.sessions');
    store.openModal({ kind: 'watch-list', sessions: sessions || [] });
  };

  return (
    <>
      <div className="filter-tools">
        <button
          type="button"
          data-a="rounds"
          data-v=""
          onClick={(e) => store.openMenuPopover('rounds', e.currentTarget, {}, { triggerKey: 'rounds:' })}
        >
          <Icon name="History" size={14} />
          <span className="clip">
            {st.runFilter === 'all'
              ? '历史轮次'
              : st.runFilter
                ? `第 ${runs.length - runs.indexOf(run!)} 轮`
                : '当前轮次'}
          </span>
          <Icon name="ChevronDown" size={12} />
        </button>
        <div className="grow" />
        <button
          type="button"
          className={`with-label ${filtered ? 'selected' : ''}`}
          data-a="filter"
          data-v=""
          data-tip="筛选"
          onClick={(e) => store.openMenuPopover('activity-filter', e.currentTarget, {}, { triggerKey: 'filter:' })}
        >
          <Icon name="ListFilter" size={14} />
          <span>{filtered ? '已筛选' : '筛选'}</span>
        </button>
      </div>

      {run?.error && <div className="notice">{run.error}</div>}
      {st.runFilter !== 'all' && <EvidenceCard store={store} run={run} />}
      {run?.merged ? <p className="hint" style={{ padding: '0 14px' }}>已合并 {run.merged} 项重复派单</p> : null}

      {ACTIVITY_GROUPS.map(([title, states], gi) => {
        const list = tasks.filter((v) => states.includes(v.status));
        if (!list.length || (st.statusFilter !== '' && st.statusFilter !== String(gi))) return null;
        return (
          <div className="task-group" key={title}>
            <h4>
              {title}
              <span>{list.length}</span>
            </h4>
            {list.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`task-item ${t.status}`}
                data-a="task"
                data-v={t.id}
                onClick={() => store.showPanel('activity', t.id)}
              >
                <span className="task-who">
                  <Avatar agent={t} size={18} members={store.members} connections={st.connections} />
                  <b className="clip">{t.name}</b>
                  <i />
                  {t.started_at && (
                    <span data-timer={['running', 'attention'].includes(t.status) ? t.started_at : undefined}>
                      {elapsed(t.started_at, t.ended_at)}
                    </span>
                  )}
                  <Icon name="ChevronRight" size={13} />
                </span>
                <strong>
                  {t.number ? <><small className="task-number">#{t.number}</small> </> : null}
                  {t.title}
                  {t.integratedReview || (t.canMergeReview && t.status === 'queued') ? (
                    <> <small className="task-number">含核验</small></>
                  ) : null}
                </strong>
                <span className="task-step">
                  <Icon
                    name={
                      t.status === 'running'
                        ? 'LoaderCircle'
                        : t.status === 'completed'
                          ? 'Check'
                          : t.status === 'failed'
                            ? 'TriangleAlert'
                            : t.status === 'attention'
                              ? 'CircleHelp'
                              : 'Clock'
                    }
                    size={13}
                    className={t.status === 'running' ? 'spin' : ''}
                  />
                  <span className="clip">{t.step || statusLabel(t.status)}</span>
                  <small data-tip="最近更新">{shortTime(t.updated_at)}</small>
                </span>
              </button>
            ))}
          </div>
        );
      })}

      {st.runFilter !== 'all' && <UsageNote accounting={run?.accounting} tasks={run?.tasks} />}

      {!hasAnyVisible && (
        <EmptyMini
          icon="ListChecks"
          title={filtered ? '无匹配活动' : '暂无活动'}
          note={filtered ? '切换筛选条件试试' : '发送任务后在此查看进度'}
        />
      )}

      {legacy?.active && (
        <section className="legacy">
          <h4>旧任务</h4>
          {legacy.task_title}
          <p>{legacy.detail}</p>
        </section>
      )}

      <div className="watch-list">
        {watches.map((w) => (
          <button
            key={w.watch_id}
            type="button"
            className="row"
            data-a="watch-detail"
            data-v={w.watch_id}
            onClick={() => store.openModal({ kind: 'watch-detail', watch: w })}
          >
            <Icon name="ScanEye" size={16} />
            <span className="grow clip">{w.codex_title}</span>
            <small>{statusLabel(w.last_codex_state)}</small>
          </button>
        ))}
        <button
          type="button"
          className="row subtle"
          data-a="watch-add"
          data-v=""
          onClick={() => openWatchAdd().catch(store.fail)}
        >
          <Icon name="Plus" size={16} />
          <span className="grow clip">跟踪 Codex 原会话</span>
        </button>
      </div>
    </>
  );
};

const TaskQuestionBox: React.FC<{ store: StudioStore; task: TaskDetail }> = ({ store, task }) => {
  const st = useStoreState(store);
  const q = task.request;
  const [answerText, setAnswerText] = useState('');
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [includeCtx, setIncludeCtx] = useState(false);

  useEffect(() => {
    if (!q) return;
    setAnswerText(q.text || '');
    setCheckedIds(Array.isArray(q.preselected) ? [...q.preselected] : []);
    setIncludeCtx(!!q.includeContext);
  }, [q?.id]);

  if (!q) return null;
  const consent = q.type === 'materials';
  const hasOpts = Array.isArray(q.options) && q.options.length > 0;
  const allMaterials = [...(q.available || []), ...st.extraMaterials];

  const submit = async (allow: boolean, remember = false) => {
    await store.api('answer', {
      id: store.id,
      task_id: task.id,
      request_id: q.id,
      allow,
      remember,
      text: consent || q.type === 'question' || q.type === 'decision' ? answerText : undefined,
      attachments: consent ? checkedIds : undefined,
      includeContext: consent ? includeCtx : undefined,
    });
    store.setState({ extraMaterials: [] });
    store.loadTaskDetail(true);
  };

  return (
    <div className="ask" data-request={q.id}>
      <strong>{q.title}</strong>
      {q.detail && <p>{q.detail}</p>}
      {q.impact && <p className="hint">影响范围：{q.impact}</p>}
      {q.command && <pre>{q.command}</pre>}
      {consent && (
        <>
          <p>接收方 {q.service} · {q.model}</p>
          <textarea id="answer" rows={4} value={answerText} onChange={(e) => setAnswerText(e.target.value)} />
          {q.wanted?.length ? <p>请求补充 {q.wanted.join('、')}</p> : null}
          <div className="consent-list">
            {allMaterials.map((a) => (
              <label key={a.id}>
                <input
                  type="checkbox"
                  name="materials"
                  value={a.id}
                  checked={checkedIds.includes(a.id)}
                  onChange={(e) =>
                    setCheckedIds((prev) => (e.target.checked ? [...prev, a.id] : prev.filter((x) => x !== a.id)))
                  }
                />{' '}
                <span className="clip">{a.name}</span>{' '}
                <button
                  type="button"
                  className="tiny icon-btn"
                  data-a="preview"
                  data-v={a.id}
                  data-tip="预览材料"
                  onClick={() =>
                    store.api('preview', { id: store.id, attachment: a.id })
                      .then((att) => store.openExtraModal({ kind: 'preview', attachment: att }))
                      .catch(store.fail)
                  }
                >
                  <Icon name="Eye" size={16} />
                </button>
              </label>
            ))}
          </div>
          <label className="sync" style={{ margin: '6px 0' }}>
            <input type="checkbox" id="answer-ctx" checked={includeCtx} onChange={(e) => setIncludeCtx(e.target.checked)} /> 附带该 API 成员最近公开问答历史
          </label>
          <button
            type="button"
            className="compact with-label"
            data-a="extra"
            data-v=""
            onClick={() => store.openFilePicker('extra')}
          >
            <Icon name="Paperclip" size={16} />
            <span>选择补充材料</span>
          </button>
          <p className="hint">只发送上方文字和明确勾选的内容。请检查是否包含敏感信息。</p>
        </>
      )}
      {(q.type === 'question' || q.type === 'decision') && (
        <>
          {hasOpts && (
            <div className="decision-opts">
              {q.options!.map((o, idx) => {
                const lbl = typeof o === 'string' ? o : o.label;
                const desc = typeof o === 'string' ? '' : (o.description || '');
                return (
                  <button
                    key={idx}
                    type="button"
                    className="decision-opt"
                    data-a="option"
                    data-v={lbl}
                    onClick={() => setAnswerText(lbl)}
                  >
                    <div>
                      <b>{lbl}</b>
                      {desc && <small>{desc}</small>}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          <textarea
            id="answer"
            placeholder="输入答复或选择上方方案"
            value={answerText}
            onChange={(e) => setAnswerText(e.target.value)}
          />
        </>
      )}
      <div className="buttons">
        <button
          type="button"
          className="outline with-label"
          data-a="answer"
          data-v="no"
          onClick={() => submit(false, false).catch(store.fail)}
        >
          <span>{consent ? '不发送' : q.type === 'clarify' ? '暂不补问' : q.type === 'dispatch' ? '取消分工' : '拒绝'}</span>
        </button>
        {q.type === 'permission' && q.canRemember && (
          <button
            type="button"
            className="outline with-label"
            data-a="answer"
            data-v="yes-remember"
            onClick={() => submit(true, true).catch(store.fail)}
          >
            <Icon name="CheckCheck" size={16} />
            <span>本会话允许此类</span>
          </button>
        )}
        <button
          type="button"
          className="primary with-label"
          data-a="answer"
          data-v="yes"
          onClick={() => submit(true, false).catch(store.fail)}
        >
          <Icon name="Check" size={16} />
          <span>{consent ? '确认发送' : q.type === 'dispatch' ? '开始分工' : q.type === 'clarify' ? '同意补问' : q.type === 'question' || q.type === 'decision' ? '确认回复' : '允许本次'}</span>
        </button>
      </div>
    </div>
  );
};

export const TaskDetailView: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const t = st.detail;
  if (!t) return null;

  const conn = store.conn(store.members.find((p) => p.id === t.member_id));
  const model = t.actualModel || t.model;
  const actual = t.actualModel
    ? modelFull({ model, effort: t.actualEffort || t.effort }, conn)
    : t.model
      ? `${modelFull({ model: t.model, effort: t.effort }, conn)} · 待确认`
      : '未标注模型';
  const items = (t.events || []).filter((e) => e.kind !== 'follow');
  const flow = t.handoff;
  const handoffLinks: Array<{ role: string; task: TaskBrief }> = flow
    ? [
        ...(flow.inputs || []).map((p) => ({ role: '依赖', task: p })),
        ...(flow.next || []).map((p) => ({ role: '后续', task: p })),
        ...(flow.source ? [{ role: '原任务', task: flow.source }] : []),
        ...(flow.questions || []).map((p) => ({ role: '补问', task: p })),
        ...(flow.review ? [{ role: '核验', task: flow.review }] : []),
      ]
    : [];

  return (
    <div className="detail-wrap">
      <div className="task-person">
        <Avatar agent={t} size={28} members={store.members} connections={st.connections} />
        <div>
          <b>{t.name}</b>
          <small>{actual}</small>
        </div>
      </div>
      <h3>{t.title}</h3>
      <div className="split status-line">
        <span className={`status-pill ${t.status}`}>{statusLabel(t.status)}</span>
        <time data-timer={t.started_at && !t.ended_at ? t.started_at : undefined}>
          {elapsed(t.started_at, t.ended_at)}
        </time>
      </div>

      <TaskQuestionBox store={store} task={t} />

      {t.usedContext?.fields?.length ? (
        <details className="ctx-used-card" data-key="used-ctx">
          <summary>
            已引用共享状态卡 · {t.usedContext.fields.map((k) => CONTEXT_NAMES[k] || k).join(' / ')}
          </summary>
          <div className="plain">{t.contextSnapshot?.text || '已注入本轮冻结快照'}</div>
        </details>
      ) : null}

      {t.audit && (
        <div className="ctx-trace">
          <Icon name="ShieldCheck" size={13} className="ready" />
          <span>
            API 外发审计：{t.audit.mode === 'confirmed' ? '已逐次确认' : '纯手写直连'} · 正文 {t.audit.body_length || 0} 字符 · {t.audit.attachments || 0} 项附件
          </span>
        </div>
      )}

      <div className="detail-section">
        <details open data-key="instruction">
          <summary>任务内容</summary>
          <div className="plain">{t.instruction}</div>
          {t.constraints && (
            <>
              <p><b>共同约束</b></p>
              <div className="plain">{t.constraints}</div>
            </>
          )}
          {!t.handoff && t.dependencies?.length ? <p className="hint">依赖 {t.dependencies.join('、')}</p> : null}
          {t.sent?.length ? <p className="hint">收到的材料 · {t.sent.map((f) => f.name).join('、')}</p> : null}
        </details>
      </div>

      {handoffLinks.length > 0 && (
        <div className="detail-section">
          <h4>任务交接</h4>
          {handoffLinks.map(({ role, task: target }, idx) => (
            <button
              key={`${role}-${target.id}-${idx}`}
              type="button"
              className="handoff-task"
              data-a="task"
              data-v={target.id}
              onClick={() => store.showPanel('activity', target.id)}
            >
              <span>
                {role}
                {target.number ? ` #${target.number}` : ''} · {target.name}
                {target.status ? ` · ${statusLabel(target.status)}` : ''}
              </span>
              <b className="clip">{target.title}</b>
              <Icon name="ChevronRight" size={14} />
            </button>
          ))}
        </div>
      )}

      {(items.length > 0 || t.events_has_more) && (
        <div className="detail-section">
          <h4>执行活动 · {t.events_total || items.length}</h4>
          {t.events_has_more && (
            <div style={{ marginBottom: 6 }}>
              <button
                type="button"
                className="compact outline with-label"
                data-a="detail-more"
                data-v={String(t.events_next_before || '')}
                onClick={() => store.loadMoreDetailEvents(Number(t.events_next_before) || 0).catch(store.fail)}
              >
                <Icon name="History" size={13} />
                <span>加载更早记录（剩余 {t.events_next_before} 条）</span>
              </button>
            </div>
          )}
          <div className="timeline">
            {items.map((e) => {
              const cls = e.status === 'failed' || e.kind === 'error' ? 'err' : e.kind === 'commandExecution' ? 'cmd' : e.kind === 'fileChange' ? 'edit' : '';
              return (
                <div className={`step ${cls}`} key={e.id}>
                  <Icon
                    name={e.status === 'running' ? 'Clock' : e.kind === 'error' ? 'TriangleAlert' : e.kind === 'commandExecution' ? 'Terminal' : e.kind === 'fileChange' ? 'Pencil' : 'Check'}
                    size={14}
                  />
                  <div className="grow">
                    {e.output ? (
                      <details data-key={e.id}>
                        <summary>{e.title}</summary>
                        <pre>{e.output}</pre>
                      </details>
                    ) : (
                      e.title
                    )}
                  </div>
                  <time>{shortTime(e.at)}</time>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(t.files || []).length > 0 && (
        <div className="detail-section">
          <h4>关联文件 · {t.files!.length}</h4>
          {t.files!.map((f) => <FileLine key={f} store={store} file={f} />)}
        </div>
      )}

      {t.diff && (
        <div className="detail-section">
          <details data-key="changes">
            <summary>任务 Diff</summary>
            <DiffBlock text={t.diff} />
          </details>
        </div>
      )}

      {t.error && <div className="notice">{t.error}</div>}

      {t.invalidQuestion && (
        <div className="notice">
          补问未派发，请核对原任务及成员会话。
          {t.unresolvedQuestion && <div className="plain">{t.unresolvedQuestion}</div>}
        </div>
      )}

      {t.clarification && (
        <div className="detail-section">
          <h4>主 Agent 补问</h4>
          <div className="plain">{t.clarification.title} · {t.clarification.question}</div>
        </div>
      )}

      {t.result && !t.clarification && !t.invalidQuestion && (
        <div className="detail-section">
          <h4>成员回复</h4>
          <div className="prose" dangerouslySetInnerHTML={{ __html: renderProseHtml(t.result) }} />
        </div>
      )}

      {t.plan?.length ? (
        <div className="detail-section">
          <h4>分工与执行顺序</h4>
          {t.plan.map((v, i) =>
            v.id ? (
              <button
                key={v.id}
                type="button"
                className="handoff-task"
                data-a="task"
                data-v={v.id}
                onClick={() => store.showPanel('activity', v.id!)}
              >
                <span>{v.review ? '含核验' : '执行'}{v.number ? ` #${v.number}` : ''} · {v.member}</span>
                <b className="clip">{v.title}</b>
                <Icon name="ChevronRight" size={14} />
              </button>
            ) : (
              <p key={i}>{v.member} · {v.title}</p>
            ),
          )}
        </div>
      ) : null}

      {t.verification && (
        <div className="detail-section">
          <details data-key="verify">
            <summary>主 Agent 核验</summary>
            <div className="prose" dangerouslySetInnerHTML={{ __html: renderProseHtml(t.verification) }} />
          </details>
        </div>
      )}

      {t.followups?.length ? (
        <div className="detail-section">
          <h4>补充要求</h4>
          {t.followups.map((f) => <FollowItemView key={f.id} store={store} item={f} />)}
        </div>
      ) : null}

      {t.usage?.totalTokens ? (
        <p className="hint">{Number(t.usage.totalTokens).toLocaleString()} tokens</p>
      ) : null}
    </div>
  );
};

export const TaskDetailFooter: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const t = st.detail;
  const [text, setText] = useState('');
  const [sync, setSync] = useState(false);

  useEffect(() => {
    if (!t) return;
    setText(st.config.save_drafts ? savedPref('task.' + t.id, '') : '');
    setSync(false);
  }, [t?.id]);

  if (!t) return null;
  const active = ['attention', 'running'].includes(t.status);
  const queued = t.status === 'queued';
  const canSync = t.phase !== 'watch' && t.kind !== 'api' && t.member_id !== st.room?.thread?.lead_id;
  const canHandoff = !store.busy && ['quota', 'blocked', 'failed'].includes(t.status) && store.members.length > 1;

  const handleSend = async () => {
    const ok = await store.sendMessage(true, text, sync);
    if (ok) setText('');
  };

  return (
    <>
      <div className="task-box">
        <textarea
          id="task-input"
          placeholder={`给 ${t.name} 补充要求…`}
          rows={2}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (st.config.save_drafts) savePref('task.' + t.id, e.target.value);
          }}
          onPaste={(e) => {
            if (e.clipboardData?.files?.length) {
              e.preventDefault();
              store.acceptFiles([...e.clipboardData.files], 'task').catch(store.fail);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && (e.ctrlKey || e.metaKey || st.config.enter_send)) {
              e.preventDefault();
              handleSend().catch(store.fail);
            }
          }}
        />
        <div className="split">
          {t.phase !== 'watch' && (
            <button
              type="button"
              className="icon-btn"
              data-a="task-attach"
              data-v=""
              data-tip="附加材料"
              onClick={() => store.openFilePicker('task')}
            >
              <Icon name="Plus" size={16} />
            </button>
          )}
          <label
            className="sync"
            data-tip="直达任务可能额外请求主 Agent 核验一次"
            style={!canSync ? { display: 'none' } : undefined}
          >
            <input type="checkbox" id="sync" disabled={!canSync} checked={sync} onChange={(e) => setSync(e.target.checked)} /> 同步给主 Agent
          </label>
          <button
            type="button"
            className="send icon-btn"
            data-a="task-send"
            data-v=""
            data-tip="发送补充"
            onClick={() => handleSend().catch(store.fail)}
          >
            <Icon name="ArrowUp" size={16} />
          </button>
        </div>
        <div id="task-files">
          {st.taskFiles.map((a) => (
            <button
              key={a.id}
              type="button"
              className="chip with-label"
              data-a="detach-task"
              data-v={a.id}
              data-tip="移除材料"
              onClick={() => store.detachTaskFile(a.id)}
            >
              <Icon name="X" size={16} />
              <span>{a.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="detail-buttons">
        {t.resolvedBy ? (
          <button
            type="button"
            className="compact with-label"
            data-a="show-run"
            data-v={t.resolvedBy}
            onClick={() => {
              store.setState({ runFilter: t.resolvedBy === store.runs[0]?.id ? '' : t.resolvedBy! });
              store.showPanel('activity');
            }}
          >
            <Icon name="ArrowRight" size={16} />
            <span>查看重试结果</span>
          </button>
        ) : active || (queued && t.phase === 'work') ? (
          <button
            type="button"
            className="compact danger with-label"
            data-a="stop-task"
            data-v={t.id}
            onClick={() => store.api('stop', { id: store.id, task_id: t.id }).catch(store.fail)}
          >
            <Icon name="Square" size={16} />
            <span>{t.driver === 'desktop' ? '停止跟踪' : '停止任务'}</span>
          </button>
        ) : !store.busy && t.status !== 'completed' && t.phase !== 'watch' ? (
          <button
            type="button"
            className="compact with-label"
            data-a="retry"
            data-v={t.id}
            onClick={() =>
              store.api('retry', { id: store.id, task_id: t.id })
                .then(() => { store.setState({ runFilter: '' }); store.showPanel('activity'); })
                .catch(store.fail)
            }
          >
            <Icon name="RotateCcw" size={16} />
            <span>重试任务</span>
          </button>
        ) : null}

        {t.recoverable && !store.busy && (
          <button
            type="button"
            className="compact with-label"
            data-a="recover-retry"
            data-v={t.id}
            onClick={async () => {
              try {
                await store.api('member', { id: store.id, action: 'update', member_id: t.member_id, reset: true });
                await store.api('retry', { id: store.id, task_id: t.id });
                store.setState({ runFilter: '' });
                store.showPanel('activity');
                store.notice('已新建底层会话并重新执行');
              } catch (e) { store.fail(e); }
            }}
          >
            <Icon name="RefreshCw" size={16} />
            <span>重置会话重试</span>
          </button>
        )}

        {canHandoff && (
          <button
            type="button"
            className="compact with-label"
            data-a="handoff"
            data-v={t.id}
            onClick={async () => {
              try {
                const pkt = await store.api('handoff.prepare', { id: store.id, task_id: t.id });
                if (!pkt.candidates?.length) { store.notice('会话中没有其他可转交成员，请先添加成员'); return; }
                store.openModal({ kind: 'handoff', packet: pkt });
              } catch (e) { store.fail(e); }
            }}
          >
            <Icon name="ArrowRight" size={16} />
            <span>转交成员</span>
          </button>
        )}

        {t.session_id && t.kind === 'codex' && (
          <button
            type="button"
            className="compact with-label"
            data-a="open-codex"
            data-v={t.session_id}
            onClick={() => store.api('codex.open', { session_id: t.session_id }).catch(store.fail)}
          >
            <Icon name="ExternalLink" size={16} />
            <span>打开原会话</span>
          </button>
        )}

        <button
          type="button"
          className="icon-btn"
          data-a="copy-task"
          data-v={t.id}
          data-tip="复制任务内容"
          onClick={() => store.copy(t.result || t.instruction || '').catch(store.fail)}
        >
          <Icon name="Copy" size={16} />
        </button>
      </div>
    </>
  );
};
