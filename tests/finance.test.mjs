import test from 'node:test';
import assert from 'node:assert/strict';
import {financeTools} from '../src/finance.mjs';

const {fx_analyze_order:analyze, fx_plan_roll:roll, fx_swap:swap, fx_put_option:put, fx_reconcile:reconcile} =
  Object.fromEntries(financeTools.map(tool => [tool.name, tool.run]));
const order = {
  currency:'USD', receivable:1_000_000, payable:200_000, costCny:5_200_000,
  targetProfitCny:100_000, forwardRate:6.70, stressRate:6.40, scenarios:[6.4,6.7,7]
};
const delayed = {
  currency:'USD', contractAmount:600_000, contractRate:6.70, received:600_000,
  payable:200_000, delayedAmount:400_000, delayDays:30
};
const quote = {nearRate:6.60,farRate:6.58};

test('five closed MCP schemas document every input and results round-trip through JSON', () => {
  assert.equal(financeTools.length,5);
  for (const {inputSchema:s,description,run} of financeTools) {
    assert.equal(s.type,'object');
    assert.equal(s.additionalProperties,false);
    assert.ok(description);
    assert.ok(s.required.every(k => k in s.properties));
    for (const field of Object.values(s.properties)) assert.ok(field.description);
    assert.throws(() => run({}),/currency/);
  }
  for (const result of [analyze(order),roll(delayed),roll({...delayed,...quote})]) {
    assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
  }
});

test('illustrative exporter, stress target and favorable-rate opportunity cost', () => {
  const r = analyze(order);
  assert.equal(r.netExposure,800_000);
  assert.equal(r.breakEvenRate,6.5);
  assert.equal(r.targetRate,6.625);
  assert.equal(r.requiredHedge,600_000);
  assert.equal(r.requiredHedgeRatio,0.75);
  assert.equal(r.sensitivityPerCentCny,8_000);
  assert.deepEqual(r.scenarios.map(s => [s.unhedgedProfitCny,s.plannedProfitCny,s.fullHedgeProfitCny]),[
    [-80_000,100_000,160_000],[160_000,160_000,160_000],[400_000,220_000,160_000]
  ]);
  assert.deepEqual(r.stress,r.scenarios[0]);
});

test('existing forward and common fees enter exactly once, budget is before hedging', () => {
  const r = analyze({...order,lockedAmount:200_000,lockedRate:6.8,feesCny:20_000,budgetRate:6.75});
  assert.equal(r.unhedged,600_000);
  assert.equal(r.requiredHedge,600_000);
  assert.equal(r.additionalHedge,400_000);
  assert.equal(r.lockedRatio,0.25);
  assert.equal(r.budgetProfitCny,180_000);
  assert.equal(r.stress.existingProfitCny,-20_000);
  assert.equal(r.stress.plannedProfitCny,100_000);
  assert.equal(r.stress.fullHedgeProfitCny,160_000);
  assert.equal(r.openTargetRate,6.6);
});

test('missing quotes do not generate prices or unnecessary hedges', () => {
  const missing = {...order};
  delete missing.forwardRate;
  const r = analyze(missing);
  assert.equal(r.requiredHedge,null);
  assert.equal(r.stress.plannedProfitCny,null);
  assert.equal(r.stress.fullHedgeProfitCny,null);
  assert.match(r.alerts[0],/询问/);
  const adequate = analyze({...missing,lockedAmount:600_000,lockedRate:6.7});
  assert.equal(adequate.additionalHedge,0);
  assert.equal(adequate.requiredHedge,600_000);
  assert.equal(adequate.sensitivityPerCentCny,2000);
  assert.equal(adequate.stress.plannedProfitCny,100_000);
  const full = analyze({...missing,lockedAmount:800_000,lockedRate:6.7});
  assert.equal(full.stress.fullHedgeProfitCny,160_000);
  assert.equal(full.openTargetRate,null);
});

test('unreachable target or non-favorable forward never causes excessive notional', () => {
  for (const forwardRate of [6.3,6.4,6.5]) {
    const r = analyze({...order,forwardRate});
    assert.equal(r.requiredHedge,null);
    assert.equal(r.stress.plannedProfitCny,null);
    assert.match(r.alerts[0],/未达到/);
  }
  assert.equal(analyze({...order,forwardRate:6.625}).requiredHedge,800_000);
  assert.equal(analyze({...order,forwardRate:6.3,stressRate:6.8}).requiredHedge,0);
});

