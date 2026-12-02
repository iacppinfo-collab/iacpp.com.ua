const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.pdf': 'application/pdf' };
function createPreviewServer() {
  return http.createServer((request, response) => {
    if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405).end(); return; }
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); } catch (_error) { response.writeHead(400).end(); return; }
    const target = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    const relative = path.relative(root, target);
    const publicFile = relative.startsWith('assets' + path.sep) || (!relative.includes(path.sep) && path.extname(relative) === '.html');
    if (relative.startsWith('..') || path.isAbsolute(relative) || !publicFile) { response.writeHead(404).end(); return; }
    fs.readFile(target, (error, bytes) => {
      if (error) { response.writeHead(404).end(); return; }
      response.writeHead(200, { 'Content-Type': mime[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      response.end(request.method === 'HEAD' ? undefined : bytes);
    });
  });
}
module.exports = { createPreviewServer };
if (require.main === module) {
  let port = Number(process.argv[2]) || 4173;
  const server = createPreviewServer();
  server.on('error', error => { if (error.code === 'EADDRINUSE' && port < 4183) server.listen(++port, '127.0.0.1'); else throw error; });
  server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}/#registry`));
}
