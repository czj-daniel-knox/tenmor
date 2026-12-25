// @ts-check
import { uid, now } from '../../../shared/io.mjs';
import { compact } from '../routing.mjs';

export const stamp = () => ({ created_at: now(), updated_at: now() });

/**
 * @param {unknown} s
 */
export const label = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 68);

/**
 * @param {any} e
 */
export const isQuotaError = (e) => Boolean(e?.quota || /rate.?limit|usage.?limit|quota|额度不足|配额|429\b/i.test(String(e?.message || '')));

/**
 * 创建调度任务对象并挂载至所属轮次。
 * @param {any} run
 * @param {any} member
 * @param {string} phase
 * @param {string} title
 * @param {string} instruction
 * @param {string[]} [wanted]
 * @returns {Record<string, any>}
 */
export function makeJob(run, member, phase, title, instruction, wanted = []) {
  /** @type {Record<string, any>} */
  const task = {
    id: uid('job'),
    run_id: run.id,
    phase,
    member_id: member.id,
    name: member.name,
    kind: member.kind,
    model: member.model,
    effort: member.effort,
    title,
    step: '等待执行',
    instruction,
    wanted,
    status: 'queued',
    files: /** @type {string[]} */ ([]),
    ...stamp(),
  };
  run.tasks.push(task);
  return task;
}

/**
 * 将末尾未被依赖的主控任务安全后移至队尾，便于在同一底层会话内合并最终核验而省去额外往返。
 * @param {{ tasks: any[] }} parsed
 * @param {any} member
 * @param {string} planSessionId
 */
export function reorderTrailingLeadTask(parsed, member, planSessionId) {
  if (!(parsed.tasks.length > 1 && planSessionId && member.driver !== 'desktop')) return;
  const depended = new Set(parsed.tasks.flatMap((t) => t.deps));
  let leadIdx = -1;
  for (let i = parsed.tasks.length - 1; i >= 0; i -= 1) {
    if (parsed.tasks[i].member.id === member.id && !depended.has(i)) {
      leadIdx = i;
      break;
    }
  }
  if (leadIdx >= 0 && leadIdx < parsed.tasks.length - 1) {
    const order = parsed.tasks.map((_, i) => i).filter((i) => i !== leadIdx).concat(leadIdx);
    const pos = new Map(order.map((oldIdx, newIdx) => [oldIdx, newIdx]));
    parsed.tasks = order.map((i) => ({
      ...parsed.tasks[i],
      deps: parsed.tasks[i].deps.map((/** @type {number} */ d) => pos.get(d)),
    }));
  }
}

/**
 * 生成「派单前确认（confirm）」模式下的分工审批明细文本。
 * @param {any[]} work
 * @param {any} run
 * @param {any[]} attachments
 */
export function buildDispatchConfirmDetail(work, run, attachments) {
  const detail = work.map((t, i) => {
    const inputs = (t.deps || []).map((/** @type {number} */ n) => '#' + work[n].number + ' ' + work[n].name);
    const files = t.kind === 'api' ? [] : (t.attachmentIndices || []).map((/** @type {number} */ n) => attachments[n - 1].name);
    return [
      `${i + 1}. ${t.name} · 任务 #${t.number}${t.canMergeReview ? ' · 含最终核验' : ''}`,
      t.instruction,
      inputs.length ? '依赖 ' + inputs.join('、') : '',
      files.length ? '材料 · ' + files.join('、') : '',
      t.kind === 'api' ? '模型服务仅供咨询，正文和材料将另行确认。' : '',
    ].filter(Boolean).join('\n');
  });
  return ['按以下顺序执行。任务编号沿用原计划。', run.constraints, ...detail].filter(Boolean).join('\n\n');
}

/**
 * 为受阻/限流/失败任务生成可编辑的交接包，便于用户一键转交另一位成员继续推进。
 * @param {{ thread: any, task: any, run: any }} params
 */
export function buildHandoffPacket({ thread, task, run }) {
  /** @type {Record<string, string>} */
  const statusLabels = {
    quota: '等待额度',
    blocked: '受阻',
    failed: '执行失败',
    cancelled: '已停止',
    paused: '已暂停',
    attention: '待我处理',
    completed: '已完成',
  };
  const statusText = statusLabels[task.status] || task.status;
  const numTag = task.number ? ` #${task.number}` : '';
  const parts = [
    `【任务交接】接续原任务${numTag}「${task.title}」（原成员：${task.name}，状态：${statusText}）`,
    `原始目标：\n${task.instruction}`,
    run.constraints ? `共同约束：\n${run.constraints}` : '',
    task.files?.length ? `原成员已涉及文件：\n- ${task.files.join('\n- ')}` : '',
    task.issues?.length ? `已观察到的失败证据：\n- ${task.issues.join('\n- ')}` : '',
    task.error ? `受阻/中断原因：\n${task.error}` : '',
    task.result ? `原成员已有部分输出（仅供参考，需自行核验）：\n${compact(task.result, 3000)}` : '',
    '请基于以上事实接手完成剩余工作并自跑验证。',
  ].filter(Boolean);
  const candidates = (thread.participants || [])
    .filter((/** @type {any} */ p) => p.id !== task.member_id)
    .map((/** @type {any} */ p) => ({ id: p.id, name: p.name, kind: p.kind, model: p.model }));
  return {
    task_id: task.id,
    run_id: run.id,
    title: task.title,
    from_member: task.name,
    status: task.status,
    text: parts.join('\n\n'),
    candidates,
  };
}
