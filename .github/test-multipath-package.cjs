// Verify extracted APK and IPK payloads (and optional archive headers) against their source tree.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const [source, apk, ipk, apkArchive, ipkArchive] = process.argv.slice(2);
let files = 0;
function compare(tree, prefix) {
  for (const entry of fs.readdirSync(tree, { withFileTypes: true })) {
    assert.ok(!entry.name.startsWith('._'), 'AppleDouble artifact');
    const current = path.join(tree, entry.name);
    const relative = path.join(prefix, entry.name);
    if (entry.isDirectory()) compare(current, relative);
    else {
      for (const root of [apk, ipk]) {
        const target = path.join(root, relative);
        if (entry.isSymbolicLink()) assert.equal(fs.readlinkSync(target), fs.readlinkSync(current));
        else {
          const mode = fs.statSync(target).mode & 0o777;
          const expectedMode = fs.statSync(current).mode & 0o755;
          assert.deepEqual(fs.readFileSync(target), fs.readFileSync(current), relative);
          assert.equal(mode, expectedMode, relative + ' mode');
          assert.equal(mode & 0o022, 0, relative + ' must not be group/world-writable (' + mode.toString(8) + ')');
        }
      }
      files++;
    }
  }
}
compare(path.join(source, 'root'), '');
compare(path.join(source, 'htdocs'), 'www');
const translation = 'usr/lib/lua/luci/i18n/homeproxy.zh-cn.lmo';
assert.ok(fs.statSync(path.join(apk, translation)).size > 1000);
assert.deepEqual(fs.readFileSync(path.join(apk, translation)), fs.readFileSync(path.join(ipk, translation)));
assert.match(fs.readFileSync(path.join(apk, 'lib/apk/packages/luci-app-homeproxy.conffiles'), 'utf8'), /\/etc\/config\/homeproxy/);
if (apkArchive) {
  const apkBin = process.env.APK_BIN || 'apk';
  const dump = execFileSync(apkBin, ['adbdump', apkArchive], { encoding: 'utf8' });
  const owners = [...dump.matchAll(/^\s*(user|group):\s*(\S+)$/gm)];
  assert.ok(owners.length > 0, 'expected ACL user/group entries in APK adbdump');
  for (const [, field, value] of owners) {
    assert.equal(value, 'root', `APK ACL ${field} must be root, got ${value}`);
  }
}
if (ipkArchive) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-ipk-check-'));
  try {
    execFileSync('tar', ['-xzf', ipkArchive, '-C', tmp]);
    for (const member of ['data.tar.gz', 'control.tar.gz']) {
      const list = execFileSync('tar', ['--numeric-owner', '-tvzf', path.join(tmp, member)], { encoding: 'utf8' }).trim().split('\n');
      assert.ok(list.length > 0, `expected entries in ${member}`);
      for (const line of list) {
        const cols = line.trim().split(/\s+/);
        assert.equal(cols[1], '0/0', `${member} entry must have numeric owner 0/0: ${line}`);
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
console.log('PASS: ' + files + ' source files match both APK/IPK bytes and modes; translations identical, UCI config protected' + (apkArchive || ipkArchive ? ', root:root (0/0) ownership verified' : ''));
