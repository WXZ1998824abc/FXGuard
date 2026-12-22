#!/usr/bin/env node
// Register the local stdio server. Never print raw client configuration or command output.
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual as same } from 'node:util'

const { parseDocument } = await import(existsSync(new URL('../vendor/yaml.mjs', import.meta.url))
  ? '../vendor/yaml.mjs' : 'yaml')
const home = homedir()
const paths = {
  codex: join(resolve(process.env.CODEX_HOME || join(home, '.codex')), 'config.toml'),
  workbuddy: join(home, '.workbuddy', 'mcp.json')
}
for (const profile of ['desktop', 'web']) {
  paths[profile] = join(resolve(process.env.DSH_HOME || join(home, '.dsh')), 'profiles', profile, 'cordis.patch.yml')
}
const name = 'fxguard'
const entry = fileURLToPath(new URL('../fxguard.mjs', import.meta.url))
const spec = { command: process.execPath, args: [entry, 'mcp'] }
const dshId = 'mcp-fxguard'
const dshServer = { id: dshId, name: '@deepseek-ai/dsh-mcp-client',
  config: { serverName: name, transport: 'stdio', ...spec } }
const dshPatch = { insert: [dshServer] }
const wbServer = { ...spec, env: {} }
const usage = 'node scripts/connect.mjs [--check|--apply|--remove] [codex|workbuddy|desktop|web ...]'
const argv = process.argv.slice(2)
const flags = argv.filter(x => x.startsWith('-'))
const action = flags[0] || '--check'
const targets = [...new Set(argv.filter(x => !x.startsWith('-')))]
if (['--help', '-h'].includes(action)) {
  console.log(usage + '\n默认只检查。修改请显式指定客户端。desktop、web 指 DeepSeek Harness 配置。')
  process.exit(0)
}
if (flags.length > 1 || !['--check', '--apply', '--remove'].includes(action) ||
    targets.some(t => !Object.hasOwn(paths, t)) || (action !== '--check' && !targets.length)) {
  console.error(usage)
  process.exit(2)
}
if (!targets.length) targets.push(...Object.keys(paths))

class Notice extends Error {}
function ensure(ok, message = '配置格式不受支持，已停止。') {
  if (!ok) throw new Notice(message)
}
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const eol = s => s.includes('\r\n') ? '\r\n' : '\n'
const collision = '存在同名或已自定义条目，为避免覆盖或错删已跳过。'
const changed = '检测到配置同时被修改，已停止。请关闭客户端后重试。'

function snapshot(file) {
  const st = lstatSync(file, { throwIfNoEntry: false })
  if (!st) return null
  ensure(st.isFile() && st.nlink === 1 && st.size <= 16 * 1024 * 1024, '仅支持常规、非链接的小型配置文件。')
  const raw = readFileSync(file)
  const text = raw.toString('utf8')
  ensure(raw.equals(Buffer.from(text, 'utf8')), '仅支持 UTF-8 编码的配置文件。')
  return text
}

function protect(file, before) {
  ensure(snapshot(file) === before, changed)
  if (before === null) return
  const backup = file + '.fxguard-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID() + '.bak'
  writeFileSync(backup, before, { flag: 'wx', mode: 0o600, flush: true })
  ensure(snapshot(backup) === before, '备份校验未通过，未修改配置。')
  console.log('  备份 ' + backup)
  ensure(snapshot(file) === before, changed)
}

function commit(file, before, after) {
  protect(file, before)
  const tmp = file + '.fxguard-' + randomUUID() + '.tmp'
  writeFileSync(tmp, after, { flag: 'wx', mode: 0o600, flush: true })
  try {
    ensure(snapshot(file) === before, changed)
    renameSync(tmp, file)
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp)
  }
  ensure(snapshot(file) === after, '写入后的配置有变化，请检查同目录备份。')
}

function docFor(s, json = false) {
  const doc = parseDocument(s, { uniqueKeys: true, logLevel: 'silent', schema: json ? 'json' : 'core' })
  ensure(doc.errors.length === 0, '配置存在语法错误、重复键或多份文档，已停止。')
  return doc
}

function readWB(s) {
  const obj = JSON.parse(s)
  ensure(isObject(obj?.mcpServers), 'WorkBuddy 缺少 mcpServers 对象。')
  const servers = docFor(s, true).get('mcpServers', true)
  ensure(servers?.flow && s[servers.range[0]] === '{')
  const found = servers.items.filter(p => String(p.key.value).toLowerCase() === name)
  ensure(!found.length || (found.length === 1 && same(obj.mcpServers[name], wbServer)), collision)
  return { obj, servers, present: found.length === 1 }
}

// Insert only our own JSON key. Keep other keys, escaping and surrounding whitespace intact.
function patchWB(s, state, add) {
  const { obj, servers } = state
  const nl = eol(s)
  const start = servers.range[0] + 1
  let next
  if (add) {
    const indent = '    '
    const value = JSON.stringify(wbServer, null, 2).replaceAll('\n', nl + indent)
    const part = nl + indent + '"fxguard": ' + value + (servers.items.length ? ',' : '')
    next = s.slice(0, start) + part + s.slice(start)
    obj.mcpServers[name] = wbServer
  } else {
    const pairs = servers.items
    const i = pairs.findIndex(p => p.key.value === name)
    const pair = pairs[i]
    const left = i === 0 ? start : pairs[i - 1].value.range[1]
    let right = pair.value.range[1]
    if (!i && pairs.length > 1) {
      const comma = s.indexOf(',', right)
      ensure(comma >= right && comma < pairs[1].key.range[0])
      right = comma + 1
    }
    next = s.slice(0, left) + s.slice(right)
    delete obj.mcpServers[name]
  }
  ensure(same(readWB(next).obj, obj), 'WorkBuddy 其他条目校验失败，未写入。')
  return next
}

