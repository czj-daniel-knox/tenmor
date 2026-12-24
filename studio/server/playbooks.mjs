import path from 'node:path';
import { check, read, write, uid, now, validId } from '../../shared/io.mjs';

/**
 * 轻量结构化协作剧本（Playbooks）：
 * 聚焦「角色 + 顺序 + 输入材料 + 预期产物 + 验收方式」，不引入独立 DSL 或复杂节点引擎。
 */
export const BUILTIN_PLAYBOOKS = [
  {
    id: 'builtin-research-write',
    name: '深度调研与研报写作',
    category: 'research',
    description: '调研搜集 → 资料结构化整理 → 撰写成稿 → 事实与逻辑复核',
    builtin: true,
    steps: [
      { title: '资料调研与证据采集', role: '调研成员', instruction: '围绕主题检索、读取相关资料并列出带来源的结构化要点清单', expected_artifact: 'research-notes.md', verify_mode: 'human' },
      { title: '报告撰稿与图表整理', role: '撰稿成员', instruction: '基于调研要点输出完整中文报告与关键数据表格', expected_artifact: 'report.md', verify_mode: 'human' },
      { title: '交叉核验与终稿定型', role: '主控审阅', instruction: '核对数据出处、逻辑一致性与排版规范并交付终稿', expected_artifact: 'report.md', verify_mode: 'human' },
    ],
  },
  {
    id: 'builtin-media-video',
    name: '音视频内容制作流水线',
    category: 'media',
    description: '分镜脚本 → 画面/配音素材制作 → 成片合成 → 审片与时间点返工',
    builtin: true,
    steps: [
      { title: '分镜与口播脚本', role: '策划成员', instruction: '撰写带时长标注、画面描述与旁白的分镜脚本', expected_artifact: 'script.md', verify_mode: 'human' },
      { title: '配音与视觉素材准备', role: '素材成员', instruction: '按分镜生成或整理配音音频与配图素材文件', expected_artifact: 'assets/', verify_mode: 'human' },
      { title: '成片合成与审片交付', role: '合成与主控', instruction: '按素材清单合成成片并交由用户在产物工作台逐段审片确认', expected_artifact: 'output.mp4', verify_mode: 'human' },
    ],
  },
  {
    id: 'builtin-doc-polish',
    name: '专业文档起草与精修',
    category: 'document',
    description: '起草初稿 → 段落批注审阅 → 定向修订 → 外部 Word/VS Code 终校定稿',
    builtin: true,
    steps: [
      { title: '结构化起草初稿', role: '起草成员', instruction: '按格式与读者对象输出文档初稿', expected_artifact: 'draft.md', verify_mode: 'human' },
      { title: '独立审阅与修订', role: '审校成员', instruction: '检查表述准确度、格式一致性与遗漏项并修订', expected_artifact: 'draft.md', verify_mode: 'human' },
      { title: '用户审阅与定稿', role: '主控交付', instruction: '整理变更摘要，供用户在产物工作台预览或用 Word / VS Code 终校确认', expected_artifact: 'final.docx', verify_mode: 'human' },
    ],
  },
  {
    id: 'builtin-code-delivery',
    name: '软件功能开发与验收',
    category: 'code',
    description: '模块实现 → 自动化测试 → 交叉审阅 → 构建验证与交付',
    builtin: true,
    steps: [
      { title: '核心代码实现', role: '开发成员', instruction: '按约定接口与规范完成代码实现', expected_artifact: 'src/', verify_mode: 'command' },
      { title: '测试覆盖与验证', role: '测试成员', instruction: '补充单元测试/回归测试并执行验证命令，附真实退出码与输出', expected_artifact: 'tests/', verify_mode: 'command' },
      { title: '代码审阅与终审交付', role: '主控审阅', instruction: '复核变更 Diff、核验全部测试通过后统一汇报交付', expected_artifact: 'diff', verify_mode: 'command' },
    ],
  },
];

