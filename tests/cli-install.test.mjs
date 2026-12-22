import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from '../vendor/yaml.mjs'

const entry = fileURLToPath(new URL('../fxguard.mjs', import.meta.url))
const spec = { command: process.execPath, args: [entry, 'mcp'] }
const json = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const { version } = json('../package.json')

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'fxguard CLI 汇盾-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const env = {
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    CODEX_HOME: join(home, '.codex'), DSH_HOME: join(home, '.dsh'), FXGUARD_HOME: join(home, '.fxguard'),
    PATH: join(home, 'bin'), SystemRoot: process.env.SystemRoot, NODE_DISABLE_COMPILE_CACHE: '1'
  }
  function run(status, ...args) {
    const result = spawnSync(process.execPath, args, {
      cwd: home, env, encoding: 'utf8', timeout: 30_000, windowsHide: true
    })
    assert.ifError(result.error)
    assert.equal(result.status, status, result.stdout + result.stderr)
    if (status === 0) return result.stdout.trim()
    assert.equal(result.stdout, '')
    return JSON.parse(result.stderr).error
  }
  assert.equal(run(0, '-p', 'require("node:os").homedir()'), home)
  return { home, cli: (...args) => run(0, entry, ...args), reject: (...args) => run(1, entry, ...args) }
}

test('version and help aliases match the installed package and advertise the client commands', t => {
  const { cli } = fixture(t)
  for (const arg of ['version', '--version', '-v']) assert.equal(cli(arg), version)
  const help = cli('help')
  for (const arg of ['--help', '-h']) assert.equal(cli(arg), help)
  assert.ok(help.includes('FXGuard ' + version))
  for (const word of ['doctor', 'install', 'uninstall', 'check', 'verify', 'config',
    'codex', 'workbuddy', 'desktop', 'web', 'vscode', 'mcp']) assert.match(help, new RegExp('\\b' + word + '\\b'))
})

test('manual configurations round-trip absolute Node and project paths outside the project cwd', t => {
  const { home, cli } = fixture(t)
  const config = name => cli('config', name)
  // The emitted TOML subset uses a double-quoted string and a string array, both valid JSON.
  const lines = config('codex').split(/\r?\n/)
  assert.equal(lines.length, 3)
  assert.equal(lines[0], '[mcp_servers.fxguard]')
  assert.equal(JSON.parse(/^command\s*=\s*(.+)$/.exec(lines[1])[1]), spec.command)
  assert.deepEqual(JSON.parse(/^args\s*=\s*(.+)$/.exec(lines[2])[1]), spec.args)
  for (const target of ['workbuddy', 'mcp']) {
    assert.deepEqual(JSON.parse(config(target)), { mcpServers: { fxguard: { ...spec, env: {} } } })
  }
  assert.deepEqual(JSON.parse(config('vscode')), { servers: { fxguard: { type: 'stdio', ...spec } } })
  for (const target of ['desktop', 'web', 'dsh-desktop', 'dsh-web']) {
    assert.deepEqual(parse(config(target)), [{ insert: [{
      id: 'mcp-fxguard', name: '@deepseek-ai/dsh-mcp-client',
      config: { serverName: 'fxguard', transport: 'stdio', ...spec }
    }] }])
  }
  assert.deepEqual(readdirSync(home), [])
})

test('missing or invalid targets fail before applying even the first valid registration', t => {
  const { home, reject } = fixture(t)
  mkdirSync(join(home, '.workbuddy'))
  for (const action of ['install', 'uninstall', 'check', 'verify', 'config']) {
    assert.match(reject(action), /fxguard install/)
  }
  assert.match(reject('config', 'unknown'), /fxguard config/)
  for (const action of ['install', 'uninstall']) {
    assert.match(reject(action, 'workbuddy', 'unknown'), /fxguard install/)
    assert.match(reject(action, 'vscode'), /fxguard install/)
  }
  assert.deepEqual(readdirSync(home, { recursive: true }), ['.workbuddy'])
})

test('doctor reports nine tools, sample hedge and roll amounts, and the bundled offline date', t => {
  const { home, cli } = fixture(t)
  const report = JSON.parse(cli('doctor'))
  assert.equal(report.ok, true)
  assert.equal(report.results.length, 1)
  assert.deepEqual(report.results[0], {
    client: 'self', ok: true, version, tools: 9, calls: 4,
    netUsd: 800_000, hedgeUsd: 600_000, shortfallUsd: 200_000, adjustmentCny: -4_000,
    offlineDate: json('../data/ecb-reference.json').observations.at(-1).date
  })
  assert.deepEqual(readdirSync(home), [])
})
