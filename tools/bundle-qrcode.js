const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const entryPath = require.resolve('qrcode/lib/browser.js', { paths: [ROOT] });
const outPath = path.join(ROOT, 'public', 'vendor', 'qrcode.js');

const modules = new Map();

function resolveDep(fromFile, req) {
  if (req === './to-sjis' || req === './to-sjis.js') {
    const sjisBrowser = path.join(ROOT, 'node_modules', 'qrcode', 'helper', 'to-sjis-browser.js');
    if (fs.existsSync(sjisBrowser)) return sjisBrowser;
  }
  return require.resolve(req, { paths: [path.dirname(fromFile), ROOT] });
}

function collect(filePath) {
  const norm = path.resolve(filePath);
  if (modules.has(norm)) return modules.get(norm).id;

  const id = modules.size;
  modules.set(norm, { id, code: '', deps: {} });

  const code = fs.readFileSync(norm, 'utf8');
  const deps = {};
  const re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    const req = m[1];
    if (req === 'fs' || req === 'pngjs') continue;
    const target = resolveDep(norm, req);
    deps[req] = collect(target);
  }
  modules.set(norm, { id, code, deps });
  return id;
}

const entryId = collect(entryPath);

const entries = [];
for (const [, mod] of modules.entries()) {
  entries.push(
    `${mod.id}: [function(require, module, exports) {\n${mod.code}\n}, ${JSON.stringify(mod.deps)}]`
  );
}

const bundle = `(function(global) {
  var modules = {\n${entries.join(',\n')}\n  };
  var cache = {};
  function req(id) {
    if (cache[id]) return cache[id].exports;
    var entry = modules[id];
    if (!entry) throw new Error('Module not found: ' + id);
    var m = { exports: {} };
    cache[id] = m;
    entry[0](function(name) {
      var depId = entry[1][name];
      if (depId === undefined) throw new Error('Dependency not bundled: ' + name);
      return req(depId);
    }, m, m.exports);
    return m.exports;
  }
  global.QRCode = req(${entryId});
})(typeof window !== 'undefined' ? window : globalThis);
`;

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, bundle, 'utf8');

// Verify bundle inside isolated VM context
const sandbox = { window: {}, TextEncoder };
sandbox.globalThis = sandbox;
vm.runInNewContext(bundle, sandbox);
sandbox.window.QRCode.toString('http://192.168.0.50:3456', { type: 'svg', margin: 1 }, (err, svg) => {
  if (err) throw err;
  if (!svg || !svg.trim().startsWith('<svg')) {
    throw new Error('Bundle verification failed: invalid SVG output');
  }
  console.log(`QRCode bundle OK (${Buffer.byteLength(bundle)} bytes, SVG ${svg.length} chars)`);
});
