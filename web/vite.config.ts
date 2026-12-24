import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import vue from '@vitejs/plugin-vue';
import sirv from 'sirv';
import { defineConfig, type Connect, type Plugin } from 'vite';

/**
 * On the server, nginx serves the map file and the place list. On this computer this plugin does it:
 *   /tiles/<file>     from web/.tiles/ (not in git)
 *   /data/places.csv  from data/places/places.csv
 */
function localFiles(): Plugin {
  const folders = [
    { url: '/tiles', folder: resolve(import.meta.dirname, '.tiles'), only: /./ },
    {
      url: '/data',
      folder: resolve(import.meta.dirname, '../data/places'),
      only: /^\/places\.csv$/,
    },
  ];
  const use = (middlewares: Connect.Server): void => {
    for (const { url, folder, only } of folders) {
      const serve = existsSync(folder) ? sirv(folder, { dev: true }) : undefined;
      middlewares.use(url, (request, response) => {
        const notFound = (): void => {
          response.statusCode = 404;
          response.end();
        };
        const path = (request.url ?? '').split('?')[0] ?? '';
        if (serve && only.test(path)) serve(request, response, notFound);
        else notFound();
      });
    }
  };
  return {
    name: 'evmarg-local-files',
    configureServer: (server) => use(server.middlewares),
    configurePreviewServer: (server) => use(server.middlewares),
  };
}

const api = { '/api': `http://127.0.0.1:${process.env.API_PORT || 3000}` };

export default defineConfig({
  root: import.meta.dirname,
  plugins: [vue(), localFiles()],
  server: { port: 5173, strictPort: true, proxy: api },
  preview: { port: 4173, strictPort: true, proxy: api },
});
