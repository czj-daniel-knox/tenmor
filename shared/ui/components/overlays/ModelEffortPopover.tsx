import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { effectiveEffort, effortLabel, isTopEffort } from '../../lib/helpers.ts';
import { Icon, ModelBrandIcon } from '../../lib/icons.tsx';
import type { StudioStore } from '../../store.ts';
import type { Connection, ModelOption, Participant, PopoverRect } from '../../types.ts';

interface Props {
  store: StudioStore;
  anchorRect: PopoverRect;
  participant: Partial<Participant>;
  connection: Connection;
  isDefault: boolean;
  mode: 'effort' | 'list';
  model: ModelOption | null;
}

export const ModelEffortPopover: React.FC<Props> = ({
  store,
  anchorRect,
  participant,
  connection,
  isDefault,
  mode,
  model,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ id: number; startX: number; onDot: boolean; moved: boolean; idx: number } | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: anchorRect.left, top: anchorRect.top });
  const [dragging, setDragging] = useState(false);

  const isEffort = mode === 'effort' && Boolean(model?.levels?.length);
  const levels = model?.levels || [];
  const curEffort = model
    ? (participant?.model === model.id
        ? effectiveEffort(participant, connection)
        : (model.defaultLevel && levels.includes(model.defaultLevel) ? model.defaultLevel : levels[0]))
    : '';
  const committedIdx = Math.max(0, levels.indexOf(curEffort));
  const [previewIdx, setPreviewIdx] = useState(committedIdx);

  useEffect(() => {
    setPreviewIdx(committedIdx);
  }, [committedIdx, model?.id, mode]);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const mw = menu.offsetWidth || 236;
    const mh = menu.offsetHeight || 106;
    const x = Math.max(8, Math.min(window.innerWidth - mw - 8, Math.min(anchorRect.left, anchorRect.right - mw / 5)));
    const above = anchorRect.top > window.innerHeight * 0.52 && anchorRect.top > mh + 8;
    const y = Math.max(8, Math.min(window.innerHeight - mh - 8, above ? anchorRect.top - mh - 6 : anchorRect.bottom + 6));
    setPos({ left: x, top: y });
  }, [anchorRect, mode, model?.id, levels.length]);

  const activeIdx = Math.max(0, Math.min(Math.max(0, levels.length - 1), previewIdx));
  const activeLevel = levels[activeIdx] || '';
  const frac = levels.length > 1 ? activeIdx / (levels.length - 1) : 1;
  const ultra = isTopEffort(model, activeLevel);

  const idxFromClientX = (clientX: number) => {
    const track = trackRef.current;
    if (!track || levels.length < 2) return 0;
    const r = track.getBoundingClientRect();
    const usable = Math.max(1, r.width - 28);
    const f = Math.max(0, Math.min(1, (clientX - r.left - 14) / usable));
    return Math.round(f * (levels.length - 1));
  };

  if (isEffort && model) {
    return (
      <div
        ref={menuRef}
        className={`popover effort-pop${ultra ? ' is-ultra' : ''}`}
        role="dialog"
        style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      >
        <div className="effort-top-bar">
          <button
            type="button"
            className="effort-model-switch"
            data-a="model-open-list"
            data-tip="切换模型"
            onClick={() => store.switchModelPopoverMode('list')}
          >
            <span className="effort-level-title" id="effort-cur-label">
              {effortLabel(model, activeLevel)}
            </span>
            <span className="effort-model-sub">
              <span className="clip">{model.name || model.id}</span>
              <Icon name="ChevronRight" size={11} />
            </span>
          </button>
          <div className="effort-warn-note" id="effort-warn-note">
            使用额度消耗更快
          </div>
        </div>

        <div className="effort-pill-row">
          <div
            ref={trackRef}
            className={`effort-pill-track${dragging ? ' dragging' : ''}`}
            onPointerDown={(e) => {
              if (e.button !== 0 || levels.length < 2) return;
              const onDot = !!(e.target as HTMLElement).closest('.effort-dot-btn');
              const drag = { id: e.pointerId, startX: e.clientX, onDot, moved: false, idx: activeIdx };
              dragRef.current = drag;
              if (!onDot) {
                const idx = idxFromClientX(e.clientX);
                drag.idx = idx;
                setPreviewIdx(idx);
                setDragging(true);
                e.currentTarget.setPointerCapture?.(e.pointerId);
              }
            }}
            onPointerMove={(e) => {
              const drag = dragRef.current;
              if (!drag || drag.id !== e.pointerId) return;
              if (!drag.moved && Math.abs(e.clientX - drag.startX) >= 5) {
                drag.moved = true;
                setDragging(true);
                e.currentTarget.setPointerCapture?.(e.pointerId);
              }
              if (drag.moved || !drag.onDot) {
                const idx = idxFromClientX(e.clientX);
                if (idx !== drag.idx) {
                  drag.idx = idx;
                  setPreviewIdx(idx);
                }
              }
            }}
            onPointerUp={(e) => {
              const drag = dragRef.current;
              if (!drag || drag.id !== e.pointerId) return;
              dragRef.current = null;
              setDragging(false);
              if (drag.moved || !drag.onDot) {
                const v = levels[drag.idx];
                if (v !== undefined) store.applyEffortLevel(v, true).catch(store.fail);
              }
            }}
            onPointerCancel={() => {
              dragRef.current = null;
              setDragging(false);
            }}
          >
            <div className="effort-pill-fill" style={{ width: `calc(28px + (100% - 28px) * ${frac})` }}>
              <div className="effort-pill-stars" />
            </div>
            <div className="effort-pill-dots">
              {levels.map((v, i) => (
                <button
                  key={v}
                  type="button"
                  className={`effort-dot-btn ${i === activeIdx ? 'active' : i < activeIdx ? 'passed' : ''}`}
                  data-a="level"
                  data-v={v}
                  data-idx={i}
                  data-tip={effortLabel(model, v)}
                  onClick={() => {
                    setPreviewIdx(i);
                    store.applyEffortLevel(v, true).catch(store.fail);
                  }}
                >
                  <i />
                </button>
              ))}
            </div>
            <div className="effort-pill-thumb" style={{ left: `calc(14px + (100% - 28px) * ${frac})` }} />
            <input
              type="range"
              className="effort-range"
              min={0}
              max={Math.max(0, levels.length - 1)}
              step={1}
              value={activeIdx}
              aria-label="推理强度"
              onChange={(e) => {
                const idx = Number(e.target.value);
                setPreviewIdx(idx);
                const v = levels[idx];
                if (v !== undefined) store.applyEffortLevel(v, true).catch(store.fail);
              }}
            />
          </div>

          {levels.length >= 2 && (
            <button
              type="button"
              className={`effort-max-btn ${ultra ? 'on' : ''}`}
              data-a="effort-max"
              data-tip={`切换最高强度（${effortLabel(model, levels[levels.length - 1])}）`}
              onClick={() => {
                const top = levels[levels.length - 1];
                const next =
                  activeLevel === top
                    ? (model.defaultLevel && levels.includes(model.defaultLevel)
                        ? model.defaultLevel
                        : levels[Math.max(0, levels.length - 2)])
                    : top;
                store.applyEffortLevel(next, true).catch(store.fail);
              }}
            >
              <Icon name="Infinity" size={13} />
            </button>
          )}
        </div>
      </div>
    );
  }

  const list = connection.models || [];
  return (
    <div
      ref={menuRef}
      className="popover model-pop"
      role="dialog"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
    >
      <h5>{connection.name}</h5>
      <div className="model-scroll">
        {list.length > 0 ? (
          list.map((m, i) => {
            const active = m.id === participant?.model;
            const eff = active ? effectiveEffort(participant, connection) : '';
            const isTop = active && isTopEffort(m, eff);
            return (
              <button
                key={m.id}
                type="button"
                className={`model-item ${active ? 'active-model' : ''}`}
                data-a="model-item"
                data-v={String(i)}
                data-idx={i}
                data-tip={m.id}
                onClick={() => store.selectModelItem(m).catch(store.fail)}
              >
                <ModelBrandIcon model={m.id || m.name} fallbackAgent={connection} size={17} connections={store.state.connections} />
                <span className="clip grow">{m.name || m.id}</span>
                {active && eff && <small className={`cur-effort ${isTop ? 'ultra' : ''}`}>{effortLabel(m, eff)}</small>}
                {active && <Icon name="Check" size={16} className="accent" />}
              </button>
            );
          })
        ) : (
          <p className="hint">暂无可用模型</p>
        )}
      </div>
      <button
        type="button"
        className="row"
        data-a="connections"
        onClick={() => {
          store.closePopover();
          store.openSettings('connections');
        }}
      >
        <Icon name="SlidersHorizontal" size={16} />
        <span className="grow clip">管理连接</span>
      </button>
      {!isDefault && ['codex', 'antigravity'].includes(connection.kind) && (
        <button
          type="button"
          className="row"
          data-a="usage"
          onClick={() => {
            store.closePopover();
            store.openUsageModal();
          }}
        >
          <Icon name="Activity" size={16} />
          <span className="grow clip">查看额度</span>
        </button>
      )}
    </div>
  );
};
