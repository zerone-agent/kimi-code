import { kimiServiceStubs, type FetchStub } from '@moonshot-ai/testkit/fixtures';

const CDN_BASES = ['https://code.kimi.com/kimi-code', 'https://code.kimi.ai/kimi-code'];
const CDN_TOOL_DOWNLOADS = ['fd', 'rg'];
const MODEL_CATALOG = 'https://models.dev/api.json';
const DEFAULT_DASHBOARD_QUOTES = [
  'hkHSI,sh000001,sz399001,sz399006,us.INX,us.IXIC',
  'hk00700,sh600519,sh601318,sz300750,usAAPL',
  'sh600519',
  'sh600036,sh600519,sh601318,sh601398,sh601857,sz000333,sz002594,sz300750',
];

export function offlineStubs(): FetchStub[] {
  const downloads = CDN_BASES.flatMap((base) =>
    CDN_TOOL_DOWNLOADS.map((tool) => ({ method: 'GET', url: `${base}/${tool}/`, status: 404, prefix: true })),
  );
  return [...kimiServiceStubs(), ...downloads, { method: 'GET', url: MODEL_CATALOG, status: 404 }];
}

export function dashboardOfflineStubs(): FetchStub[] {
  return [
    ...offlineStubs(),
    ...DEFAULT_DASHBOARD_QUOTES.map((symbols) => ({ method: 'GET', url: `https://qt.gtimg.cn/q=${symbols}`, status: 404 })),
  ];
}
