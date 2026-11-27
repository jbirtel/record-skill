import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webm': 'video/webm',
  '.png': 'image/png',
};

/**
 * Serve a directory on 127.0.0.1 with a free port. Used for the bundled demo page and for
 * playing a finished recording back in the browser. Supports range requests, which the
 * <video> element needs for seeking.
 */
export function serve(root, extraRoutes = {}) {
  const base = path.resolve(root);
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    // Browsers ask for this on their own; a 404 would show up as a console error in bug reports.
    if (pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (extraRoutes[pathname]) {
      res.writeHead(200, { 'content-type': TYPES['.html'] });
      return res.end(extraRoutes[pathname]);
    }
    const file = path.join(base, pathname.endsWith('/') ? pathname + 'index.html' : pathname);
    if (!file.startsWith(base) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      return res.end('not found');
    }
    const size = fs.statSync(file).size;
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${server.address().port}`;
      resolve({ url, close: () => new Promise(done => server.close(done)) });
    });
  });
}
