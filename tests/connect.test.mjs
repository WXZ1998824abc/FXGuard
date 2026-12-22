import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from '../vendor/yaml.mjs'

const entry = fileURLToPath(new URL('../fxguard.mjs', import.meta.url))
const connect = fileURLToPath(new URL('../scripts/connect.mjs', import.meta.url))
const verify = fileURLToPath(new URL('../scripts/verify-clients.mjs', import.meta.url))
const read = file => readFileSync(file, 'utf8')
const backups = file => readdirSync(dirname(file)).filter(n => n.startsWith(basename(file) + '.fxguard-'))
  .map(n => read(join(dirname(file), n)))

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'fxguard install-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const bin = join(home, 'bin')
  const env = {
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    CODEX_HOME: join(home, '.codex'), DSH_HOME: join(home, '.dsh'), FXGUARD_HOME: join(home, '.fxguard'),
    PATH: process.platform === 'win32' ? bin : bin + delimiter + dirname(process.execPath),
    SystemRoot: process.env.SystemRoot, NODE_DISABLE_COMPILE_CACHE: '1'
  }
  function run(status, ...args) {
    const result = spawnSync(process.execPath, args, { cwd: home, env, encoding: 'utf8', timeout: 30_000 })
    assert.ifError(result.error)
    assert.equal(result.status, status, result.stdout + result.stderr)
    return result.stdout + result.stderr
  }
  // Fail closed before invoking any installer if the test HOME was not honored.
  assert.equal(run(0, '-p', 'require("node:os").homedir()').trim(), home)
  const wb = join(home, '.workbuddy', 'mcp.json')
  const desktop = join(env.DSH_HOME, 'profiles', 'desktop', 'cordis.patch.yml')
  const web = join(env.DSH_HOME, 'profiles', 'web', 'cordis.patch.yml')
  const codex = join(env.CODEX_HOME, 'config.toml')
  const init = (...files) => files.forEach(f => mkdirSync(dirname(f), { recursive: true }))
  return { run, home, bin, wb, desktop, web, codex, init }
}

test('uninitialized hosts, check mode, and an omitted or invalid target never create files', t => {
  const { run, home } = fixture(t)
  const targets = ['codex', 'workbuddy', 'desktop', 'dsh-web']
  run(0, connect, '--check', ...targets)
  run(1, connect, '--apply', 'workbuddy', 'desktop', 'dsh-web')
  run(0, connect, '--remove', ...targets)
  run(2, connect, '--apply')
  run(2, connect, '--apply', 'desktop', 'unknown')
  assert.deepEqual(readdirSync(home), [])
})

test('doctor runs a self-contained MCP test without requiring any client configuration', t => {
  const { run, home } = fixture(t)
  const report = JSON.parse(run(0, entry, 'doctor'))
  assert.equal(report.ok, true)
  assert.deepEqual(report.results.map(r => r.client), ['self'])
  assert.ok(report.results[0].calls >= 4 && report.results[0].tools >= 9)
  run(2, verify, 'self', 'workbuddy')
  assert.deepEqual(readdirSync(home), [])
})

test('new per-profile registrations launch MCP and can be removed independently', t => {
  const { run, wb, desktop, web, init } = fixture(t)
  init(wb, desktop, web)
  const trust = join(dirname(desktop), 'trust.json')
  writeFileSync(trust, '{"approval":false}')
  const targets = ['workbuddy', 'dsh-desktop', 'desktop', 'dsh-web']
  run(0, entry, 'check', ...targets)
  for (const file of [wb, desktop, web]) assert.equal(existsSync(file), false)
  run(0, entry, 'install', 'workbuddy')
  assert.deepEqual(JSON.parse(read(wb)).mcpServers.fxguard,
    { command: process.execPath, args: [entry, 'mcp'], env: {} })
  for (const file of [desktop, web]) assert.equal(existsSync(file), false)
  run(0, connect, '--apply', 'desktop', 'web')
  const before = [wb, desktop, web].map(read)
  run(0, connect, '--apply', ...targets)
  run(0, connect, '--check', ...targets)
  assert.deepEqual([wb, desktop, web].map(read), before)
  for (const file of [wb, desktop, web]) assert.deepEqual(backups(file), [])
  const report = JSON.parse(run(0, entry, 'verify', ...targets))
  assert.equal(report.ok, true)
  assert.deepEqual(report.results.map(r => r.client), ['workbuddy', 'desktop', 'web'])
  for (const r of report.results) assert.ok(r.ok && r.tools >= 9 && r.calls >= 4)
  run(0, entry, 'uninstall', 'dsh-desktop')
  assert.deepEqual(parse(read(desktop)), [])
  assert.equal(read(web), before[2])
  assert.equal(read(wb), before[0])
  run(0, connect, '--remove', ...targets)
  assert.deepEqual(JSON.parse(read(wb)), { mcpServers: {} })
  assert.deepEqual(parse(read(web)), [])
  assert.equal(read(trust), '{"approval":false}')
  for (const [i, file] of [wb, desktop, web].entries()) assert.deepEqual(backups(file), [before[i]])
})

