// @ts-check
import { check } from '../../../shared/io.mjs';
import { readUsage, readAntigravityUsageDetail } from '../../../adapters/local.mjs';
import { discoverLocalAgents } from '../../../adapters/discovery.mjs';
import { probeApiPrepaidBalance, supportsBalance } from '../usage-ledger.mjs';
import { showFolder, showApp, storage } from '../desktop.mjs';

/**
 * 协作剧本、系统配置、连接器管理、桌面集成及多引擎订阅额度/API 账本路由。
 * @param {any} deps
 * @returns {Record<string, (ctx: any) => any>}
 */
export function systemRoutes(deps) {
  const { store, events, registry, scheduler: s, usageLedger, playbooks, helpers } = deps;
  const { getCachedUsage, setCachedUsage } = helpers;
  /** @type {Promise<any> | null} */
  let usageLoading = null;

  return {
    'playbooks.list'() {
      return playbooks ? playbooks.list() : [];
    },
    'playbooks.save'({ b }) {
      check(playbooks, '协作剧本服务未启用', 500);
      const item = playbooks.save(b);
      events.publish('playbooks', '', { playbooks: playbooks.list() });
      return item;
    },
    'playbooks.remove'({ b }) {
      check(playbooks, '协作剧本服务未启用', 500);
      const res = playbooks.remove(b.playbook_id || b.id);
      events.publish('playbooks', '', { playbooks: res.items });
      return res;
    },
    'playbooks.restore'() {
      check(playbooks, '协作剧本服务未启用', 500);
      const res = playbooks.restoreBuiltins();
      events.publish('playbooks', '', { playbooks: res.items });
      return res;
    },
    'playbooks.render'({ b }) {
      check(playbooks, '协作剧本服务未启用', 500);
      return { text: playbooks.renderPrompt(b.playbook_id || b.id, { topic: b.topic || '' }) };
    },
    'agent.discover'({ b }) {
      return discoverLocalAgents({
        query: String(b.query || ''),
        force: b.force === true,
        includeRegistry: b.include_registry === true,
        existingConnections: registry.list(),
      });
    },
    desktop({ id, b }) {
      return showApp(id, b.settings);
    },
    'system.open'({ b }) {
      return showFolder(b.folder, store);
    },
    storage() {
      return storage(store);
    },
    config({ b }) {
      if (b.lead_provider) {
        const c = registry.get(b.lead_provider);
        check(c.kind !== 'api' && !c.disabled, '主 Agent 必须是本地成员');
      }
      const cfg = store.updateStudioConfig(b);
      events.publish('config', '', { config: cfg });
      return cfg;
    },
    'connection.save'({ b }) {
      return registry.save(b.connection);
    },
    async 'connection.remove'({ b }) {
      for (const x of s.active.values()) {
        check(!x.members.some((/** @type {any} */ p) => p.connection_id === b.connection_id), '请先等待使用该连接的协作结束');
      }
      await registry.remove(b.connection_id);
      return { ok: true };
    },
    'connection.refresh'({ b }) {
      return registry.refresh(b.connection_id);
    },
    login() {
      registry.login();
      return { ok: true };
    },
    'usage.ledger'({ b }) {
      return usageLedger ? usageLedger.summarize(b.range || 'week') : { range: b.range || 'week', totals: {}, byConnection: [], byModel: [] };
    },
    async usage({ b }) {
      const range = b.range || 'week';
      const ledger = usageLedger ? usageLedger.summarize(range) : null;
      const cachedUsage = getCachedUsage();
      if (cachedUsage && !b.force && Date.now() - cachedUsage.at < 90000) return { ...cachedUsage, ledger };
      if (!usageLoading) {
        usageLoading = (async () => {
          const conns = registry.list().filter((/** @type {any} */ c) => !c.disabled);
          /** @type {any[]} */
          const providers = [];
          /** @type {any[]} */
          const allItems = [];
          const ts = Date.now();
          /** @type {Promise<void>[]} */
          const tasks = [];
          const cx = conns.find((/** @type {any} */ c) => c.id === 'codex');
          if (cx) {
            tasks.push((async () => {
              try {
                const buckets = await readUsage({ cwd: store.defaultWorkspace, connection: cx });
                allItems.push(...buckets);
                providers.push({ provider: 'codex', name: cx.name || 'Codex', kind: 'codex', status: buckets.length ? 'ok' : 'unavailable', source: 'Codex App Server', updatedAt: ts, buckets, note: buckets.length ? '' : '未返回订阅额度窗口' });
              } catch (/** @type {any} */ e) {
                providers.push({ provider: 'codex', name: cx.name || 'Codex', kind: 'codex', status: 'error', source: 'Codex App Server', updatedAt: ts, buckets: [], error: String(e.message || '读取失败').slice(0, 180) });
              }
            })());
          }
          const ag = conns.find((/** @type {any} */ c) => c.id === 'antigravity');
          if (ag) {
            tasks.push((async () => {
              const detail = await readAntigravityUsageDetail({ cwd: store.defaultWorkspace });
              if (detail.buckets?.length) allItems.push(...detail.buckets);
              providers.push({ provider: 'antigravity', name: ag.name || 'Antigravity', kind: 'antigravity', status: detail.status, source: detail.source, updatedAt: ts, buckets: detail.buckets || [], error: detail.error || '', note: detail.note || '' });
            })());
          }
          for (const c of conns.filter((/** @type {any} */ x) => x.kind === 'pi' || x.kind === 'acp')) {
            providers.push({ provider: c.id, name: c.name, kind: c.kind, status: 'unsupported', source: c.kind === 'pi' ? 'Pi RPC' : '自定义 ACP', updatedAt: ts, buckets: [], note: '此本地引擎未提供远端订阅额度查询，Token 消耗见「API 与 Token 消耗」' });
          }
          for (const c of conns.filter((/** @type {any} */ x) => x.kind === 'api')) {
            tasks.push((async () => {
              let balance = null;
              try {
                if (c.hasKey && supportsBalance(c) && registry.vault?.get) {
                  const key = await registry.vault.get(c.id);
                  if (key) balance = await probeApiPrepaidBalance(c, key);
                }
              } catch {}
              providers.push({ provider: c.id, name: c.name, kind: 'api', status: balance ? 'ok' : 'unsupported', source: c.url || 'API 服务', updatedAt: ts, buckets: [], balance, note: balance ? '' : '按量计费 API，可在「Agent 与模型」中填写百万 Token 单价以实时统计估算费用' });
            })());
          }
          await Promise.all(tasks);
          const next = { items: allItems, providers, at: Date.now() };
          setCachedUsage(next);
          return next;
        })().finally(() => { usageLoading = null; });
      }
      const res = await usageLoading;
      return { ...res, ledger: usageLedger ? usageLedger.summarize(range) : null };
    },
  };
}