test('zero exposure, net payable and over-hedge freeze additional decisions', () => {
  const zero = analyze({...order,payable:1_000_000});
  assert.equal(zero.breakEvenRate,null);
  assert.equal(zero.requiredHedge,null);
  const negative = analyze({...order,payable:1_100_000});
  assert.equal(negative.unhedged,-100_000);
  assert.equal(negative.overHedge,0);
  assert.equal(negative.stress.unhedgedProfitCny,null);
  const excessive = analyze({...order,lockedAmount:950_000});
  assert.equal(excessive.unhedged,-150_000);
  assert.equal(excessive.overHedge,150_000);
  assert.equal(excessive.additionalHedge,null);
  assert.equal(excessive.stress.fullHedgeProfitCny,null);
});

test('exact decimal units, thresholds and ceiling to each currency minor unit', () => {
  const fractional = {currency:'usd',receivable:0.3,payable:0.1,costCny:0.23,stressRate:1,forwardRate:1.2};
  assert.equal(analyze(fractional).netExposure,0.2);
  assert.equal(analyze(fractional).requiredHedge,0.15);
  assert.equal(analyze({...fractional,forwardRate:1.19}).requiredHedge,0.16);
  const jpy = analyze({currency:'JPY',receivable:100,costCny:4.01,stressRate:0.04,forwardRate:0.043});
  assert.equal(jpy.requiredHedge,4);
  assert.equal(jpy.breakEvenRate,0.0401);
  assert.equal(analyze({currency:'KWD',receivable:0.123,costCny:1}).netExposure,0.123);
  assert.equal(analyze({currency:'USD',receivable:3,costCny:1}).breakEvenRate,0.33333334);
  assert.equal(analyze({...order,scenarios:[1e-8]}).scenarios[0].rate,1e-8);
});

test('minimum hedge is feasible and one cent less is insufficient across sizes and rates', () => {
  for (let i = 1; i <= 100; i++) {
    const principal = 100 + i;
    const spread = i % 27 + 1;
    const targetCents = 1 + i * 11 % (principal * spread);
    const r = analyze({currency:'USD',receivable:principal,costCny:principal,
      stressRate:1,forwardRate:(100+spread)/100,targetProfitCny:targetCents/100});
    const lockedCents = Math.round(100*r.requiredHedge);
    assert.ok(lockedCents <= principal*100 && lockedCents*spread >= targetCents*100);
    assert.ok((lockedCents-1)*spread < targetCents*100);
  }
});

test('a 400k delay creates only a 200k delivery deficit and a CNY 4k adjustment', () => {
  const r = roll({...delayed,...quote});
  assert.equal(r.deliverable,400_000);
  assert.equal(r.shortfall,200_000);
  assert.equal(r.rollAmount,200_000);
  assert.equal(r.remainingDelayed,200_000);
  assert.equal(r.nearCashCny,-1_320_000);
  assert.equal(r.nearNetCny,20_000);
  assert.equal(r.farCashCny,1_316_000);
  assert.equal(r.rolledCny,1_336_000);
  assert.equal(r.adjustmentCny,-4_000);
  assert.equal(r.adjustedRate,6.68);
  assert.equal(analyze(order).stress.plannedProfitCny+r.adjustmentCny,96_000);
  assert.equal(roll({...delayed,...quote,feesCny:120}).adjustmentCny,-4_120);
});

test('partial or unconfirmed delay, missing quotes, other FX and separate payment gaps', () => {
  const pending = roll({...delayed,nearRate:6.6});
  assert.equal(pending.quotePending,true);
  assert.equal(pending.adjustmentCny,null);
  assert.equal(pending.rollAmount,200_000);
  const unknown = {...delayed};
  delete unknown.delayedAmount;
  assert.equal(roll(unknown).rollAmount,null);
  assert.equal(roll(unknown).quotePending,true);
  assert.equal(roll({...delayed,availableFx:220_000}).shortfall,0);
  const partial = roll({...delayed,...quote,delayedAmount:50_000});
  assert.equal(partial.uncoveredShortfall,150_000);
  assert.equal(partial.adjustmentCny,-1_000);
  const illiquid = roll({...delayed,received:100_000});
  assert.equal(illiquid.paymentGap,100_000);
  assert.equal(illiquid.shortfall,600_000);
  assert.equal(illiquid.rollAmount,400_000);
});

