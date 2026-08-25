#!/usr/bin/env node
/*
 * Builds sift-standalone.html — a single, self-contained file with the engine
 * inlined, so it works by just double-clicking it (no server, no sibling files).
 * Keeps sift-engine.js as the single source of truth.
 *
 *   node build-standalone.js
 */
'use strict';

var fs = require('fs');
var path = require('path');

var dir = __dirname;
var html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
var engine = fs.readFileSync(path.join(dir, 'sift-engine.js'), 'utf8');

var tag = '<script src="sift-engine.js"></script>';
if (html.indexOf(tag) === -1) {
  console.error('Could not find the engine <script src> tag in index.html.');
  process.exit(1);
}

var inlined = '<script>\n/* sift-engine.js inlined — edit sift-engine.js and re-run build-standalone.js */\n'
  + engine + '\n</script>';

// Use function replacements so `$`-sequences inside the engine (e.g. `$&`)
// are inserted literally instead of being treated as replacement patterns.
var out = html
  .replace(tag, function () { return inlined; })
  .replace('<title>Sift — visual text pipelines</title>',
           function () { return '<title>Sift — visual text pipelines (standalone)</title>'; });

fs.writeFileSync(path.join(dir, 'sift-standalone.html'), out);
console.log('Wrote sift-standalone.html (' + out.length + ' bytes). Double-click it to run — no server needed.');
