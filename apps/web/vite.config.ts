import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function devCspPlugin(): Plugin {
  return {
    name: 'swmusic-dev-csp',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.server) return html;
        const hashes = new Set<string>();
        const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
        let match: RegExpExecArray | null;
        while ((match = scriptRe.exec(html)) !== null) {
          const [, attrs, body] = match;
          if (/\bsrc\s*=/i.test(attrs) || !body) continue;
          const normalized = body.replace(/\r\n?/g, '\n');
          const digest = createHash('sha256').update(normalized, 'utf8').digest('base64');
          hashes.add(`'sha256-${digest}'`);
        }
        const devConnectExtras = 'ws: wss: http://localhost:* http://127.0.0.1:*';
        return html.replace(
          /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]*)(")/i,
          (_full, start: string, csp: string, end: string) => {
            let nextCsp = csp;
            if (hashes.size > 0) {
              const hashList = [...hashes].join(' ');
              nextCsp = nextCsp.replace(
                /(^|;\s*)(script-src\b[^;]*)/i,
                (_m, prefix: string, directive: string) => `${prefix}${directive} ${hashList}`,
              );
            }
            nextCsp = nextCsp.replace(
              /(^|;\s*)(connect-src\b[^;]*)/i,
              (_m, prefix: string, directive: string) => `${prefix}${directive} ${devConnectExtras}`,
            );
            return `${start}${nextCsp}${end}`;
          },
        );
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), devCspPlugin()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)/,
            },
          ],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:3001', changeOrigin: true } },
  },
});
