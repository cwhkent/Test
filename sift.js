#!/usr/bin/env node
/*
 * Sift CLI — run a recipe against text, headlessly.
 *
 *   node sift.js <recipe.json> [input.txt]        # input file, or stdin
 *   cat data.txt | node sift.js recipe.json       # from a pipe
 *   node sift.js --list                           # list every available op
 *   node sift.js --help
 *
 * Exit code 0 on success, 1 on error. Errors go to stderr; output to stdout,
 * so Sift drops straight into any shell pipeline.
 */
'use strict';

var fs = require('fs');
var Sift = require('./sift-engine.js');

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch (e) {
    return '';
  }
}

function printHelp() {
  process.stdout.write(
    'Sift v' + Sift.version + ' — deterministic text-transformation pipelines.\n\n' +
    'Usage:\n' +
    '  node sift.js <recipe.json> [input.txt]   Run a recipe (stdin if no input file)\n' +
    '  cat file | node sift.js <recipe.json>    Read input from a pipe\n' +
    '  node sift.js --list                      List all operations\n' +
    '  node sift.js --trace <recipe.json> [in]  Show output after every step (to stderr)\n' +
    '  node sift.js --help                      Show this help\n\n' +
    'A recipe is JSON: { "name": "...", "steps": [ { "op": "trim" }, ... ] }\n' +
    'Build recipes visually in index.html, then export them to run here.\n'
  );
}

function printList() {
  var ops = Sift.OPS;
  var byGroup = {};
  Object.keys(ops).forEach(function (name) {
    var g = ops[name].group || 'Other';
    (byGroup[g] = byGroup[g] || []).push(name);
  });
  process.stdout.write('Available operations (op: description):\n\n');
  Object.keys(byGroup).forEach(function (g) {
    process.stdout.write('  ' + g + '\n');
    byGroup[g].forEach(function (name) {
      var op = ops[name];
      process.stdout.write('    ' + name + '  —  ' + op.desc + '\n');
      var keys = Object.keys(op.params);
      if (keys.length) {
        process.stdout.write('        params: ' + keys.map(function (k) {
          return k + ' (' + op.params[k].type + ')';
        }).join(', ') + '\n');
      }
    });
    process.stdout.write('\n');
  });
}

function main(argv) {
  var args = argv.slice(2);
  if (!args.length || args[0] === '--help' || args[0] === '-h') { printHelp(); return 0; }
  if (args[0] === '--list') { printList(); return 0; }

  var trace = false;
  if (args[0] === '--trace') { trace = true; args.shift(); }

  var recipePath = args[0];
  if (!recipePath) { process.stderr.write('Error: no recipe given.\n'); return 1; }

  var recipe;
  try {
    recipe = JSON.parse(fs.readFileSync(recipePath, 'utf8'));
  } catch (e) {
    process.stderr.write('Error reading recipe "' + recipePath + '": ' + e.message + '\n');
    return 1;
  }

  var input;
  if (args[1]) {
    try { input = fs.readFileSync(args[1], 'utf8'); }
    catch (e) { process.stderr.write('Error reading input "' + args[1] + '": ' + e.message + '\n'); return 1; }
  } else {
    input = readStdin();
  }

  var result = Sift.run(recipe, input);

  if (trace) {
    process.stderr.write('=== trace: ' + (recipe.name || recipePath) + ' ===\n');
    result.trace.forEach(function (t, i) {
      var tag = t.disabled ? ' (disabled)' : t.error ? ' (ERROR: ' + t.error + ')' : '';
      process.stderr.write('--- step ' + (i + 1) + ': ' + t.op + tag + ' ---\n');
      process.stderr.write(t.output + '\n');
    });
    process.stderr.write('=== end trace ===\n');
  }

  process.stdout.write(result.output);
  if (result.output && result.output.slice(-1) !== '\n') process.stdout.write('\n');

  if (result.error) { process.stderr.write('Warning: ' + result.error + '\n'); return 1; }
  return 0;
}

process.exit(main(process.argv));