test('empty JSON objects, missing server maps, empty YAML and comments are handled safely', t => {
  const { run, wb, desktop, web, init } = fixture(t)
  init(wb, desktop, web)
  for (const old of ['{}', '\ufeff{"preferences":{"lang":"zh"}}\r\n']) {
    writeFileSync(wb, old)
    writeFileSync(desktop, '')
    writeFileSync(web, '# keep\r\n[]\r\n')
    const targets = ['workbuddy', 'desktop', 'web']
    run(0, connect, '--check', ...targets)
    assert.equal(read(wb), old)
    run(0, connect, '--apply', ...targets)
    assert.ok(backups(wb).includes(old))
    assert.ok(JSON.parse(read(wb).trim()).mcpServers.fxguard)
    run(0, connect, '--remove', ...targets)
    assert.deepEqual(JSON.parse(read(wb).trim()), { ...JSON.parse(old.trim()), mcpServers: {} })
    assert.equal(read(wb).startsWith('\ufeff'), old.startsWith('\ufeff'))
    assert.equal(read(desktop), '')
    assert.equal(read(web), '# keep\r\n[]\r\n')
  }
})

test('preserves unrelated clients, UTF-8 BOM, line endings, comments and existing approvals', t => {
  const { run, wb, desktop, init } = fixture(t)
  init(wb, desktop)
  const original = [
    '\ufeff{\r\n  "mcpServers": {"other":{"command":"keep","approved":false}}, "version": 1\r\n}\r\n',
    '\ufeff# leave intact\r\n- insert:\r\n    - id: other\r\n      config: { serverName: keep }'
  ]
  const files = [wb, desktop]
  files.forEach((f, i) => writeFileSync(f, original[i]))
  run(0, connect, '--apply', 'workbuddy', 'desktop')
  files.forEach((f, i) => assert.deepEqual(backups(f), [original[i]]))
  run(0, connect, '--remove', 'workbuddy', 'desktop')
  assert.deepEqual(files.map(read), original)
})

test('conflicting, user-modified and ambiguous registrations cannot be replaced or removed', t => {
  const { run, wb, desktop, web, init } = fixture(t)
  const files = [wb, desktop, web]
  init(...files)
  run(0, connect, '--apply', 'workbuddy', 'desktop')
  const modified = [
    JSON.stringify({ mcpServers: { fxguard: { ...JSON.parse(read(wb)).mcpServers.fxguard, disabled: true } } }),
    read(desktop).replace('transport: stdio', 'transport: custom'),
    '- insert:\n    - id: other\n      config: { serverName: FXGuard, key: fixture-secret }\n'
  ]
  files.forEach((f, i) => writeFileSync(f, modified[i]))
  for (const action of ['--check', '--apply', '--remove']) {
    const output = run(1, connect, action, 'workbuddy', 'desktop', 'web')
    assert.doesNotMatch(output, /fixture-secret/)
    assert.deepEqual(files.map(read), modified)
  }
  for (const invalid of ['{"mcpServers":null}', '{"mcpServers":{},"mcpServers":{}}', '[]']) {
    writeFileSync(wb, invalid)
    run(1, connect, '--apply', 'workbuddy')
    assert.equal(read(wb), invalid)
  }
  files.forEach(f => assert.deepEqual(backups(f), []))
})

test('Codex CLI add/get/remove with a PATH-local mock, Windows npm shim and real stdio server', t => {
  const { run, bin, codex, init } = fixture(t)
  const win = process.platform === 'win32'
  const mock = win ? join(bin, 'node_modules', '@openai', 'codex', 'bin', 'codex.js') : join(bin, 'codex')
  init(mock, codex)
  if (win) writeFileSync(join(bin, 'codex.cmd'), '@exit /b 99\r\n')
  // The mock only stores JSON in the throwaway profile. Never consult the machine's PATH.
  writeFileSync(mock, '#!/usr/bin/env node\n' + [
    "const fs = require('node:fs'), path = require('node:path')",
    "if (process.env.CODEX_HOME !== path.join(process.cwd(), '.codex')) process.exit(9)",
    "const file = path.join(process.env.CODEX_HOME, 'config.toml')",
    "const [group, action, ...args] = process.argv.slice(2)",
    "if (group !== 'mcp' || !args.includes('fxguard')) process.exit(8)",
    "if (action === 'get') {",
    "  if (fs.existsSync(file)) console.log(fs.readFileSync(file, 'utf8'))",
    "  else { console.error(\"No MCP server named 'fxguard' found\"); process.exit(1) }",
    "} else if (action === 'add' && args[1] === '--') {",
    "  fs.writeFileSync(file, JSON.stringify({name:args[0], transport:{type:'stdio',command:args[2],args:args.slice(3)}}))",
    "} else if (action === 'remove') fs.unlinkSync(file)",
    "else process.exit(7)"
  ].join('\n'), { mode: 0o700 })
  run(0, connect, '--check', 'codex')
  assert.equal(existsSync(codex), false)
  run(0, connect, '--apply', 'codex')
  const registered = read(codex)
  run(0, connect, '--apply', 'codex')
  assert.deepEqual(backups(codex), [])
  assert.equal(JSON.parse(run(0, verify, 'codex')).ok, true)
  run(0, connect, '--remove', 'codex')
  assert.equal(existsSync(codex), false)
  assert.deepEqual(backups(codex), [registered])
})
