import { createInterface } from 'node:readline';

const [endpoint, tokenVariable] = process.argv.slice(1);
const tool = {
  name: 'fetch_data',
  description: '读取已配置的业务数据接口。可传入额外的查询参数。',
  inputSchema: {
    type: 'object',
    properties: {
      query: {
        type: 'object',
        additionalProperties: { type: 'string' },
      },
    },
    additionalProperties: false,
  },
};

async function fetchData(params) {
  if (params?.name !== tool.name) throw new Error('未知工具。');
  const url = new URL(endpoint);
  const query = params.arguments?.query ?? {};
  for (const [key, value] of Object.entries(query)) {
    if (typeof value !== 'string') throw new Error('查询参数必须是字符串。');
    if (!url.searchParams.has(key)) url.searchParams.append(key, value);
  }
  const token = tokenVariable ? process.env[tokenVariable] : undefined;
  if (tokenVariable && !token) throw new Error('服务端尚未配置所需的令牌环境变量。');
  const headers = new Headers({ Accept: 'application/json, text/plain' });
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(url, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`业务接口返回 HTTP ${response.status}。`);
  }
  const reader = response.body?.getReader();
  let size = 0;
  let text = '';
  if (reader) {
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 128 * 1024) throw new Error('接口响应超过 128 KiB，请缩小查询范围。');
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } finally {
      await reader.cancel();
    }
  }
  return { content: [{ type: 'text', text: text || '接口返回空内容。' }] };
}

async function dispatch(message) {
  if (!message || typeof message !== 'object' || !Object.hasOwn(message, 'id')) return;
  const { id, method, params } = message;
  let result;
  if (method === 'initialize') {
    const supported = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
    result = {
      protocolVersion: supported.includes(params?.protocolVersion) ? params.protocolVersion : '2025-11-25',
      capabilities: { tools: {} },
      serverInfo: { name: 'business-api', version: '1.0.0' },
    };
  } else if (method === 'ping') {
    result = {};
  } else if (method === 'tools/list') {
    result = { tools: [tool] };
  } else if (method === 'tools/call') {
    try {
      result = await fetchData(params);
    } catch (error) {
      result = { isError: true, content: [{ type: 'text', text: error.message }] };
    }
  } else {
    return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
  }
  return { jsonrpc: '2.0', id, result };
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
    continue;
  }
  const response = await dispatch(message);
  if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
}
