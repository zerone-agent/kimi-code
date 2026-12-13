import { say } from '@moonshot-ai/testkit/model';

import { expect, selfTest } from '../support/scenario';

selfTest('openDashboard', {
  positive: {
    'opens the dashboard from the sidebar': {
      run: async ({ product, model }) => {
        model.script(say('Ready.'));
        await product.send('Open the workspace.');
        await product.waitIdle();
        await product.openDashboard('populated');
        await product.openSession('Open the workspace.');
      },
    },
  },
  negative: {
    'rejects a populated board when an empty board is expected': {
      run: async ({ product, model }) => {
        model.script(say('Ready.'));
        await product.send('Open the workspace.');
        await product.waitIdle();
        await product.openDashboard('populated');
        await expect(product.openDashboard('empty')).rejects.toThrow('found populated');
        await product.openSession('Open the workspace.');
      },
    },
  },
});