export class PlaybookStore {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'playbooks.json');
  }

  _readState() {
    const raw = read(this.file, null);
    if (Array.isArray(raw)) return { items: raw, hidden_builtins: [] };
    if (raw && typeof raw === 'object') {
      return {
        items: Array.isArray(raw.items) ? raw.items : [],
        hidden_builtins: Array.isArray(raw.hidden_builtins) ? raw.hidden_builtins : [],
      };
    }
    return { items: [], hidden_builtins: [] };
  }

  _writeState(state) {
    write(this.file, {
      items: Array.isArray(state.items) ? state.items : [],
      hidden_builtins: [...new Set(Array.isArray(state.hidden_builtins) ? state.hidden_builtins : [])],
    });
  }

  list() {
    const { items, hidden_builtins } = this._readState();
    const hiddenSet = new Set(hidden_builtins);
    const overrides = new Map(items.filter((x) => x?.id?.startsWith('builtin-')).map((x) => [x.id, x]));
    const builtins = BUILTIN_PLAYBOOKS
      .filter((b) => !hiddenSet.has(b.id))
      .map((b) => overrides.get(b.id) || b);
    const custom = items.filter((x) => x?.id && !x.id.startsWith('builtin-'));
    return [...builtins, ...custom];
  }

  save(input = {}) {
    const name = String(input.name || '').trim().slice(0, 60);
    check(name, '请填写协作剧本名称');
    const rawSteps = Array.isArray(input.steps) ? input.steps : [];
    check(rawSteps.length >= 1 && rawSteps.length <= 8, '请至少配置 1 到 8 个协作步骤');
    const steps = rawSteps.map((st, idx) => {
      check(st && typeof st === 'object', `第 ${idx + 1} 步无效`);
      const title = String(st.title || '').trim().slice(0, 80);
      const instruction = String(st.instruction || '').trim().slice(0, 1200);
      check(title && instruction, `第 ${idx + 1} 步标题与说明不能为空`);
      return {
        title,
        role: String(st.role || '协作成员').trim().slice(0, 40),
        instruction,
        expected_artifact: String(st.expected_artifact || '').trim().slice(0, 160),
        verify_mode: ['command', 'human', 'none'].includes(st.verify_mode) ? st.verify_mode : 'human',
      };
    });
    const state = this._readState();
    const id = input.id ? validId(input.id) : uid('pb');
    const isBuiltin = BUILTIN_PLAYBOOKS.some((b) => b.id === id);
    const item = {
      id,
      name,
      category: ['research', 'media', 'document', 'code', 'custom'].includes(input.category) ? input.category : 'custom',
      description: String(input.description || '').trim().slice(0, 240),
      builtin: isBuiltin,
      modified: isBuiltin ? true : undefined,
      steps,
      updated_at: now(),
      created_at: state.items.find((x) => x.id === id)?.created_at || now(),
    };
    state.items = [...state.items.filter((x) => x.id !== id), item];
    state.hidden_builtins = state.hidden_builtins.filter((x) => x !== id);
    this._writeState(state);
    return item;
  }

  remove(id) {
    const cleanId = validId(id);
    const state = this._readState();
    const isBuiltin = BUILTIN_PLAYBOOKS.some((b) => b.id === cleanId);
    if (isBuiltin) {
      check(!state.hidden_builtins.includes(cleanId), '协作剧本不存在', 404);
      state.hidden_builtins = [...state.hidden_builtins, cleanId];
      state.items = state.items.filter((x) => x.id !== cleanId);
      this._writeState(state);
      return { ok: true, items: this.list() };
    }
    const next = state.items.filter((x) => x.id !== cleanId);
    check(next.length !== state.items.length, '协作剧本不存在', 404);
    state.items = next;
    this._writeState(state);
    return { ok: true, items: this.list() };
  }

  restoreBuiltins() {
    const state = this._readState();
    state.hidden_builtins = [];
    state.items = state.items.filter((x) => !x?.id?.startsWith('builtin-'));
    this._writeState(state);
    return { ok: true, items: this.list() };
  }

  renderPrompt(id, { topic = '' } = {}) {
    const pb = check(this.list().find((x) => x.id === id), '协作剧本不存在', 404);
    const lines = [
      `【协作剧本：${pb.name}】`,
      topic ? `本次目标：${String(topic).trim()}` : '本次目标：（请在此补充具体主题与背景）',
      '',
      '请按以下阶段组织成员分工、明确交接产物与验收方式：',
      ...pb.steps.map((s, i) => `${i + 1}. ${s.title}（建议角色：${s.role}${s.expected_artifact ? ` · 预期产物：${s.expected_artifact}` : ''} · 验收：${s.verify_mode === 'command' ? '自动命令检验' : s.verify_mode === 'human' ? '产物工作台人工审阅' : '直接交付'}）\n   要求：${s.instruction}`),
    ];
    return lines.join('\n');
  }
}
