import { say } from '@moonshot-ai/testkit/model';
import { expect, scenario } from '../../support/scenario';

scenario('opens Hosted Chat credentials by default and returns to the Work conversation', {
  onlyOn: ['desktop', 'web'], reason: 'These surfaces offer Work and Chat sidebar areas and Hosted Chat credentials settings.',
}, async ({ product, model }) => {
  model.script(say('Work context is ready.'), say('Work context is retained.'));
  await product.send('Remember this Work conversation.');
  await product.waitIdle();
  await product.expectReply('Work context is ready.');
  await product.openHostedChatCredentials();
  expect(model.requests('main'), '打开 Chat 密钥设置不会发送模型请求').toHaveLength(1);
  await product.expectReply('Work context is ready.');
  await product.send('Continue the same Work conversation.');
  await product.waitIdle();
  await product.expectReply('Work context is retained.');
  expect(model.requests('main'), '回到 Work 后继续原会话只新增一次模型请求').toHaveLength(2);
  expect(model.request(1).texts('assistant'), '回到 Work 后模型仍收到原会话上下文').toContain('Work context is ready.');
});
