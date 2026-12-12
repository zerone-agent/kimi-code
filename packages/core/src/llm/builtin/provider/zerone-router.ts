import { openAIProtocol } from '#/llm/builtin/protocol/openai/index';
import { createRequester } from '#/llm/requester';

export const zeroneRouterRequester = createRequester().with({
  protocol: {
    base: openAIProtocol.with({
      cacheKey: undefined,
      tool: (tool) => {
        if (tool.parameters['$schema'] !== 'http://json-schema.org/draft-07/schema#') {
          return openAIProtocol.tool(tool);
        }
        const parameters = { ...tool.parameters };
        delete parameters['$schema'];
        return openAIProtocol.tool({ ...tool, parameters });
      },
    }),
  },
});
