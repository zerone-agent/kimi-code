import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { registerWebAssetRoutes } from '../src/routes/webAssets';
import { createSecurityHeadersHook } from '../src/middleware/securityHeaders';

describe('web assets', () => {
  let app: FastifyInstance;
  let assetsDir: string;

  beforeEach(async () => {
    assetsDir = await mkdtemp(join(tmpdir(), 'kimi-web-assets-'));
    await mkdir(join(assetsDir, 'assets'));
    await Promise.all([
      writeFile(join(assetsDir, 'index.html'), '<main>Kimi</main>'),
      writeFile(join(assetsDir, 'assets', 'index-Dy7xs5tu.js'), 'export {};'),
      writeFile(join(assetsDir, 'assets', 'application-configuration.json'), '{}'),
      writeFile(join(assetsDir, 'favicon.svg'), '<svg></svg>'),
    ]);
    app = Fastify();
    app.addHook('onSend', createSecurityHeadersHook({ tls: false }));
    registerWebAssetRoutes(app, assetsDir);
  });

  afterEach(async () => {
    await app.close();
    await rm(assetsDir, { recursive: true, force: true });
  });

  it('caches content-hashed assets as immutable', async () => {
    const response = await app.inject({ method: 'GET', url: '/assets/index-Dy7xs5tu.js' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('serves WebAssembly for streaming compilation', async () => {
    const wasm = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
    await writeFile(join(assetsDir, 'assets', 'module.wasm'), wasm);

    const response = await app.inject({ method: 'GET', url: '/assets/module.wasm' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/wasm');
    expect(response.rawPayload).toEqual(wasm);
  });

  it('binds trusted widget bootstrap scripts to each HTML response without allowing arbitrary inline scripts', async () => {
    await writeFile(join(assetsDir, 'index.html'), '<!doctype html><html><head><title>Kimi</title></head><body><main>Kimi</main></body></html>');
    const first = await app.inject({ method: 'GET', url: '/' });
    const second = await app.inject({ method: 'GET', url: '/' });
    const nonce = first.body.match(/<meta name="kimi-script-nonce" content="([A-Za-z0-9+/=]+)">/)?.[1];
    expect(nonce).toBeTruthy();
    expect(second.body).not.toContain(`content="${nonce}"`);
    expect(first.body).toContain('<head><meta name="kimi-script-nonce"');
    expect(Number(first.headers['content-length'])).toBe(Buffer.byteLength(first.body));
    const policy = String(first.headers['content-security-policy']);
    expect(policy).toContain(`script-src 'self' 'wasm-unsafe-eval' 'nonce-${nonce}'`);
    expect(policy).toContain("worker-src 'self' blob:");
    expect(policy.split(';').find(part => part.trim().startsWith('script-src'))).not.toContain("'unsafe-inline'");
    expect(policy).not.toContain("'unsafe-eval'");
    const asset = await app.inject({ method: 'GET', url: '/assets/index-Dy7xs5tu.js' });
    expect(asset.headers['content-security-policy']).not.toContain('nonce-');
    expect(asset.body).toBe('export {};');
  });

  it.each([
    '/index.html',
    '/sessions/active',
    '/favicon.svg',
    '/assets/application-configuration.json',
  ])(
    'requires revalidation for %s',
    async (url) => {
      const response = await app.inject({ method: 'GET', url });

      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-cache');
    },
  );
});
