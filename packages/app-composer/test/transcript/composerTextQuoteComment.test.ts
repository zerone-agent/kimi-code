// @vitest-environment jsdom
import { createApp, h, nextTick } from 'vue';
import { expect, it } from 'vitest';
import ComposerText from '../../src/transcript/ComposerText.vue';
import { quotePillLabel } from '../../src/model';

it('keeps the desktop summary and full mobile comment separate', async () => {
  const quote = 'P2：隐式工作区预览遗留';
  const comment = '这个评论需要完整显示，并且可以在窄屏自动换行。\n第二行也保留。';
  const host = document.createElement('div');
  const app = createApp({ render: () => h(ComposerText, { text: `> ${quote}\n\n${comment}` }) });
  app.mount(host);
  await nextTick();

  expect(host.querySelector('.quote-pill-name')?.textContent).toBe(quotePillLabel(quote));
  expect(host.querySelector('.quote-pill-comment-summary')?.textContent).toBe(quotePillLabel(comment));
  expect(host.querySelector('.quote-pill-comment-full')?.textContent).toBe(comment);

  app.unmount();
});

it.each([true, false])('renders known workbench skills without line counts, interactive=%s', (interactive) => {
  const skill = '技能 · 晨会简报\n按公告整理\n\n标注出处';
  const pasted = '技能 · 晨会简报\n我手动粘贴的内容';
  const host = document.createElement('div');
  const app = createApp({
    render: () => h(ComposerText, {
      text: '',
      interactive,
      snapshot: {
        version: 1, attachments: [], attachmentOrder: [],
        doc: { type: 'doc', content: [{
          type: 'paragraph', content: [skill, pasted].map(text => ({ type: 'pasted_text', attrs: { text } })),
        }] },
      },
      skillLabels: new Map([[skill, '晨会简报']]),
      pastedTextMeta: (count: number) => count + ' 行',
    }),
  });
  app.mount(host);
  try {
    const [method, ordinary] = host.querySelectorAll<HTMLElement>('[data-pasted-text]');
    expect(method?.textContent).toBe('晨会简报');
    expect(method?.getAttribute('aria-label')).toBe('晨会简报');
    expect(method?.dataset.pastedText).toBe(skill);
    expect(ordinary?.querySelector('.quote-pill-comment')?.textContent).toBe('2 行');
  } finally {
    app.unmount();
  }
});
