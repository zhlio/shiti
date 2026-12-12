// Build failures must preserve the last APK and clean temporary workspaces.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'shiti-build-test-'));
try {
  for (const dir of ['scripts', 'static', 'android/res', 'bin', 'work']) {
    fs.mkdirSync(path.join(fixture, dir), { recursive: true });
  }
  fs.copyFileSync(path.join(root, 'scripts/build-apk.sh'), path.join(fixture, 'scripts/build-apk.sh'));
  fs.writeFileSync(path.join(fixture, 'android/debug.keystore'), 'existing-local-key');
  fs.writeFileSync(path.join(fixture, 'android.jar'), 'SDK fixture');
  const tool = path.join(fixture, 'bin/tool');
  fs.writeFileSync(tool, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const name = path.basename(process.argv[1]);
const args = process.argv.slice(2);
if (process.env.SHITI_BUILD_FAIL === name || (process.env.SHITI_BUILD_FAIL === 'verify' && name === 'apksigner' && args[0] === 'verify')) process.exit(9);
if (name === 'aapt' && args[0] === 'package') fs.writeFileSync(args[args.indexOf('-F') + 1], 'unsigned');
if (name === 'dx') fs.writeFileSync(args.find(a => a.startsWith('--output=')).slice(9), 'dex');
if (name === 'zipalign') fs.copyFileSync(args[2], args[3]);
if (name === 'apksigner' && args[0] === 'sign') fs.writeFileSync(args[args.indexOf('--out') + 1], 'verified-fixture-apk');
if (name === 'keytool') process.exit(10); // Existing local signing material must be reused.
`, { mode: 0o755 });
  for (const name of ['aapt', 'javac', 'zipalign', 'apksigner', 'keytool', 'dx']) {
    fs.symlinkSync('tool', path.join(fixture, 'bin', name));
  }
  const output = path.join(fixture, 'test package.apk');
  const env = { ...process.env, PATH: path.join(fixture, 'bin') + path.delimiter + process.env.PATH,
    ANDROID_JAR: path.join(fixture, 'android.jar'), DX_COMMAND: path.join(fixture, 'bin/dx'), TMPDIR: path.join(fixture, 'work') };
  for (const failure of ['javac', 'apksigner', 'verify', '']) {
    fs.writeFileSync(output, 'last-good-apk');
    const result = spawnSync('bash', [path.join(fixture, 'scripts/build-apk.sh'), output], {
      env: { ...env, SHITI_BUILD_FAIL: failure }, encoding: 'utf8', timeout: 15000,
    });
    assert.ifError(result.error);
    if (failure) {
      assert.notEqual(result.status, 0, failure);
      assert.equal(fs.readFileSync(output, 'utf8'), 'last-good-apk', failure + ' replaced the previous APK');
    } else {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(fs.readFileSync(output, 'utf8'), 'verified-fixture-apk');
    }
    assert.deepEqual(fs.readdirSync(path.join(fixture, 'work')), [], failure + ' leaked a build directory');
    assert.deepEqual(fs.readdirSync(fixture).filter(name => name.startsWith('test package.apk.')), []);
    assert.equal(fs.readFileSync(path.join(fixture, 'android/debug.keystore'), 'utf8'), 'existing-local-key');
  }
  console.log('build: failed compilation/signature/verification preserve APK; success replaces it; temporary files cleaned');
} finally {
  fs.rmSync(fixture, { recursive: true, force: true });
}
