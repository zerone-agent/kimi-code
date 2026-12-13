export default {
  title: 'Server token required',
  hint: 'This server is protected. Enter the bearer token printed when the server started (or the password set via {env}).',
  openFile: 'Select local token file',
  localHint: 'You can also connect using ~/.kimi-code/server.token. This browser remembers the connection for 7 days.',
  invalidFile: 'Select a valid server.token file.',
  tokenPlaceholder: 'Token',
  connect: 'Connect',
  connecting: 'Connecting…',
} as const;