test('swap signs, nominal fees and symmetric half-cent cash rounding', () => {
  const input = {currency:'USD',amount:200_000,...quote,feesCny:10};
  const sell = swap({...input,direction:'sell_buy'});
  const buy = swap({...input,direction:'buy_sell'});
  assert.deepEqual([sell.nearFx,sell.farFx,sell.nearCashCny,sell.farCashCny,sell.netCashCny],
    [-200_000,200_000,1_320_000,-1_316_000,3_990]);
  assert.equal(buy.netCashCny,-4_010);
  const half = swap({currency:'USD',direction:'buy_sell',amount:1,nearRate:1.005,farRate:1.005});
  assert.equal(half.nearCashCny,-1.01);
  assert.equal(half.farCashCny,1.01);
});

test('put premium is paid whether exercised or not; equal strike uses spot', () => {
  const r = put({currency:'USD',amount:800_000,strikeRate:6.6,premiumCny:40_000,forwardRate:6.7,scenarios:[6.4,6.6,7]});
  assert.equal(r.floorRate,6.55);
  assert.equal(r.floorCashCny,5_240_000);
  assert.deepEqual(r.scenarios.map(s => s.exercise),[true,false,false]);
  assert.deepEqual(r.scenarios.map(s => s.putCny),[5_240_000,5_240_000,5_560_000]);
  assert.equal(r.scenarios[2].forwardCny,5_360_000);
});

const statement = {currency:'USD',amount:800_000,grossCny:5_300_000,costCny:5_200_000,budgetRate:6.625,targetProfitCny:100_000};

test('physical receipts and separate settlements reconcile to the same cash once', () => {
  const physical = reconcile(statement);
  const separate = reconcile({...statement,grossCny:5_120_000,derivativeCny:180_000});
  for (const r of [physical,separate]) {
    assert.equal(r.netCny,5_300_000);
    assert.equal(r.effectiveRate,6.625);
    assert.equal(r.budgetCny,5_300_000);
    assert.equal(r.budgetVarianceCny,0);
    assert.equal(r.actualProfitCny,100_000);
    assert.equal(r.targetGapCny,0);
    assert.equal(r.targetMet,true);
  }
  assert.equal(physical.derivativeCny,0);
  assert.match(separate.alerts[0],/独立结算/);
});

test('independent derivative losses and separate fees are signed, cent-exact and never doubled', () => {
  const r = reconcile({...statement,derivativeCny:-3_999.99,feesCny:0.01});
  assert.equal(r.netCny,5_296_000);
  assert.equal(r.effectiveRate,6.62);
  assert.equal(r.budgetVarianceCny,-4_000);
  assert.equal(r.actualProfitCny,96_000);
  assert.equal(r.targetGapCny,4_000);
  assert.equal(r.targetMet,false);
  assert.deepEqual(JSON.parse(JSON.stringify(r)),r);
  assert.equal(reconcile({...statement,derivativeCny:-0.01}).targetGapCny,0.01);
  assert.throws(() => reconcile({...statement,amount:0}),/amount/);
  assert.throws(() => reconcile({...statement,derivativeCny:-0.001}),/derivativeCny/);
});

test('bad inputs fail before calculation and invalid amounts never round silently', () => {
  for (const bad of [
    {currency:'ZZZ'},{currency:'CNY'},{currency:'CNH'},{currency:'JPY',receivable:1.1},
    {receivable:1.333},{feesCny:0.001},{receivable:Infinity},{costCny:NaN},{payable:-1},
    {forwardRate:0},{stressRate:6.123456789},{lockedAmount:1},{scenarios:[]},
    {scenarios:[null]},{scenarios:[6,-1]},{scenarios:['6.4']},{scenarios:Array(51).fill(1)},
    {receivable:'1000'},{fakeField:true}
  ]) assert.throws(() => analyze({...order,...bad}));
  assert.throws(() => roll({...delayed,delayDays:1.2}),/delayDays/);
  assert.throws(() => swap({...quote,amount:1,currency:'USD',direction:'other'}),/direction/);
  assert.throws(() => analyze({currency:'GBP',receivable:1e12,costCny:0,scenarios:[1e4]}),/精确输出范围/);
});
