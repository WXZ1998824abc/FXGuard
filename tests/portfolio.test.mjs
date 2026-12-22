import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

// Resolve tools once against a deliberately empty home, never the user's ledger.
const previous = process.env.FXGUARD_HOME;
process.env.FXGUARD_HOME = join(tmpdir(),'fxguard-portfolio-'+randomUUID());
const {call} = await import('../src/tools.mjs');
if (previous === undefined) delete process.env.FXGUARD_HOME;
else process.env.FXGUARD_HOME = previous;

const asOf = '2028-02-28';
const base = {entity:'甲公司',id:'订单-1',currency:'USD',dueDate:asOf,receivable:100,costCny:600};
const row = (id,fields={}) => ({...base,id,...fields});
const book = (orders,options={}) => call('fx_portfolio',{orders,asOf,...options});

test('group by owner, currency and month; different dates must not conceal shortfalls', async () => {
  const report = await book([
    row('a',{dueDate:'2028-02-29',receivable:200,payable:50,lockedAmount:30,lockedRate:6.7}),
    row('b',{dueDate:'2028-02-27',lockedAmount:125,lockedRate:6.8}),
    row('c',{payable:115}),
    row('a',{entity:'乙公司'}),
    row('d',{currency:'EUR'}),
    row('e',{dueDate:'2028-03-31'})
  ]);
  assert.equal(report.orderCount,6);
  assert.equal(report.groups.length,4);
  assert.deepEqual(report.groups.find(g => g.entity==='甲公司' && g.currency==='USD' && g.month==='2028-02'),{
    entity:'甲公司',currency:'USD',month:'2028-02',openReceipts:120,netPayments:15,locked:155,excess:25
  });
  assert.ok(report.groups.filter(g => g.entity==='乙公司'||g.month==='2028-03'||g.currency==='EUR')
    .every(g=>g.openReceipts===100 && g.excess===0 && g.locked===0 && g.netPayments===0));
  assert.deepEqual(report.rows.map(r => r.days),[-1,0,0,0,1,32]);
  assert.equal(report.rows[0].additionalHedge,null);
  assert.deepEqual(report.alerts.filter(a=>a.kind==='excess').map(a=>a.id),['b']);
  assert.deepEqual(report.alerts.filter(a=>a.kind==='payable').map(a=>a.id),['c']);
  assert.deepEqual(report.alerts.map(a=>a.dueDate),report.alerts.map(a=>a.dueDate).sort());
});

test('due windows include boundary date and overdue, support leap day and zero-day notice', async () => {
  const orders = ['2028-02-27',asOf,'2028-02-29','2028-03-01'].map((dueDate,i)=>row('p'+i,{dueDate}));
  const due = async warnDays => (await book(orders,{warnDays})).alerts.filter(a=>a.kind==='due').map(a=>a.id);
  assert.deepEqual(await due(0),['p0','p1']);
  assert.deepEqual(await due(1),['p0','p1','p2']);
  assert.deepEqual(await due(2),['p0','p1','p2','p3']);
});

test('portfolio exposes minimum top-up after existing cover, with stress warnings at the right level', async () => {
  const scenario = {receivable:1_000_000,payable:200_000,costCny:5_200_000,targetProfitCny:100_000,
    forwardRate:6.7,lockedRate:6.7,stressRate:6.4};
  const {rows,alerts} = await book([row('one',{...scenario,lockedAmount:200_000}),row('two',{...scenario,lockedAmount:600_000})]);
  assert.deepEqual(rows.map(r=>r.unhedged),[600_000,200_000]);
  assert.deepEqual(rows.map(r=>r.additionalHedge),[400_000,0]);
  assert.deepEqual(rows.map(r=>r.sensitivityPerCentCny),[6_000,2_000]);
  assert.deepEqual(alerts.filter(a=>a.kind==='stress').map(a=>a.id),['one']);
  assert.equal(rows[0].referenceRate,null);
  assert.equal(rows[0].referenceProfitCny,null);
});

test('sub-cent contract rates round half up and cent / thousandth totals are stable', async () => {
  const r = await call('fx_analyze_order',{currency:'USD',receivable:1,costCny:1,scenarios:[1.00499999,1.005,1.015]});
  assert.deepEqual(r.scenarios.map(v=>v.unhedgedProfitCny),[0,0.01,0.02]);
  const {groups} = await book([
    row('d1',{receivable:0.1}),row('d2',{receivable:0.2}),
    row('k1',{receivable:0.101,currency:'KWD'}),row('k2',{receivable:0.202,currency:'KWD'})
  ]);
  assert.equal(groups.find(g=>g.currency==='USD').openReceipts,0.3);
  assert.equal(groups.find(g=>g.currency==='KWD').openReceipts,0.303);
});

test('reject malformed orders and conflicting requests before reading a ledger or network', async t => {
  const network=t.mock.method(globalThis,'fetch',async()=>{throw Error('network not allowed');});
  await assert.rejects(book([base,{...base,dueDate:'2028-03-15'}]),/重复/);
  for(const changes of [
    {id:''},{entity:'空格 '},{id:'=1+1'},{dueDate:'2027-02-29'},{dueDate:'2028-02-30'},
    {dueDate:'2028-13-01'},{receivable:'100'},{currency:'CNY'},{currency:'JPY',receivable:0.01},
    {lockedAmount:10},{extra:true},{scenarios:[6.6]}
  ]) await assert.rejects(book([{...base,...changes}]));
  await assert.rejects(book([]));
  await assert.rejects(book(Array.from({length:501},(_,i)=>row('row-'+i))));
  await assert.rejects(book([base],{asOf:'2029-02-29'}),/日期/);
  for(const warnDays of [-1,1.5,366]) await assert.rejects(book([base],{warnDays}));
  await assert.rejects(call('fx_monitor',{offline:true}),/orders/);
  await assert.rejects(call('fx_monitor',{orders:[base],useSaved:true,offline:true}),/只能选一个/);
  await assert.rejects(call('fx_monitor',{orders:[base],refresh:true,offline:true}),/同时/);
  assert.equal(network.mock.callCount(),0);
});

test('offline snapshot permits dated mark-to-reference, keeps delivery and stress alerts, suppresses price alerts', async t => {
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2090-01-02T16:01:00Z')});
  const network=t.mock.method(globalThis,'fetch',async()=>{throw Error('network not allowed');});
  const history=await call('fx_rates',{currencies:['USD'],days:2,offline:true,thresholds:[{currency:'USD',above:0.001}]});
  assert.equal(history.origin,'bundled');
  assert.equal(history.stale,true);
  assert.deepEqual(history.alerts,[]);
  const report=await call('fx_monitor',{orders:[
    row('under',{dueDate:'2090-01-03',costCny:999_999,stressRate:6.4}),
    row('excess',{dueDate:'2090-01-04',lockedAmount:120,lockedRate:6.75}),
    row('noquote',{currency:'KWD',dueDate:'2090-01-05'})
  ],warnDays:0,offline:true});
  assert.equal(report.asOf,'2090-01-03');
  assert.equal(report.pricing.asOf,history.asOf);
  assert.equal(report.pricing.stale,true);
  assert.equal(report.rows[0].referenceRate,Math.round(history.rates[0].rate*1e8)/1e8);
  assert.ok(report.rows[0].referenceProfitCny < 0);
  assert.equal(report.rows[2].referenceRate,null);
  assert.deepEqual(report.alerts.map(a=>a.kind).sort(),['due','excess','missing','stress']);
  assert.deepEqual(report.pricing.alerts,[]);
  assert.equal(network.mock.callCount(),0);
});
