#!/usr/bin/env node
/* Sift engine tests — plain assertions, no framework. Run: node test.js */
'use strict';

var Sift = require('./sift-engine.js');
var passed = 0, failed = 0;

function eq(name, recipe, input, expected) {
  var got = Sift.run(recipe, input).output;
  if (got === expected) { passed++; }
  else {
    failed++;
    console.error('FAIL: ' + name);
    console.error('  expected: ' + JSON.stringify(expected));
    console.error('  got:      ' + JSON.stringify(got));
  }
}
var R = function () { return { steps: Array.prototype.slice.call(arguments) }; };

// clean
eq('trim both', R({ op: 'trim' }), '  a  \n b', 'a\nb');
eq('remove_empty', R({ op: 'remove_empty' }), 'a\n\n  \nb', 'a\nb');
eq('collapse_spaces', R({ op: 'collapse_spaces' }), 'a   b\tc', 'a b c');

// case
eq('lower', R({ op: 'lower' }), 'AbC', 'abc');
eq('title_case', R({ op: 'title_case' }), 'hello world', 'Hello World');
eq('slugify', R({ op: 'slugify' }), 'Héllo, World!', 'hello-world');

// match
eq('replace literal', R({ op: 'replace', find: '.', replaceWith: '_' }), 'a.b.c', 'a_b_c');
eq('replace regex group', R({ op: 'replace', find: '(\\w+)@', replaceWith: '$1 at ', regex: true }), 'me@x', 'me at x');
eq('filter keep', R({ op: 'filter', pattern: 'a', mode: 'keep matching' }), 'cat\ndog\nbat', 'cat\nbat');
eq('filter drop regex', R({ op: 'filter', pattern: '^#', mode: 'drop matching', regex: true }), '#c\nkeep', 'keep');
eq('extract digits', R({ op: 'extract', pattern: '\\d+' }), 'a12 b345', '12\n345');
eq('extract group', R({ op: 'extract', pattern: 'id=(\\w+)', group: 1 }), 'id=aa id=bb', 'aa\nbb');

// lines
eq('dedupe', R({ op: 'dedupe' }), 'a\nb\na\nc\nb', 'a\nb\nc');
eq('sort numeric', R({ op: 'sort', numeric: true }), '10\n2\n1', '1\n2\n10');
eq('sort desc', R({ op: 'sort', reverse: true }), 'b\na\nc', 'c\nb\na');
eq('reverse_lines', R({ op: 'reverse_lines' }), 'a\nb\nc', 'c\nb\na');
eq('tally counts + orders', R({ op: 'tally', sep: ' ' }), 'a\nb\na\nc\na\nb', '3 a\n2 b\n1 c');
eq('tally ignoreCase', R({ op: 'tally', sep: ' ', ignoreCase: true }), 'A\na\nB', '2 A\n1 B');
eq('number', R({ op: 'number', start: 1, sep: '. ' }), 'x\ny', '1. x\n2. y');
eq('head', R({ op: 'head', n: 2 }), 'a\nb\nc', 'a\nb');
eq('tail', R({ op: 'tail', n: 2 }), 'a\nb\nc', 'b\nc');
eq('shuffle deterministic', R({ op: 'shuffle', seed: 42 }), 'a\nb\nc\nd',
   Sift.run(R({ op: 'shuffle', seed: 42 }), 'a\nb\nc\nd').output); // stable across runs

// wrap
eq('affix', R({ op: 'affix', prefix: '- ', suffix: '!' }), 'a\nb', '- a!\n- b!');

// table
eq('columns reorder', R({ op: 'columns', delimiter: ',', select: '1,0' }), 'a,b\nc,d', 'b,a\nd,c');
eq('template', R({ op: 'template', delimiter: ',', template: '{1} <{0}>' }), 'x,y', 'y <x>');
eq('math add', R({ op: 'math', operation: 'add', operand: 10 }), '1\n2', '11\n12');
eq('math running sum', R({ op: 'math', operation: 'running sum' }), '1\n2\n3', '1\n3\n6');
eq('math skips text', R({ op: 'math', operation: 'add', operand: 1 }), '1\nhi\n3', '2\nhi\n4');

// structure
eq('split', R({ op: 'split', by: ',' }), 'a, b ,c', 'a\nb\nc');
eq('join', R({ op: 'join', sep: '; ' }), 'a\nb\nc', 'a; b; c');
eq('wrap_list sql', R({ op: 'wrap_list', quote: "'single'", sep: ', ', open: '(', close: ')' }),
   'a\nb', "('a', 'b')");

// encode
eq('base64 roundtrip', R({ op: 'encode', kind: 'base64 encode' }, { op: 'encode', kind: 'base64 decode' }),
   'hello ☺', 'hello ☺');
eq('url encode', R({ op: 'encode', kind: 'url encode' }), 'a b&c', 'a%20b%26c');
eq('json minify', R({ op: 'json_format', mode: 'minify' }), '{ "a": 1 }', '{"a":1}');

// pipelines & edge cases
eq('multi-step pipeline',
   R({ op: 'trim' }, { op: 'remove_empty' }, { op: 'dedupe' }, { op: 'sort' }),
   '  b \n a\n\n b \n', 'a\nb');
eq('disabled step skipped', R({ op: 'upper', disabled: true }, { op: 'lower' }), 'AbC', 'abc');
eq('empty input', R({ op: 'trim' }, { op: 'dedupe' }), '', '');

// error handling: bad JSON reports error but doesn't crash
(function () {
  var res = Sift.run(R({ op: 'json_format', mode: 'pretty' }), 'not json');
  if (res.error) passed++; else { failed++; console.error('FAIL: json error should be reported'); }
})();

// real-world: emails from a messy paste -> clean sorted unique lowercased SQL list
eq('real-world email list',
   R(
     { op: 'extract', pattern: '[\\w.+-]+@[\\w.-]+' },
     { op: 'lower' },
     { op: 'dedupe' },
     { op: 'sort' },
     { op: 'wrap_list', quote: "'single'", sep: ', ', open: '(', close: ')' }
   ),
   'Contact: Bob@Example.com, alice@ex.com; also BOB@example.com and dan@z.io',
   "('alice@ex.com', 'bob@example.com', 'dan@z.io')");

console.log('\n' + passed + ' passed, ' + failed + ' failed.');
process.exit(failed ? 1 : 0);
