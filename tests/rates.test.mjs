import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getRates, rateSchema } from '../src/rates.mjs';

const feed = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml';
const file = 'ecb-reference.json';
const defaults = {currencies:['USD','EUR','JPY'], days:7};
const sample = [
  ['2027-01-06', 8.4, 1.2, 168],
  ['2027-01-05', 8.1, 1.2, 162],
  ['2027-01-04', 8.4, 1.2, 168]
];

// Fictional rates. No unit test contacts ECB or writes to the bundled data directory.
function xml(rows = sample) {
  return '<gesmes:Envelope xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">' +
    '<gesmes:Sender><gesmes:name>European Central Bank</gesmes:name></gesmes:Sender><Cube>' +
    rows.map(([date, cny, usd, jpy]) =>
      '<Cube time="' + date + '"><Cube currency="USD" rate="' + usd + '"/>' +
      '<Cube currency="CNY" rate="' + cny + '"/><Cube currency="JPY" rate="' + jpy + '"/></Cube>'
    ).join('') + '</Cube></gesmes:Envelope>';
}
async function setup(t, now='2027-01-06T16:30:00Z') {
  t.mock.timers.enable({apis:['Date'], now:Date.parse(now)});
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(xml()));
  const dir = await mkdtemp(join(tmpdir(),'fxguard-rates-test-'));
  t.after(async () => {
    await unlink(join(dir,file)).catch(err => { if (err.code !== 'ENOENT') throw err; });
    await rmdir(dir);
  });
  return {dir, fetch};
}

test('同日交叉汇率方向、历史顺序、点位及幅度告警，缓存不含用户阈值', async t => {
  const {dir,fetch} = await setup(t);
  const result = await getRates({...defaults, refresh:true, thresholds:[
    {currency:'USD', below:7, movePct:3.5}, {currency:'EUR', above:8.25}
  ]},dir);
  assert.equal(fetch.mock.calls[0].arguments[0],feed);
  assert.equal(result.origin,'ecb');
  assert.equal(result.asOf,'2027-01-06');
  assert.equal(result.stale,false);
  assert.deepEqual(result.rates.map(r => r.rate),[7,8.4,0.05]);
  const usd = result.rates[0];
  assert.equal(usd.changePct,3.703704);
  assert.deepEqual(usd.history.map(d => d.rate), [7,6.75,7]);
  assert.equal(usd.low,6.75);
  assert.equal(usd.high,7);
  assert.ok(Math.abs(usd.annualizedVolatilityPct - 100*Math.log(7/6.75)*Math.sqrt(504)) < 0.0001);
  assert.deepEqual(result.alerts.map(a => a.type), ['below','movePct','above']);
  assert.deepEqual(await readdir(dir),[file]);
  const cached = JSON.parse(await readFile(join(dir,file),'utf8'));
  assert.equal(cached.observations[2].perEUR.USD,1.2);
  assert.ok(!Object.hasOwn(cached,'thresholds'));
  const reread = await getRates({...defaults,days:1},dir);
  assert.equal(reread.origin,'cache');
  assert.equal(reread.rates[0].history.length,1);
  assert.equal(reread.rates[0].changePct,3.703704);
  assert.equal(reread.rates[0].annualizedVolatilityPct,null);
  assert.equal(fetch.mock.callCount(),1);
});

test('离线、联网异常、报价回退及数值异常都不产生价格预警', async t => {
  const {dir,fetch} = await setup(t);
  const args = {...defaults,thresholds:[{currency:'USD',below:8}]};
  await getRates(args,dir);
  const off = await getRates({...args,offline:true},dir);
  assert.equal(fetch.mock.callCount(),1);
  assert.equal(off.stale,true);
  assert.deepEqual(off.alerts,[]);
  for (const bad of [null, xml(sample.slice(1)), xml().replace('rate="1.2"','rate="0"'), xml().slice(0,-6), '<html>blocked</html>']) {
    fetch.mock.mockImplementation(async () => { if (bad===null) throw new Error('offline'); return new Response(bad); });
    const r = await getRates({...args,refresh:true},dir);
    assert.equal(r.origin,'cache');
    assert.equal(r.asOf,'2027-01-06');
    assert.equal(r.stale,true);
    assert.ok(r.warnings.length);
    assert.deepEqual(r.alerts,[]);
  }
});

test('TARGET 复活节休市和周末不补值，下一公布时点后过期', async t => {
  const {dir,fetch} = await setup(t,'2027-03-29T18:00:00Z');
  fetch.mock.mockImplementation(async () => new Response(xml([['2027-03-25',8.4,1.2,168],['2027-03-24',8.1,1.2,162]])));
  const a = await getRates(defaults,dir);
  assert.equal(a.stale,false);
  t.mock.timers.setTime(Date.parse('2027-03-30T13:50:00Z'));
  assert.equal((await getRates(defaults,dir)).origin,'cache');
  t.mock.timers.setTime(Date.parse('2027-03-30T14:10:00Z'));
  const b = await getRates({...defaults,thresholds:[{currency:'USD',above:5}]},dir);
  assert.equal(b.stale,true);
  assert.deepEqual(b.alerts,[]);
  assert.equal(fetch.mock.callCount(),2);
});

test('修复损坏缓存，缺失币种不沿用旧报价，拒绝不可用币种', async t => {
  const {dir,fetch} = await setup(t);
  await writeFile(join(dir,file),'{');
  const r = await getRates({currencies:['USD','RUB']},dir);
  assert.deepEqual(r.unavailable,['RUB']);
  assert.equal(r.rates.length,1);
  assert.equal(fetch.mock.callCount(),1);
  await assert.rejects(getRates({currencies:['RUB']},dir), /未公布/);
});

test('输入无效时不访问网络', async t => {
  const {dir,fetch} = await setup(t);
  assert.equal(rateSchema.additionalProperties,false);
  for (const arg of [
    {days:91},{days:1.9},{days:0},{currencies:['USD','USD']},{currencies:['CNH']},
    {refresh:true,offline:true},{thresholds:[{currency:'USD',movePct:-1}]},
    {thresholds:[{currency:'EUR',below:10,above:9}]},{thresholds:[{currency:'JPY'}]}
  ]) await assert.rejects(getRates(arg,dir));
  assert.equal(fetch.mock.callCount(),0);
});

test('无联网时优先显示有日期、署名和换算提示的随包快照', async t => {
  const {dir,fetch} = await setup(t,'2090-01-03T15:00:00Z');
  const r = await getRates({offline:true,days:90},dir);
  assert.equal(r.origin,'bundled');
  assert.equal(r.stale,true);
  assert.equal(fetch.mock.callCount(),0);
  assert.match(r.asOf,/^\d{4}-\d{2}-\d{2}$/);
  assert.match(r.notice,/免费/);
  assert.equal(r.sourceUrl,feed);
  assert.ok(r.rates[0].history.length>30);
  assert.deepEqual(r.rates.map(x => x.currency), ['USD','EUR','JPY','GBP','HKD']);
});
