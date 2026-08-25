/*
 * Sift engine — a dependency-free, deterministic text-transformation pipeline.
 *
 * A "recipe" is a small JSON program: { name, steps: [ { op, ...params }, ... ] }.
 * Each step takes text in and returns text out, so pipelines are just function
 * composition. The same engine runs in the browser (window.Sift), in Node
 * (module.exports), and behind the CLI (sift.js) — one deterministic core,
 * three surfaces.
 *
 * No dependencies. No network. No mutation of inputs.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Sift = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- helpers -------------------------------------------------------------

  var lines = function (text) {
    // Split into lines without inventing a trailing empty line for a final "\n".
    if (text === '') return [];
    var out = text.split('\n');
    if (out.length && out[out.length - 1] === '') out.pop();
    return out;
  };
  var unlines = function (arr) { return arr.join('\n'); };

  var mapLines = function (text, fn) { return unlines(lines(text).map(fn)); };

  var toRegex = function (pattern, flags, literal) {
    if (literal) pattern = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(pattern, flags || '');
  };

  var titleCase = function (s) {
    return s.replace(/\w\S*/g, function (w) {
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    });
  };

  var slugify = function (s) {
    return s
      .normalize('NFKD').replace(/[̀-ͯ]/g, '') // strip accents
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  };

  var b64encode = function (s) {
    if (typeof Buffer !== 'undefined') return Buffer.from(s, 'utf8').toString('base64');
    return btoa(unescape(encodeURIComponent(s)));
  };
  var b64decode = function (s) {
    if (typeof Buffer !== 'undefined') return Buffer.from(s, 'base64').toString('utf8');
    return decodeURIComponent(escape(atob(s)));
  };

  var num = function (v, dflt) {
    var n = parseFloat(v);
    return isNaN(n) ? dflt : n;
  };

  // ---- operations ----------------------------------------------------------
  // Each op is { params, run(text, p) }. `params` drives both the CLI help and
  // the web UI form generation, so there is exactly one source of truth.

  var P = {
    text: function (label, dflt) { return { type: 'text', label: label, default: dflt || '' }; },
    num: function (label, dflt) { return { type: 'number', label: label, default: dflt }; },
    bool: function (label, dflt) { return { type: 'bool', label: label, default: !!dflt }; },
    select: function (label, opts, dflt) { return { type: 'select', label: label, options: opts, default: dflt }; }
  };

  var OPS = {
    // --- whitespace / case ---
    trim: {
      title: 'Trim whitespace',
      group: 'Clean',
      desc: 'Remove leading/trailing whitespace from each line.',
      params: { where: P.select('Side', ['both', 'start', 'end'], 'both') },
      run: function (t, p) {
        return mapLines(t, function (l) {
          if (p.where === 'start') return l.replace(/^\s+/, '');
          if (p.where === 'end') return l.replace(/\s+$/, '');
          return l.trim();
        });
      }
    },
    collapse_spaces: {
      title: 'Collapse spaces',
      group: 'Clean',
      desc: 'Collapse runs of whitespace within each line to a single space.',
      params: {},
      run: function (t) { return mapLines(t, function (l) { return l.replace(/\s+/g, ' ').trim(); }); }
    },
    remove_empty: {
      title: 'Remove empty lines',
      group: 'Clean',
      desc: 'Drop lines that are empty or whitespace-only.',
      params: {},
      run: function (t) { return unlines(lines(t).filter(function (l) { return l.trim() !== ''; })); }
    },
    lower: { title: 'lowercase', group: 'Case', desc: 'Lowercase everything.', params: {}, run: function (t) { return t.toLowerCase(); } },
    upper: { title: 'UPPERCASE', group: 'Case', desc: 'Uppercase everything.', params: {}, run: function (t) { return t.toUpperCase(); } },
    title_case: { title: 'Title Case', group: 'Case', desc: 'Capitalize each word.', params: {}, run: function (t) { return mapLines(t, titleCase); } },
    slugify: {
      title: 'Slugify',
      group: 'Case',
      desc: 'Turn each line into a url-safe slug.',
      params: {},
      run: function (t) { return mapLines(t, slugify); }
    },

    // --- find / replace / extract ---
    replace: {
      title: 'Find & replace',
      group: 'Match',
      desc: 'Replace text. Enable "regex" for patterns; use $1 for capture groups.',
      params: {
        find: P.text('Find', ''),
        replaceWith: P.text('Replace with', ''),
        regex: P.bool('Treat find as regex', false),
        ignoreCase: P.bool('Ignore case', false)
      },
      run: function (t, p) {
        var flags = 'g' + (p.ignoreCase ? 'i' : '');
        return t.replace(toRegex(p.find, flags, !p.regex), p.replaceWith);
      }
    },
    filter: {
      title: 'Keep / drop lines',
      group: 'Match',
      desc: 'Keep or drop lines matching a pattern.',
      params: {
        pattern: P.text('Pattern', ''),
        mode: P.select('Action', ['keep matching', 'drop matching'], 'keep matching'),
        regex: P.bool('Pattern is regex', false),
        ignoreCase: P.bool('Ignore case', false)
      },
      run: function (t, p) {
        var re = toRegex(p.pattern, p.ignoreCase ? 'i' : '', !p.regex);
        var keep = p.mode === 'keep matching';
        return unlines(lines(t).filter(function (l) { return re.test(l) === keep; }));
      }
    },
    extract: {
      title: 'Extract matches',
      group: 'Match',
      desc: 'Pull out every match of a regex (optionally one capture group), one per line.',
      params: {
        pattern: P.text('Regex', '\\d+'),
        group: P.num('Capture group (0 = whole match)', 0),
        ignoreCase: P.bool('Ignore case', false)
      },
      run: function (t, p) {
        var re = toRegex(p.pattern, 'g' + (p.ignoreCase ? 'i' : ''));
        var out = [], m, g = Math.max(0, p.group | 0);
        while ((m = re.exec(t)) !== null) {
          out.push(m[g] != null ? m[g] : '');
          if (m.index === re.lastIndex) re.lastIndex++; // avoid zero-width loop
        }
        return unlines(out);
      }
    },

    // --- line ops ---
    dedupe: {
      title: 'Remove duplicates',
      group: 'Lines',
      desc: 'Keep only the first occurrence of each line.',
      params: { ignoreCase: P.bool('Ignore case', false) },
      run: function (t, p) {
        var seen = {}, out = [];
        lines(t).forEach(function (l) {
          var k = p.ignoreCase ? l.toLowerCase() : l;
          if (!Object.prototype.hasOwnProperty.call(seen, k)) { seen[k] = 1; out.push(l); }
        });
        return unlines(out);
      }
    },
    sort: {
      title: 'Sort lines',
      group: 'Lines',
      desc: 'Sort lines alphabetically or numerically.',
      params: {
        numeric: P.bool('Numeric', false),
        reverse: P.bool('Descending', false),
        ignoreCase: P.bool('Ignore case', false)
      },
      run: function (t, p) {
        var arr = lines(t).slice();
        arr.sort(function (a, b) {
          if (p.numeric) return num(a, 0) - num(b, 0);
          var x = p.ignoreCase ? a.toLowerCase() : a;
          var y = p.ignoreCase ? b.toLowerCase() : b;
          return x < y ? -1 : x > y ? 1 : 0;
        });
        if (p.reverse) arr.reverse();
        return unlines(arr);
      }
    },
    reverse_lines: { title: 'Reverse order', group: 'Lines', desc: 'Reverse the order of lines.', params: {}, run: function (t) { return unlines(lines(t).reverse()); } },
    tally: {
      title: 'Tally (count occurrences)',
      group: 'Lines',
      desc: 'Count how many times each line appears; output "count<sep>line", most frequent first.',
      params: { sep: P.text('Separator', '\t'), ignoreCase: P.bool('Ignore case', false) },
      run: function (t, p) {
        var counts = {}, order = [];
        lines(t).forEach(function (l) {
          var k = p.ignoreCase ? l.toLowerCase() : l;
          if (!Object.prototype.hasOwnProperty.call(counts, k)) { counts[k] = { n: 0, label: l }; order.push(k); }
          counts[k].n++;
        });
        order.sort(function (a, b) {
          if (counts[b].n !== counts[a].n) return counts[b].n - counts[a].n; // count desc
          return counts[a].label < counts[b].label ? -1 : counts[a].label > counts[b].label ? 1 : 0; // then alpha
        });
        return unlines(order.map(function (k) { return counts[k].n + p.sep + counts[k].label; }));
      }
    },
    shuffle: {
      title: 'Shuffle lines',
      group: 'Lines',
      desc: 'Randomly reorder lines (seeded, so a recipe is reproducible).',
      params: { seed: P.num('Seed', 1) },
      run: function (t, p) {
        var arr = lines(t).slice();
        // deterministic mulberry32 PRNG so recipes stay reproducible
        var s = (p.seed | 0) || 1;
        var rnd = function () {
          s |= 0; s = (s + 0x6D2B79F5) | 0;
          var x = Math.imul(s ^ (s >>> 15), 1 | s);
          x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
          return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
        };
        for (var i = arr.length - 1; i > 0; i--) {
          var j = Math.floor(rnd() * (i + 1));
          var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
        }
        return unlines(arr);
      }
    },
    number: {
      title: 'Number lines',
      group: 'Lines',
      desc: 'Prefix each line with an incrementing number.',
      params: { start: P.num('Start at', 1), sep: P.text('Separator', '. ') },
      run: function (t, p) {
        var i = num(p.start, 1);
        return mapLines(t, function (l) { return (i++) + p.sep + l; });
      }
    },
    head: { title: 'First N lines', group: 'Lines', desc: 'Keep only the first N lines.', params: { n: P.num('N', 10) }, run: function (t, p) { return unlines(lines(t).slice(0, Math.max(0, p.n | 0))); } },
    tail: { title: 'Last N lines', group: 'Lines', desc: 'Keep only the last N lines.', params: { n: P.num('N', 10) }, run: function (t, p) { return unlines(lines(t).slice(-Math.max(0, p.n | 0) || lines(t).length)); } },

    // --- wrap / affix ---
    affix: {
      title: 'Add prefix / suffix',
      group: 'Wrap',
      desc: 'Add text to the start and/or end of each non-empty line.',
      params: { prefix: P.text('Prefix', ''), suffix: P.text('Suffix', ''), includeEmpty: P.bool('Include empty lines', false) },
      run: function (t, p) {
        return mapLines(t, function (l) { return (!p.includeEmpty && l === '') ? l : p.prefix + l + p.suffix; });
      }
    },

    // --- columns / delimited data ---
    columns: {
      title: 'Select columns',
      group: 'Table',
      desc: 'Treat each line as delimited; keep/reorder columns by index (0-based, comma-separated).',
      params: {
        delimiter: P.text('Input delimiter', ','),
        select: P.text('Columns (e.g. 0,2,1)', '0'),
        outputDelimiter: P.text('Output delimiter', ',')
      },
      run: function (t, p) {
        var idx = String(p.select).split(',').map(function (x) { return parseInt(x, 10); }).filter(function (x) { return !isNaN(x); });
        return mapLines(t, function (l) {
          var cells = l.split(p.delimiter);
          return idx.map(function (i) { return cells[i] != null ? cells[i] : ''; }).join(p.outputDelimiter);
        });
      }
    },
    template: {
      title: 'Apply template',
      group: 'Table',
      desc: 'Split each line by a delimiter, then render a template. {0},{1}… are columns; {_} is the whole line.',
      params: { delimiter: P.text('Column delimiter', ','), template: P.text('Template', '{0}') },
      run: function (t, p) {
        return mapLines(t, function (l) {
          var cells = l.split(p.delimiter);
          return String(p.template).replace(/\{(_|\d+)\}/g, function (_, k) {
            if (k === '_') return l;
            var c = cells[parseInt(k, 10)];
            return c != null ? c : '';
          });
        });
      }
    },
    math: {
      title: 'Math on numbers',
      group: 'Table',
      desc: 'Apply arithmetic to each numeric line, or compute a running sum.',
      params: {
        operation: P.select('Operation', ['add', 'subtract', 'multiply', 'divide', 'round', 'running sum'], 'add'),
        operand: P.num('Operand', 1)
      },
      run: function (t, p) {
        var acc = 0;
        return mapLines(t, function (l) {
          if (l.trim() === '') return l;
          var v = num(l, NaN);
          if (isNaN(v)) return l; // leave non-numeric lines untouched
          var o = num(p.operand, 0);
          switch (p.operation) {
            case 'add': return String(v + o);
            case 'subtract': return String(v - o);
            case 'multiply': return String(v * o);
            case 'divide': return String(o === 0 ? v : v / o);
            case 'round': return String(Math.round(v));
            case 'running sum': acc += v; return String(acc);
            default: return l;
          }
        });
      }
    },

    // --- split / join / structure ---
    split: {
      title: 'Split into lines',
      group: 'Structure',
      desc: 'Split the whole text on a delimiter, producing one item per line.',
      params: { by: P.text('Delimiter', ','), trim: P.bool('Trim each piece', true) },
      run: function (t, p) {
        var parts = t.split(p.by);
        if (p.trim) parts = parts.map(function (x) { return x.trim(); });
        return unlines(parts);
      }
    },
    join: {
      title: 'Join lines',
      group: 'Structure',
      desc: 'Join all lines into one line with a separator.',
      params: { sep: P.text('Separator', ', ') },
      run: function (t, p) { return lines(t).join(p.sep); }
    },
    wrap_list: {
      title: 'Wrap as list',
      group: 'Structure',
      desc: 'Quote each item and join — handy for SQL IN (…) or JS/JSON arrays.',
      params: {
        quote: P.select('Quote', ['none', "'single'", '"double"'], "'single'"),
        sep: P.text('Separator', ', '),
        open: P.text('Open', '('),
        close: P.text('Close', ')')
      },
      run: function (t, p) {
        var q = p.quote === "'single'" ? "'" : p.quote === '"double"' ? '"' : '';
        var items = lines(t).filter(function (l) { return l !== ''; }).map(function (l) {
          if (!q) return l;
          return q + l.split(q).join('\\' + q) + q;
        });
        return p.open + items.join(p.sep) + p.close;
      }
    },

    // --- encode / decode ---
    encode: {
      title: 'Encode / decode',
      group: 'Encode',
      desc: 'Base64 or URL encode/decode the whole text.',
      params: { kind: P.select('Kind', ['base64 encode', 'base64 decode', 'url encode', 'url decode'], 'base64 encode') },
      run: function (t, p) {
        switch (p.kind) {
          case 'base64 encode': return b64encode(t);
          case 'base64 decode': return b64decode(t);
          case 'url encode': return encodeURIComponent(t);
          case 'url decode': return decodeURIComponent(t);
          default: return t;
        }
      }
    },
    json_format: {
      title: 'Format JSON',
      group: 'Encode',
      desc: 'Pretty-print or minify JSON (whole text must be valid JSON).',
      params: { mode: P.select('Mode', ['pretty', 'minify'], 'pretty'), indent: P.num('Indent', 2) },
      run: function (t, p) {
        var v = JSON.parse(t);
        return JSON.stringify(v, null, p.mode === 'minify' ? 0 : (p.indent | 0));
      }
    }
  };

  // ---- runner --------------------------------------------------------------

  function normalizeParams(op, given) {
    var spec = OPS[op];
    var out = {};
    if (!spec) return out;
    Object.keys(spec.params).forEach(function (k) {
      var meta = spec.params[k];
      var v = (given && Object.prototype.hasOwnProperty.call(given, k)) ? given[k] : meta.default;
      if (meta.type === 'number') v = num(v, meta.default);
      if (meta.type === 'bool') v = (v === true || v === 'true' || v === 1 || v === '1');
      out[k] = v;
    });
    return out;
  }

  // Run one step; returns { text, error }.
  function runStep(step, input) {
    var spec = OPS[step && step.op];
    if (!spec) return { text: input, error: 'Unknown op: ' + (step && step.op) };
    try {
      return { text: spec.run(input, normalizeParams(step.op, step)), error: null };
    } catch (e) {
      return { text: input, error: (e && e.message) || String(e) };
    }
  }

  // Run a full recipe. Returns final text and a per-step trace for the UI.
  // { output, trace: [{op, input, output, error, disabled}], error }
  function run(recipe, input) {
    var steps = (recipe && recipe.steps) || [];
    var current = input == null ? '' : String(input);
    var trace = [];
    var firstError = null;
    for (var i = 0; i < steps.length; i++) {
      var step = steps[i];
      if (step && step.disabled) {
        trace.push({ op: step.op, input: current, output: current, error: null, disabled: true });
        continue;
      }
      var before = current;
      var res = runStep(step, current);
      if (res.error && !firstError) firstError = 'Step ' + (i + 1) + ' (' + (step && step.op) + '): ' + res.error;
      current = res.text;
      trace.push({ op: step && step.op, input: before, output: current, error: res.error, disabled: false });
    }
    return { output: current, trace: trace, error: firstError };
  }

  return {
    OPS: OPS,
    run: run,
    runStep: runStep,
    normalizeParams: normalizeParams,
    version: '1.0.0'
  };
});
