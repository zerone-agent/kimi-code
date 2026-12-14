// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick, reactive, type App } from 'vue';
import type { SessionDisplayStatus } from '@moonshot-ai/app-core/lib';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import WorkbenchNav from '../../src/renderer/securities/WorkbenchNav.vue';
import { activeSession, bindKimiSession, createDesk, newSession, securities } from '../../src/renderer/securities/state';

let app: App;
let host: HTMLElement;
const statuses = reactive<Record<string, SessionDisplayStatus>>({});
function row(name: string): string {
  return [...host.querySelectorAll('.session-line')].find((el) => el.textContent?.includes(name))?.textContent ?? '';
}
beforeEach(async () => {
  securities.desks = [];
  securities.expanded = [];
  for (const key of Object.keys(statuses)) delete statuses[key];
  createDesk('research', '分析师台');
  const a = activeSession()!;
  a.name = '会话 A';
  bindKimiSession(a, 'kimi-a');
  const b = newSession(securities.desks[0]!);
  b.name = '会话 B';
  bindKimiSession(b, 'kimi-b');
  host = document.createElement('div');
  document.body.append(host);
  app = createApp({ render: () => h(WorkbenchNav, { realStatuses: statuses }) });
  app.use(createKimiI18n({ locale: 'zh' }));
  app.mount(host);
  await nextTick();
});
afterEach(() => { app.unmount(); host.remove(); localStorage.clear(); });

describe('工作台真实会话状态', () => {
  it('切换会话时按对应 Kimi 会话显示生成中和待回答', async () => {
    statuses['kimi-a'] = 'running';
    statuses['kimi-b'] = 'awaiting-question';
    await nextTick();
    expect(row('会话 A')).toContain('生成中');
    expect(row('会话 B')).toContain('待回答');
    expect(row('会话 A')).not.toContain('演示中');
    statuses['kimi-a'] = 'unread';
    await nextTick();
    expect(row('会话 A')).toContain('有新内容');
    expect(row('会话 B')).toContain('待回答');
  });
  it('真实会话没有实时状态时不把过期演示状态当成真实状态', async () => {
    const a = securities.desks[0]!.sessions.find((session) => session.kimiSessionId === 'kimi-a')!;
    a.status = 'loading';
    await nextTick();
    expect(row('会话 A')).not.toContain('演示中');
    expect(row('会话 A')).not.toContain('生成中');
  });
});
