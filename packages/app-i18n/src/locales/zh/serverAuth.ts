export default {
  title: '需要服务器 token',
  hint: '此服务器已开启访问保护。输入服务器启动时打印的 bearer token（或通过 {env} 设置的密码）。',
  openFile: '选择本机凭据文件',
  localHint: '也可以选择 ~/.kimi-code/server.token 文件连接。本浏览器会记住连接 7 天。',
  invalidFile: '请选择有效的 server.token 文件。',
  tokenPlaceholder: 'Token',
  connect: '连接',
  connecting: '连接中…',
} as const;
