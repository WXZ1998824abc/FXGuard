#!/usr/bin/env node
// Verify the installed launch commands via independent SDK handshakes, without a model or GUI.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual as same } from 'node:util'
import { Client, StdioClientTransport } from '../vendor/client.mjs'
import { parse } from '../vendor/yaml.mjs'
import { clientAlias, codex } from './connect.mjs'

const clients = ['codex', 'workbuddy', 'desktop', 'web']
const requested = [...new Set(process.argv.slice(2).map(clientAlias))]
if (requested.some(x => !clients.includes(x)) && !(requested.length === 1 && requested[0] === 'self')) {
  console.error('node scripts/verify-clients.mjs self | [codex|workbuddy|desktop|web|dsh-desktop|dsh-web ...]')
  process.exit(2)
}
const projectEntry = fileURLToPath(new URL('../fxguard.mjs', import.meta.url))
const home = homedir()
const expected = ['fx_status', 'fx_analyze_order', 'fx_plan_roll', 'fx_rates', 'fx_put_option',
  'fx_swap', 'fx_portfolio', 'fx_monitor', 'fx_reconcile']
const timeout = 15000
const readText = file => readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
const requireMatch = ok => { if (!ok) throw new Error('verification failed') }

function installed(client) {
  if (client === 'self') return { command: process.execPath, args: [projectEntry, 'mcp'] }
  if (client === 'codex') {
    const p = codex(['get', '--json', 'fxguard'])
    requireMatch(p.status === 0 && !p.error)
    const row = JSON.parse(p.stdout)
    requireMatch(row.name === 'fxguard' && row.enabled !== false && row.transport?.type === 'stdio')
    return row.transport
  }
  if (client === 'workbuddy') {
    const doc = JSON.parse(readText(join(home, '.workbuddy', 'mcp.json')))
    const row = doc.mcpServers?.fxguard
    requireMatch(row && !row.disabled && row.enabled !== false && (row.type ?? 'stdio') === 'stdio')
    return row
  }
  const dsh = resolve(process.env.DSH_HOME || join(home, '.dsh'))
  const content = readText(join(dsh, 'profiles', client, 'cordis.patch.yml'))
  const patches = parse(content, { logLevel: 'silent', uniqueKeys: true, maxAliasCount: 100 })
  const rows = patches.flatMap(p => p?.insert ?? [p])
    .filter(row => row?.id === 'mcp-fxguard' || row?.config?.serverName === 'fxguard')
  const row = rows[0]
  requireMatch(rows.length === 1 && row.name === '@deepseek-ai/dsh-mcp-client' && !row.disabled &&
    row.config?.serverName === 'fxguard' && row.config.transport === 'stdio')
  return row.config
}

async function verify(clientName) {
  const client = new Client({ name: 'fxguard-config-check', version: '1.0.0' })
  let stage = '读取注册配置'
  try {
    const config = installed(clientName)
    stage = '校验 Node、入口及启动参数'
    requireMatch(config.command === process.execPath && same(config.args, [projectEntry, 'mcp']) &&
      !config.cwd && !config.url && !config.env_vars?.length && !Object.keys(config.env || {}).length)
    // Do not forward host-configured environment variables, credentials, flags or working directories.
    const transport = new StdioClientTransport({
      command: config.command, args: config.args, stderr: 'ignore'
    })
    stage = 'initialize'
    await client.connect(transport, { timeout })
    const info = client.getServerVersion()
    requireMatch(info?.name === 'fxguard' && /^\d+\.\d+\.\d+$/.test(info.version))
    stage = 'tools/list'
    const { tools } = await client.listTools({}, { timeout })
    const names = tools.map(t => t.name)
    requireMatch(new Set(names).size === names.length && expected.every(n => names.includes(n)))
    const call = async (name, args = {}) => {
      stage = name
      const r = await client.callTool({ name, arguments: args }, undefined, { timeout })
      requireMatch(!r.isError && r.structuredContent && r.content?.[0]?.type === 'text' &&
        same(JSON.parse(r.content[0].text), r.structuredContent))
      return r.structuredContent
    }
    const status = await call('fx_status')
    requireMatch(status.version === info.version && same(status.tools, names))
    const order = await call('fx_analyze_order', {
      currency: 'USD', receivable: 1_000_000, payable: 200_000, costCny: 5_200_000,
      targetProfitCny: 100_000, forwardRate: 6.7, stressRate: 6.4, scenarios: [6.4, 6.7, 7]
    })
    requireMatch(order.netExposure === 800_000 && order.requiredHedge === 600_000 &&
      order.requiredHedgeRatio === 0.75 && order.stress?.plannedProfitCny === 100_000)
    const roll = await call('fx_plan_roll', {
      currency: 'USD', contractAmount: 600_000, contractRate: 6.7, received: 600_000,
      payable: 200_000, delayedAmount: 400_000, delayDays: 30, nearRate: 6.6, farRate: 6.58
    })
    requireMatch(roll.shortfall === 200_000 && roll.rollAmount === 200_000 && roll.adjustmentCny === -4_000)
    const rates = await call('fx_rates', { currencies: ['USD', 'EUR', 'JPY'], days: 1, offline: true })
    requireMatch(['cache', 'bundled'].includes(rates.origin) && rates.stale === true &&
      /^\d{4}-\d{2}-\d{2}$/.test(rates.asOf) && rates.alerts?.length === 0 &&
      ['USD', 'EUR', 'JPY'].every(c => rates.rates?.some(r => r.currency === c && Number.isFinite(r.rate) && r.rate > 0)))
    return { client: clientName, ok: true, version: info.version, tools: names.length, calls: 4,
      netUsd: order.netExposure, hedgeUsd: order.requiredHedge, shortfallUsd: roll.shortfall,
      adjustmentCny: roll.adjustmentCny, offlineDate: rates.asOf }
  } catch {
    return { client: clientName, ok: false, stage }
  } finally {
    await client.close().catch(() => {})
  }
}

const results = []
for (const target of requested.length ? requested : clients) results.push(await verify(target))
const ok = results.every(r => r.ok)
const method = requested[0] === 'self' ? 'local-command + MCP SDK stdio' : 'registered-command + MCP SDK stdio'
console.log(JSON.stringify({ ok, method, results }, null, 2))
if (!ok) process.exitCode = 1
