import React, { useEffect, useRef, useState } from 'react';
import { formatBytes } from '../../lib/helpers.ts';
import { Icon } from '../../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { SharedContext } from '../../types.ts';

export const CONTEXT_KEYS: Array<[keyof SharedContext, string]> = [
  ['goal', '核心目标'],
  ['decisions', '已确认决定'],
  ['contracts', '接口约定'],
  ['modified_files', '关联文件'],
  ['known_pitfalls', '注意事项'],
  ['todos', '后续事项'],
];

export const ContextPanel: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const ctx = st.room?.context || {};
  const rules = Array.isArray(st.projectRules) ? st.projectRules : [];
  const editKey = st.ctxEditKey as keyof SharedContext | '';

  const [draft, setDraft] = useState('');
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!editKey) return;
    const val = ctx[editKey];
    const text = Array.isArray(val) ? val.join('\n') : String(val || '');
    setDraft(text);
    requestAnimationFrame(() => {
      if (taRef.current) {
        taRef.current.focus();
        taRef.current.setSelectionRange(taRef.current.value.length, taRef.current.value.length);
      }
    });
  }, [editKey]);

  const isFilled = (k: keyof SharedContext) => {
    const v = ctx[k];
    return Array.isArray(v) ? v.some((x) => String(x || '').trim()) : !!String(v || '').trim();
  };

  const activeKeys = CONTEXT_KEYS.filter(([k]) => isFilled(k) || k === editKey);
  const emptyKeys = CONTEXT_KEYS.filter(([k]) => !isFilled(k) && k !== editKey);

  return (
    <div className="ctx-panel">
      {!activeKeys.length ? (
        <div className="ctx-empty">
          <Icon name="BookOpen" size={20} />
          <b>共享状态卡</b>
          <span>记录核心目标与约定，跨轮同步给成员</span>
        </div>
      ) : (
        activeKeys.map(([k, label]) => {
          const val = ctx[k];
          const text = Array.isArray(val) ? val.join('\n') : String(val || '');
          const isEditing = editKey === k;
          return (
            <section
              className="ctx-card"
              data-ctx-key={k}
              key={k}
              onDoubleClick={(e) => {
                if ((e.target as HTMLElement).closest('textarea, button')) return;
                if (!isEditing) store.setState({ ctxEditKey: k });
              }}
            >
              <div className="ctx-card-head">
                <b>{label}</b>
                {!isEditing && (
                  <button
                    type="button"
                    className="tiny icon-btn"
                    data-a="ctx-edit"
                    data-v={k}
                    aria-label="编辑"
                    data-tip="编辑"
                    onClick={() => store.setState({ ctxEditKey: k })}
                  >
                    <Icon name="Pencil" size={13} />
                  </button>
                )}
              </div>
              {isEditing ? (
                <div className="ctx-card-edit">
                  <textarea
                    ref={taRef}
                    data-ctx-field={k}
                    data-field={k}
                    rows={4}
                    placeholder={k === 'goal' ? '描述本轮核心目标…' : '每行一条记录…'}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') { e.preventDefault(); store.setState({ ctxEditKey: '' }); }
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        store.saveContextField(k, draft).catch(store.fail);
                      }
                    }}
                  />
                  <div className="ctx-card-edit-acts">
                    <button
                      type="button"
                      className="compact with-label"
                      data-a="ctx-cancel"
                      onClick={() => store.setState({ ctxEditKey: '' })}
                    >
                      <span>取消</span>
                    </button>
                    <button
                      type="button"
                      className="primary compact with-label"
                      data-a="ctx-save-field"
                      data-v={k}
                      onClick={() => store.saveContextField(k, draft).catch(store.fail)}
                    >
                      <Icon name="Check" size={13} />
                      <span>保存</span>
                    </button>
                  </div>
                </div>
              ) : k === 'goal' ? (
                <div className="ctx-card-text">{text}</div>
              ) : (
                <ul className="ctx-card-list">
                  {(Array.isArray(val) ? val : text.split('\n')).filter(Boolean).map((x, idx) => (
                    <li key={idx}>{x}</li>
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}

      {emptyKeys.length > 0 && (
        <div className="ctx-add-row">
          {emptyKeys.map(([k, label]) => (
            <button
              key={k}
              type="button"
              className="ctx-add-chip"
              data-a="ctx-edit"
              data-v={k}
              onClick={() => store.setState({ ctxEditKey: k })}
            >
              <Icon name="Plus" size={12} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}

      {rules.length > 0 && (
        <div className="ctx-rules-strip">
          <small>项目规则</small>
          {rules.map((r, i) => (
            <button
              key={r.path || i}
              type="button"
              className="row"
              data-a="preview-rule"
              data-v={String(i)}
              onClick={() => store.openModal({ kind: 'rule-preview', rule: r })}
            >
              <Icon name="BookOpen" size={16} />
              <span className="grow clip">{r.name}</span>
              <small>{formatBytes(r.bytes)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
