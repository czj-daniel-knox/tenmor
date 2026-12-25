import React from 'react';
import { modelFull } from '../../lib/helpers.ts';
import { Avatar, Icon } from '../../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';

export const MembersModal: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const thread = st.room?.thread;
  const members = store.members;
  if (!thread) return null;

  return (
    <>
      <div className="member-list">
        {members.map((p) => {
          const c = store.conn(p);
          const lead = thread.lead_id === p.id;
          return (
            <div className="member-line" key={p.id}>
              <Avatar agent={p} size={30} members={members} connections={st.connections} />
              <div className="grow">
                <div className="person-name">
                  <strong className="clip">{p.name}</strong>
                  {lead ? <small>主 Agent</small> : p.id === thread.pending_lead_id ? <small>下一轮主持</small> : null}
                  <button
                    type="button"
                    className="tiny icon-btn"
                    data-a="rename-member"
                    data-v={p.id}
                    data-tip="修改称呼"
                    onClick={() =>
                      store.renameDialog('修改会话内的称呼', p.name, (name) =>
                        store.changeMember({ action: 'update', member_id: p.id, name }),
                      )
                    }
                  >
                    <Icon name="Pencil" size={13} />
                  </button>
                </div>
                <button
                  type="button"
                  className="member-model"
                  data-a="member-model"
                  data-v={p.id}
                  onClick={(e) => store.openModelPopover(e.currentTarget, p, c, false, `member-model:${p.id}`).catch(store.fail)}
                >
                  <span className="clip">
                    {!c || c.disabled ? '连接已移除' : `${p.name !== c.name ? `${c.name} · ` : ''}${modelFull(p, c)}`}
                  </span>
                  <Icon name="ChevronDown" size={12} />
                </button>
                {p.kind === 'api' && <small>API 模型 · 仅提供分析与建议</small>}
              </div>
              <button
                type="button"
                className="icon-btn"
                data-a="mention"
                data-v={p.id}
                data-tip="直接提及"
                onClick={() => {
                  store.closeAll();
                  store.insertText(`@${p.name} `);
                }}
              >
                <Icon name="AtSign" size={16} />
              </button>
              <button
                type="button"
                className="icon-btn"
                data-a="member-more"
                data-v={p.id}
                data-tip="成员操作"
                onClick={(e) => store.openMenuPopover('member-more', e.currentTarget, { memberId: p.id }, { triggerKey: `member-more:${p.id}` })}
              >
                <Icon name="Ellipsis" size={16} />
              </button>
            </div>
          );
        })}
      </div>

      {store.busy && <p className="hint">当前轮沿用开始时的成员和模型。修改从下一轮生效。</p>}

      <div className="split">
        <button
          type="button"
          className="outline with-label"
          data-a="add-member"
          onClick={(e) => store.openMenuPopover('add-member', e.currentTarget, {}, { triggerKey: 'add-member:' })}
        >
          <Icon name="Plus" size={16} />
          <span>添加成员</span>
        </button>
        <button
          type="button"
          className="compact with-label"
          data-a="connections"
          onClick={() => store.openSettings('connections')}
        >
          <Icon name="Plug" size={16} />
          <span>管理连接</span>
        </button>
      </div>
    </>
  );
};
