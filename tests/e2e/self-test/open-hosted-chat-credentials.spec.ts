import { held, say } from '@moonshot-ai/testkit/model';
import { expect, selfTest } from '../support/scenario';

selfTest('openHostedChatCredentials', {
  positive: {
    'opens credentials without a key and returns to Work without sending a request': {
      run: async ({ product, model }) => {
        await product.openHostedChatCredentials();
        expect(model.requests('main')).toHaveLength(0);
        model.script(say('Work is ready.'));
        await product.send('Continue in Work.');
        await product.waitIdle();
        await product.expectReply('Work is ready.');
      },
    },
  },
  negative: {
    'refuses to leave a running conversation': {
      run: async ({ product, model }) => {
        model.script(held('busy', say('Work finished.'), 1));
        await product.send('Continue working.');
        await model.hold('busy').reached();
        await expect(product.openHostedChatCredentials()).rejects.toThrow('needs an idle product');
        model.hold('busy').release();
        await product.waitIdle();
        await product.expectReply('Work finished.');
      },
    },
  },
});