function readDSH(s) {
  const doc = docFor(s)
  const rows = doc.toJS({ maxAliasCount: 100 }) ?? []
  ensure(Array.isArray(rows) && (!doc.contents?.flow || !rows.length))
  const matches = rows.filter(row => same(row, dshPatch))
  ensure(matches.length <= 1, collision)
  const rest = rows.filter(row => !same(row, dshPatch))
  function check(node, depth = 0) {
    ensure(depth < 80)
    if (!node || typeof node !== 'object') return
    ensure(String(node.serverName).toLowerCase() !== name && node.id !== dshId, collision)
    for (const child of Object.values(node)) check(child, depth + 1)
  }
  check(rest)
  return { doc, rows, present: !!matches.length, rest }
}

function dshBlock(nl, mode) {
  return ['# FXGuard MCP begin ' + mode, '- insert:', '    - id: ' + dshId,
    '      name: "@deepseek-ai/dsh-mcp-client"', '      config:', '        serverName: fxguard',
    '        transport: stdio', '        command: ' + JSON.stringify(spec.command),
    '        args: ' + JSON.stringify(spec.args), '# FXGuard MCP end', ''].join(nl)
}

// A marked block permits byte-for-byte removal without serializing other plugins or tags.
function patchDSH(s, state, add) {
  const nl = eol(s)
  let next
  if (add) {
    ensure(!s.includes('# FXGuard MCP begin'), collision)
    if (state.doc.contents?.flow) {
      const [a, b] = state.doc.contents.range
      ensure(s.slice(a, b) === '[]' && /^\s*$/.test(s.slice(b)))
      next = s.slice(0, a) + dshBlock(nl, 'empty') + s.slice(b)
    } else {
      const sep = s && !s.endsWith('\n') ? nl : ''
      next = s + sep + dshBlock(nl, sep ? 'newline' : 'append')
    }
  } else {
    const m = s.match(/^# FXGuard MCP begin (append|newline|empty)\r?$/m)
    ensure(m, '未找到本脚本的完整标记，不移除手工配置。')
    const block = (m[1] === 'newline' ? nl : '') + dshBlock(nl, m[1])
    ensure(s.includes(block) && s.indexOf(block) === s.lastIndexOf(block), collision)
    next = s.replace(block, m[1] === 'empty' ? '[]' : '')
  }
  ensure(same(readDSH(next).rows, add ? [...state.rows, dshPatch] : state.rest),
    'DeepSeek Harness 其他条目校验失败，未写入。')
  return next
}

function codex(args) {
  return spawnSync(process.platform === 'win32' ? 'codex.exe' : 'codex', ['mcp', ...args], {
    shell: false, windowsHide: true, encoding: 'utf8', timeout: 20000, maxBuffer: 4 * 1024 * 1024
  })
}

function codexPresent() {
  const result = codex(['get', '--json', name])
  ensure(!result.error, '无法运行 Codex CLI，请检查 PATH 和访问权限。')
  if (result.status !== 0) {
    ensure(/No MCP server named ['"]fxguard['"] found/i.test(result.stderr),
      'Codex CLI 无法验证条目，未继续修改。')
    return false
  }
  const entry = JSON.parse(result.stdout)
  const tr = entry.transport
  ensure(entry.name === name && entry.enabled !== false && tr?.type === 'stdio' &&
    tr.command === spec.command && same(tr.args, spec.args) && !tr.cwd &&
    !Object.keys(tr.env || {}).length && !tr.env_vars?.length &&
    !entry.startup_timeout_sec && !entry.tool_timeout_sec &&
    !entry.enabled_tools?.length && !entry.disabled_tools?.length, collision)
  return true
}

function run(target) {
  const file = paths[target]
  const before = snapshot(file)
  const isCodex = target === 'codex'
  const isWB = target === 'workbuddy'
  if (!isCodex && before === null) {
    ensure(action === '--check', '未发现现有配置，不新建客户端档案。')
    return '未发现现有配置'
  }
  const bom = before?.startsWith('\ufeff') ? '\ufeff' : ''
  const s = before?.slice(bom.length)
  const read = isWB ? readWB : readDSH
  const state = isCodex ? { present: codexPresent() } : read(s)
  const add = action === '--apply'
  if (action === '--check' && !isCodex && !state.present) {
    const transform = isWB ? patchWB : patchDSH
    const preview = transform(s, state, true)
    ensure(transform(preview, read(preview), false) === s, '模拟注册及还原未通过，未写入。')
  }
  if (action === '--check' || add === state.present) return state.present ? '已注册' : '未注册'
  if (add) ensure(existsSync(entry), '未找到 fxguard.mjs，请先构建。')
  if (isCodex) {
    ensure(before !== null || !state.present, '找不到对应的 Codex 用户配置，未继续修改。')
    protect(file, before)
    const result = codex(add ? ['add', name, '--', spec.command, ...spec.args] : ['remove', name])
    ensure(!result.error && result.status === 0 && codexPresent() === add,
      'Codex 命令执行或回读失败，请核对注册状态和备份。')
  } else {
    const after = (isWB ? patchWB : patchDSH)(s, state, add)
    ensure(read(after).present === add)
    commit(file, before, bom + after)
  }
  return add ? '已注册，请重启客户端或新建会话' : '已移除，请重启客户端或新建会话'
}

for (const target of targets) {
  try {
    console.log(target + '  ' + run(target))
  } catch (err) {
    const message = err instanceof Notice ? err.message : '无法安全读写或解析配置，请检查文件及权限。'
    console.error(target + '  ' + message)
    process.exitCode = 1
  }
}
