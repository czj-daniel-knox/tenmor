import React, { useLayoutEffect, useRef, useState } from 'react';
import { capability, currentPreset, effectiveApproval, permissionPresets } from '../../../policy.mjs';
import { Avatar, Icon } from '../../lib/icons.tsx';
import { APPROVAL_MENU_ITEMS, approvalScopeOf, scopeOf, SHORT_APPROVAL_LABEL } from '../../lib/policy-ui.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { PopoverRect } from '../../types.ts';

export const PermissionPopover: React.FC<{ store: StudioStore; anchorRect: PopoverRect }> = ({ store, anchorRect }) => {
  const st = useStoreState(store);
  const mainRef = useRef<HTMLDivElement | null>(null);
  const subRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const [pos, setPos] = useState({ left: anchorRect.left, top: anchorRect.top });
  const [subState, setSubState] = useState<{ memberId: string; rowTop: number } | null>(null);
  const [subPos, setSubPos] = useState({ left: 0, top: 0 });

  const mode = scopeOf(st);
  const ap = approvalScopeOf(st);
  const activePreset = currentPreset(mode, ap);
  const members = store.members;
  const localMembers = members.filter((p) => p.kind !== 'api');

  useLayoutEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const mw = el.offsetWidth || 216;
    const mh = el.offsetHeight || 220;
    const left = Math.max(8, Math.min(window.innerWidth - mw - 8, Math.min(anchorRect.left, anchorRect.right - mw / 5)));
    const above = anchorRect.top > window.innerHeight * 0.55 && anchorRect.top > mh;
    const top = Math.max(8, Math.min(window.innerHeight - mh - 8, above ? anchorRect.top - mh - 6 : anchorRect.bottom + 6));
    setPos({ left, top });
  }, [anchorRect, localMembers.length]);

  useLayoutEffect(() => {
    if (!subState || !mainRef.current || !subRef.current) return;
    const mr = mainRef.current.getBoundingClientRect();
    const sw = subRef.current.offsetWidth || 146;
    const sh = subRef.current.offsetHeight || 168;
    const rightX = mr.right + 4;
    const leftX = mr.left - sw - 4;
    const x = rightX + sw <= window.innerWidth - 8 ? rightX : leftX >= 8 ? leftX : Math.max(8, window.innerWidth - sw - 8);
    const y = Math.max(8, Math.min(window.innerHeight - sh - 8, subState.rowTop - 8));
    setSubPos({ left: x, top: y });
  }, [subState, pos]);

  const clearHide = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const scheduleHide = (delay = 180) => {
    clearHide();
    hideTimerRef.current = window.setTimeout(() => setSubState(null), delay);
  };

  const core: Array<[string, string, string]> = [
    ['standard', '请求批准', '修改与命令先询问'],
    ['auto-edit', '常规自主', '工作区内自动放行'],
    ['full-auto', '完全自主', '全程自动执行'],
  ];

  const modeChips: Array<[string, string, string]> = [
    ['read-only', 'Eye', '只读审查'],
    ['worktree', 'GitBranch', '独立工作树'],
  ];

  const activeSubMember = subState ? localMembers.find((m) => m.id === subState.memberId) : null;

  return (
    <>
      <div
        ref={mainRef}
        className="popover permission"
        role="dialog"
        style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      >
        <h5>统一权限</h5>
        {core.map(([pid, lbl, brief]) => (
          <button
            key={pid}
            type="button"
            className="row"
            data-a="set-permission-preset"
            data-v={pid}
            data-tip={brief}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') scheduleHide(120); }}
            onClick={() => {
              store.closePopover();
              store.setPermissionPreset(pid).catch(store.fail);
            }}
          >
            <span className="grow">{lbl}</span>
            {activePreset.id === pid && <Icon name="Check" size={16} className="accent" />}
          </button>
        ))}

        <div className="perm-modes">
          {modeChips.map(([pid, ico, lbl]) => {
            const pr = permissionPresets.find((x: any) => x.id === pid)!;
            const accessList = members.map((p) => ({
              p,
              access: capability(p, pr.mode, store.conn(p), pr.approval),
            }));
            const unsupported = accessList.filter(({ access, p }) => !access.allowed && p.kind !== 'api');
            const disabled = members.length > 0 && !accessList.some(({ access, p }) => access.allowed && p.kind !== 'api');
            const tip = unsupported.length
              ? `${pr.brief}（暂不支持：${unsupported.map((x) => x.p.name).join('、')}）`
              : pr.brief;
            return (
              <button
                key={pid}
                type="button"
                className={`perm-mode-chip ${activePreset.id === pid ? 'on' : ''}`}
                data-a="set-permission-preset"
                data-v={pid}
                data-tip={tip}
                disabled={disabled}
                onPointerEnter={(e) => { if (e.pointerType === 'mouse') scheduleHide(120); }}
                onClick={() => {
                  store.closePopover();
                  store.setPermissionPreset(pid).catch(store.fail);
                }}
              >
                <Icon name={ico} size={13} />
                <span>{lbl}</span>
              </button>
            );
          })}
        </div>

        {localMembers.length > 0 && (
          <>
            <hr />
            <h5>成员单独设置</h5>
            {localMembers.map((p) => {
              const c = store.conn(p);
              const effAp = effectiveApproval(p, st.room?.thread, st.config);
              const a = capability(p, mode, c, effAp);
              const canOverride = !(p.kind === 'antigravity' && (p.driver === 'desktop' || (!p.driver && c?.transport === 'desktop')));
              const curVal = p.approval_policy || 'inherit';
              const curText = SHORT_APPROVAL_LABEL[curVal] || '跟随';
              const openSub = (el: HTMLElement) => {
                if (!canOverride) return;
                clearHide();
                setSubState({ memberId: p.id, rowTop: el.getBoundingClientRect().top });
              };
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`perm-member-row capability${subState?.memberId === p.id ? ' hovered' : ''}`}
                  data-a={canOverride ? 'perm-member' : undefined}
                  data-v={canOverride ? p.id : undefined}
                  data-member={p.id}
                  data-tip={a.note}
                  disabled={!canOverride}
                  onPointerEnter={(e) => { if (e.pointerType === 'mouse') openSub(e.currentTarget); }}
                  onClick={(e) => openSub(e.currentTarget)}
                >
                  <Avatar agent={p} size={18} members={members} connections={st.connections} />
                  <span className="grow clip">{p.name}</span>
                  <small>{curText}</small>
                  {canOverride && <Icon name="ChevronRight" size={13} />}
                </button>
              );
            })}
          </>
        )}
      </div>

      {activeSubMember && (
        <div
          ref={subRef}
          className="popover perm-sub-pop"
          role="menu"
          style={{ left: `${subPos.left}px`, top: `${subPos.top}px` }}
          onPointerEnter={clearHide}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') scheduleHide(200); }}
        >
          <h5>{activeSubMember.name}</h5>
          {APPROVAL_MENU_ITEMS.map(([k, lbl]) => {
            const cur = activeSubMember.approval_policy || 'inherit';
            return (
              <button
                key={k}
                type="button"
                className="row"
                data-a="set-member-approval"
                data-v={`${activeSubMember.id}|${k}`}
                onClick={() => store.setMemberApproval(activeSubMember.id, k).catch(store.fail)}
              >
                <span className="grow">{lbl}</span>
                {cur === k && <Icon name="Check" size={16} className="accent" />}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
};
