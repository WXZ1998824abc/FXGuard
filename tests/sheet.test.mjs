import test from 'node:test';
import assert from 'node:assert/strict';
import {importOrders,workbook,report} from '../web/sheet.mjs';
import {zipSync,unzipSync,strToU8,strFromU8} from '../web/zip.mjs';

const header = '订单号,主体,币种,交割日,应收外币,人民币成本,已锁外币,已锁汇率';
const sample = '0001,"出口一部",usd,2028-02-29,300.01,240.23,100,6.6';
const csv = (rows,head = header) => new File(['\uFEFF' + head+'\r\n'+rows], 'orders.csv');
const path = 'xl/worksheets/sheet1.xml';
const unzip = async blob => unzipSync(new Uint8Array(await blob.arrayBuffer()));

test('中文与英文表头、Excel 序列号和含前导零的订单号', async () => {
  const [one,two] = await importOrders(csv(sample+'\r\n'+sample.replace('出口一部','出口二部').replace('2028-02-29','46812')));
  assert.deepEqual(one,{id:'0001',entity:'出口一部',currency:'USD',dueDate:'2028-02-29',receivable:300.01,costCny:240.23,lockedAmount:100,lockedRate:6.6});
  assert.deepEqual(two,{...one,entity:'出口二部'});
  const [three] = await importOrders(csv('B_1,运营（上海）,JPY,2027-11-18,80000,0,1e-8','id,entity,currency,dueDate,receivable,costCny,budgetRate'));
  assert.equal(three.budgetRate,1e-8);
  assert.equal(three.costCny,0);
});

test('整批拒绝重复编号、过高精度、公式、错误日期和不明列',async () => {
  await assert.rejects(importOrders(csv(sample+'\n'+sample)),/第 3 行.*重复/);
  await assert.rejects(importOrders(csv(sample,header+',未知')), /无法识别/);
  await assert.rejects(importOrders(csv(sample,header+',订单编号')), /重复/);
  await assert.rejects(importOrders(csv(sample.replace('2028','2027'))),/交割日/);
  await assert.rejects(importOrders(csv(sample.replace('300.01','300.011'))),/最多允许 2/);
  await assert.rejects(importOrders(csv(sample.replace('usd','JPY'))),/最多允许 0/);
  await assert.rejects(importOrders(csv(sample.replace('6.6','6.000000001'))),/最多允许 8/);
  await assert.rejects(importOrders(csv(sample.replace('6.6',''))),/已锁汇率/);
  for (const value of ['=5*2',' @COMMAND','＋11','-5']) {
    await assert.rejects(importOrders(csv(sample.replace('0001',value))),/公式/);
  }
  await assert.rejects(importOrders(csv(Array(501).fill(sample).join('\n'))),/500/);
  await assert.rejects(importOrders(new File([new Uint8Array(5*1024*1024+1)],'x.csv')),/5 MB/);
});

test('导出订单模板、报告及文本内容不运行公式',async () => {
  const parts = await unzip(workbook([]));
  const xml = strFromU8(parts[path]);
  assert.match(xml,/A1:N1/);
  assert.match(xml,/订单号/);
  assert.match(xml,/预算汇率/);
  assert.match(xml,/state="frozen"/);
  const data = await unzip(report([{id:'0001',message:'=SUM(3,5) & <x>',targetProfitCny:800}]));
  const rpt = strFromU8(data[path]);
  assert.doesNotMatch(rpt,/<f>/);
  assert.match(rpt,/t="inlineStr"><is><t xml:space="preserve">=SUM\(3,5\) &amp; &lt;x&gt;/);
  assert.match(rpt,/<v>800<\/v>/);
});

test('XLSX 解压时拒绝宏、伪装路径、实体声明、公式和外部关系',async () => {
  const parts = await unzip(workbook());
  const bad = (name,value) => importOrders(new File([zipSync({...parts,[name]: strToU8(value)})],'orders.xlsx'));
  await assert.rejects(bad('xl/vbaProject.bin','abc'),/宏/);
  await assert.rejects(bad('../sheet.xml','abc'),/结构/);
  await assert.rejects(bad(path,'<!DOCTYPE sheet>'),/外部实体/);
  await assert.rejects(bad(path,'<x:f t="shared"/>'),/公式/);
  await assert.rejects(bad('xl/_rels/workbook.xml.rels','<Relationship TargetMode="External"/>'),/外部引用/);
});
