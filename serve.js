#!/usr/bin/env node
/*
 * Sift local server — serves the app over http://localhost so you can use the
 * web UI in any browser on your machine (and, if you want, other devices on
 * your LAN). Zero dependencies: pure Node built-ins.
 *
 *   node serve.js            # serve on http://localhost:5173
 *   node serve.js 8080       # pick a port
 *   PORT=8080 node serve.js  # or via env
 *   node serve.js --open     # also open your default browser
 *
 * Stop with Ctrl+C.
 */
'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');

var ROOT = __dirname;
var args = process.argv.slice(2);
var open = args.indexOf('--open') !== -1;
var portArg = args.filter(function (a) { return /^\d+$/.test(a); })[0];
var PORT = parseInt(portArg || process.env.PORT || '5173', 10);

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

var server = http.createServer(function (req, res) {
  // Only GET/HEAD; strip query string.
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Allow': 'GET, HEAD' }); res.end('Method Not Allowed'); return;
  }
  var urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';

  // Resolve safely inside ROOT (block directory traversal).
  var filePath = path.normalize(path.join(ROOT, urlPath));
  if (filePath !== ROOT && filePath.indexOf(ROOT + path.sep) !== 0) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  fs.stat(filePath, function (err, stat) {
    if (err || !stat.isFile()) { res.writeHead(404); res.end('Not Found'); return; }
    var type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(filePath).pipe(res);
  });
});

server.on('error', function (e) {
  if (e.code === 'EADDRINUSE') {
    console.error('Port ' + PORT + ' is already in use. Try:  node serve.js ' + (PORT + 1));
  } else {
    console.error('Server error: ' + e.message);
  }
  process.exit(1);
});

server.listen(PORT, function () {
  var url = 'http://localhost:' + PORT + '/';
  console.log('\n  Sift is running locally.');
  console.log('  → ' + url);
  console.log('  (Ctrl+C to stop)\n');
  if (open) {
    var cmd = process.platform === 'darwin' ? 'open'
      : process.platform === 'win32' ? 'start ""' : 'xdg-open';
    require('child_process').exec(cmd + ' ' + url, function () {});
  }
});
