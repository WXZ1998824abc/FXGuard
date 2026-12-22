import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client, StdioClientTransport} from '../vendor/client.mjs';

const cwd = fileURLToPath(new URL('../',import.meta.url));
const entry = join(cwd,'fxguard.mjs');
// Point both subprocesses at a fresh, non-existent data directory. All rate calls
// explicitly use the bundled offline fixture; no test opts in to the local ledger.
const env = {FXGUARD_HOME:join(tmpdir(),'fxguard-protocol-'+randomUUID()),NODE_DISABLE_COMPILE_CACHE:'1'};
const names = [
  'fx_status','fx_rates','fx_analyze_order','fx_plan_roll','fx_swap','fx_put_option',
  'fx_reconcile','fx_portfolio','fx_monitor'
].sort();
const example = async name => JSON.parse(await readFile(join(cwd,'examples',name+'.json'),'utf8'));
const sample = {id:'华东-01',entity:'甲公司',currency:'USD',dueDate:'2025-01-01',receivable:10,costCny:80};

test('MCP stdio handshake, complete catalog, errors and all tools over one live session', {timeout:30_000}, async t => {
  const transport = new StdioClientTransport({command:process.execPath,args:[entry,'mcp'],cwd,env,stderr:'pipe'});
  const client = new Client({name:'fxguard-offline-test',version:'1.0.0'},{capabilities:{}});
  t.after(() => client.close());
  await client.connect(transport);
  assert.equal(client.getServerVersion().name,'fxguard');
  assert.ok(client.getServerCapabilities().tools);
  const {tools} = await client.listTools();
  assert.deepEqual(tools.map(t => t.name).sort(),names);
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type,'object');
    assert.equal(tool.inputSchema.additionalProperties,false);
    assert.equal(tool.annotations.readOnlyHint,true);
    assert.equal(tool.annotations.destructiveHint,false);
    assert.equal(tool.annotations.openWorldHint,['fx_rates','fx_monitor'].includes(tool.name));
  }
  const invoke = async (name,args={}) => {
    const result = await client.callTool({name,arguments:args});
    assert.ok(!result.isError,JSON.stringify(result.content));
    assert.equal(result.content[0].type,'text');
    // Hosts that consume only the text response see exactly the same figures.
    assert.deepEqual(JSON.parse(result.content[0].text),result.structuredContent);
    return result.structuredContent;
  };
  const status = await invoke('fx_status');
  assert.deepEqual(status.tools.sort(),names);
  const [order,roll] = await Promise.all([
    invoke('fx_analyze_order',await example('order')),
    invoke('fx_plan_roll',await example('roll'))
  ]);
  assert.equal(order.requiredHedge,600_000);
  assert.equal(roll.shortfall,200_000);
  assert.equal(roll.adjustmentCny,-4_000);
  for (const [name,args] of [
    ['fx_status',{unknown:true}],['fx_analyze_order',{currency:'USD'}],
    ['fx_swap',{currency:'USD',direction:'buy_sell',nearRate:6.6,farRate:6.58,amount:0}],
    ['fx_analyze_order',{currency:'JPY',receivable:0.1,costCny:0}],
    ['fx_portfolio',{orders:[sample,sample]}],['fx_unknown',{}]
  ]) {
    const fail = await client.callTool({name,arguments:args});
    assert.equal(fail.isError,true,name);
    assert.equal(fail.content[0].type,'text');
    assert.ok(fail.content[0].text.length > 0);
    assert.equal(fail.structuredContent,undefined);
  }
  // The server must remain usable after validation errors.
  const swap = await invoke('fx_swap',{currency:'USD',direction:'buy_sell',amount:1,nearRate:1.005,farRate:1.015});
  assert.deepEqual([swap.nearCashCny,swap.farCashCny,swap.netCashCny],[-1.01,1.02,0.01]);
  const put = await invoke('fx_put_option',{currency:'USD',amount:10,strikeRate:6.6,premiumCny:1,scenarios:[6.5,6.7]});
  assert.deepEqual(put.scenarios.map(r=>r.putCny),[65,66]);
  const closed = await invoke('fx_reconcile',{currency:'USD',amount:10,grossCny:67,derivativeCny:-1,feesCny:0.01,costCny:65,budgetRate:6.6});
  assert.deepEqual([closed.actualProfitCny,closed.budgetVarianceCny],[0.99,-0.01]);
  const book = await invoke('fx_portfolio',{orders:[sample],asOf:'2025-01-01'});
  assert.equal(book.alerts[0].kind,'due');
  assert.equal(book.rows[0].id,sample.id);
  const offline = await invoke('fx_rates',{currencies:['USD'],offline:true,days:7,thresholds:[{currency:'USD',below:100}]});
  assert.equal(offline.stale,true);
  assert.equal(offline.origin,'bundled');
  assert.deepEqual(offline.alerts,[]);
  const monitor = await invoke('fx_monitor',{orders:[sample],offline:true});
  assert.equal(monitor.pricing.asOf,offline.asOf);
  assert.equal(monitor.pricing.stale,true);
  assert.ok(!monitor.alerts.some(a=>a.kind==='profit'));
});

function cli(args,input='') {
  const result=spawnSync(process.execPath,[entry,...args],{
    env:{...process.env,...env,NODE_OPTIONS:''},cwd,input,encoding:'utf8',timeout:10_000,windowsHide:true
  });
  if(result.error) throw result.error;
  return result;
}

test('CLI catalog and both @file examples run with no shell quoting requirement', () => {
  const list=cli(['list']);
  assert.equal(list.status,0,list.stderr);
  assert.deepEqual(JSON.parse(list.stdout).map(t=>t.name).sort(),names);
  for (const [tool,filename,key,expected] of [
    ['fx_analyze_order','order','requiredHedge',600_000],
    ['fx_plan_roll','roll','adjustmentCny',-4_000]
  ]) {
    const check=cli(['call',tool,'@examples/'+filename+'.json']);
    assert.equal(check.status,0,check.stderr);
    assert.equal(JSON.parse(check.stdout)[key],expected);
  }
});

test('CLI accepts UTF-8 with BOM over stdin and rejects malformed or unsupported input', () => {
  const payload=JSON.stringify({orders:[sample],asOf:'2025-01-01'});
  const result=cli(['call','fx_portfolio','-'],'\uFEFF'+payload);
  assert.equal(result.status,0,result.stderr);
  assert.equal(JSON.parse(result.stdout).rows[0].entity,sample.entity);
  for(const args of [['call','fx_status','{'],['call','fx_unknown','{}'],['call','fx_status','{"extra":true}']]){
    const bad=cli(args);
    assert.equal(bad.status,1);
    assert.equal(bad.stdout,'');
    assert.ok(JSON.parse(bad.stderr).error);
  }
});
