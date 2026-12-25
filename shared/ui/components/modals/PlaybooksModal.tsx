import React, { useState } from 'react';
import { EmptyMini, Icon } from '../../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { PlaybookStep } from '../../types.ts';

const CAT_NAMES: Record<string, string> = { research: '调研', media: '音视频', document: '文档', code: '开发', custom: '自定义' };

export const PlaybooksModal: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const [topic, setTopic] = useState('');
  const list = st.playbooks || [];
  const hasHiddenOrMod = list.filter((x) => x.builtin && !x.modified).length < 4;

  return (
    <>
      <div className="pb-top-bar">
        <div className="grow">
          <input
            id="pb-topic"
            autoComplete="off"
            placeholder="输入本次任务主题（可选）"
            aria-label="输入本次任务主题（可选）"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            autoFocus
          />
        </div>
        <button
          type="button"
          className="primary compact with-label"
          data-a="pb-new"
          onClick={() => store.openPlaybookEditor(null)}
        >
          <Icon name="Plus" size={14} />
          <span>新建</span>
        </button>
      </div>

      <div style={{ marginTop: 8 }}>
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
                <button
                  type="button"
                  className="outline compact with-label"
                  data-a="pb-use"
                  data-v={pb.id}
                  data-tip="套用到输入框"
                  onClick={() => store.usePlaybook(pb.id, topic.trim()).catch(store.fail)}
                >
                  <Icon name="ArrowUp" size={13} />
                  <span>套用</span>
                </button>
              </div>
              {pb.description && !pb.description.includes('→') && <p>{pb.description}</p>}
              <div className="pb-steps-mini">
                {(pb.steps || []).map((step, i) => <span key={i}>{i + 1}. {step.title}</span>)}
              </div>
            </div>
          ))
        ) : (
          <EmptyMini icon="BookOpen" title="暂无协作剧本" note="点击右上角「新建」创建，或恢复默认剧本" />
        )}
      </div>

      {hasHiddenOrMod && (
        <div className="buttons" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="compact with-label"
            data-a="pb-restore"
            onClick={() => store.restorePlaybooks().catch(store.fail)}
          >
            <Icon name="RotateCcw" size={13} />
            <span>恢复默认剧本</span>
          </button>
        </div>
      )}
    </>
  );
};

export const PlaybookEditorModal: React.FC<{
  store: StudioStore;
  initialDraft: { id: string; name: string; category: string; description: string; steps: PlaybookStep[] };
}> = ({ store, initialDraft }) => {
  const [name, setName] = useState(initialDraft.name);
  const [category, setCategory] = useState(initialDraft.category);
  const [description, setDescription] = useState(initialDraft.description);
  const [steps, setSteps] = useState<PlaybookStep[]>(initialDraft.steps);

  const cats = [['custom', '自定义'], ['research', '调研'], ['media', '音视频'], ['document', '文档'], ['code', '开发']];
  const vmodes: Array<['human' | 'command' | 'none', string]> = [['human', '人工审阅'], ['command', '命令检验'], ['none', '直接交付']];

  const updateStep = (idx: number, patch: Partial<PlaybookStep>) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const moveStep = (idx: number, delta: number) => {
    setSteps((prev) => {
      const to = idx + delta;
      if (to < 0 || to >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[to]] = [copy[to], copy[idx]];
      return copy;
    });
  };

  return (
    <>
      <div className="pb-edit-head">
        <label style={{ margin: 0 }}>
          剧本名称
          <input
            id="pb-ed-name"
            autoComplete="off"
            placeholder="如：周报整理与发布流程"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </label>
        <div className="pb-cat-row">
          <small style={{ color: 'var(--muted)', fontSize: 12 }}>分类</small>
          <div className="wb-filters">
            {cats.map(([k, n]) => (
              <button
                key={k}
                type="button"
                className={`wb-chip ${category === k ? 'on' : ''}`}
                data-a="pb-set-cat"
                data-v={k}
                onClick={() => setCategory(k)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      </div>

      <label style={{ marginBottom: 10 }}>
        简短说明（可选）
        <input
          id="pb-ed-desc"
          autoComplete="off"
          placeholder="适用场景或协作说明"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>

      <div className="pb-step-list">
        {steps.map((st, i) => (
          <div className="pb-step-card" key={i}>
            <div className="pb-step-head">
              <span>步骤 {i + 1}</span>
              <span className="grow" />
              {i > 0 && (
                <button type="button" className="tiny icon-btn" data-a="pb-step-up" data-v={String(i)} data-tip="上移步骤" onClick={() => moveStep(i, -1)}>
                  <Icon name="ChevronUp" size={13} />
                </button>
              )}
              {i < steps.length - 1 && (
                <button type="button" className="tiny icon-btn" data-a="pb-step-down" data-v={String(i)} data-tip="下移步骤" onClick={() => moveStep(i, 1)}>
                  <Icon name="ChevronDown" size={13} />
                </button>
              )}
              {steps.length > 1 && (
                <button
                  type="button"
                  className="tiny icon-btn"
                  data-a="pb-step-del"
                  data-v={String(i)}
                  data-tip="删除步骤"
                  onClick={() => setSteps((prev) => prev.filter((_, idx) => idx !== i))}
                >
                  <Icon name="Trash2" size={13} />
                </button>
              )}
            </div>
            <div className="pb-step-row">
              <input
                className="pb-st-title"
                placeholder="步骤标题（如：资料调研与汇总）"
                value={st.title || ''}
                onChange={(e) => updateStep(i, { title: e.target.value })}
              />
              <input
                className="pb-st-role"
                placeholder="建议角色"
                value={st.role || ''}
                onChange={(e) => updateStep(i, { role: e.target.value })}
              />
            </div>
            <div className="pb-step-row2">
              <input
                className="pb-st-art"
                placeholder="预期产物路径或文件名（可选）"
                value={st.expected_artifact || ''}
                onChange={(e) => updateStep(i, { expected_artifact: e.target.value })}
              />
              <div className="wb-tabs">
                {vmodes.map(([k, n]) => (
                  <button
                    key={k}
                    type="button"
                    className={`wb-tab ${st.verify_mode === k ? 'on' : ''}`}
                    data-a="pb-set-verify"
                    data-v={`${i}:${k}`}
                    onClick={() => updateStep(i, { verify_mode: k })}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              className="pb-st-inst"
              placeholder="具体要求与交接说明…"
              value={st.instruction || ''}
              onChange={(e) => updateStep(i, { instruction: e.target.value })}
            />
          </div>
        ))}
      </div>

      {steps.length < 8 && (
        <button
          type="button"
          className="pb-add-step"
          data-a="pb-step-add"
          onClick={() =>
            setSteps((prev) => [...prev, { title: '', role: '协作成员', instruction: '', expected_artifact: '', verify_mode: 'human' }])
          }
        >
          <Icon name="Plus" size={14} />
          <span>添加协作步骤（{steps.length}/8）</span>
        </button>
      )}

      <div className="buttons">
        <button type="button" className="outline with-label" data-a="close-dialog" onClick={store.closeModal}>
          <span>取消</span>
        </button>
        <button
          type="button"
          className="primary with-label"
          data-a="pb-save"
          onClick={() => store.savePlaybook({ id: initialDraft.id, name, category, description, steps }).catch(store.fail)}
        >
          <Icon name="Check" size={16} />
          <span>保存剧本</span>
        </button>
      </div>
    </>
  );
};
