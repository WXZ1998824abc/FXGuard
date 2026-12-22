import { zipSync, unzipSync, strToU8 } from './zip.mjs';

// All parsing happens in the browser. Only allowed data fields are returned.
const columns = [
  ['id','订单号',22,'订单编号','合同号'],
  ['entity','主体',28,'法人主体','公司','公司名称','企业名称','结算主体'],
  ['currency','币种',10,'外币','币种代码'],
  ['dueDate','交割日',17,'到期日','收款日','预计收款日','预计回款日','收汇日期','交割日期'],
  ['receivable','应收外币',19,'应收金额','应收外币金额','应收款'],
  ['payable','应付外币',19,'应付金额','应付外币金额','同期应付外币'],
  ['costCny','人民币成本',19,'成本人民币','人民币成本（元）','成本（元）'],
  ['targetProfitCny','目标利润',19,'目标利润（元）','目标利润人民币'],
  ['lockedAmount','已锁外币',18,'已锁金额','已锁汇金额','已锁定外币'],
  ['lockedRate','已锁汇率',16,'锁汇价','已锁汇价','原锁汇价'],
  ['forwardRate','远期汇率',16,'远期价','远期报价','远期结汇价'],
  ['stressRate','压力汇率',16,'压力价','压力情景汇率'],
  ['budgetRate','预算汇率',16,'预算价'],
  ['feesCny','费用',17,'费用（元）','人民币费用','费用人民币']
];
const required = new Set(['id','entity','currency','dueDate','receivable','costCny']);
const aliases = new Map();
for (const [key, label, , ...extra] of columns) {
  for (const name of [key, label, ...extra]) aliases.set(name.toLowerCase(), key);
}
const labelFor = Object.fromEntries(columns.map(([key,label]) => [key,label]));
const supported = new Set(Intl.supportedValuesOf('currency'));
const MAX_ORDERS = 500;
const MB = 1024 * 1024;
const decode = b => new TextDecoder('utf-8',{fatal:true}).decode(b);
const fail = message => { throw new Error(message); };
const nonempty = row => row.some(v => v?.trim());

function csvRows(text) {
  const rows = [];
  let row = [], value = '', quoted = false, endQuote = false;
  function add() {
    if (row.length >= 64) fail('CSV 列数过多，请使用订单模板。');
    row.push(value);
    value = '';
    endQuote = false;
  }
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (value.length > 512) fail('单元格长度超过 512 字符。');
    if (quoted) {
      if (c === undefined) fail('CSV 引号未闭合。');
      if (c !== '"') value += c;
      else if (text[i+1] === '"') { value += '"'; i++; }
      else { quoted = false; endQuote = true; }
    } else if (c === ',') add();
    else if (c === '\n' || c === '\r' || c === undefined) {
      add();
      if (nonempty(row)) rows.push(row);
      if (rows.length > MAX_ORDERS+1) fail('每次最多导入 ' + MAX_ORDERS + ' 笔订单。');
      row = [];
      if (c === '\r' && text[i+1] === '\n') i++;
    } else if (endQuote) fail('CSV 引号后有多余字符。');
    else if (c === '"') {
      if (value.length) fail('CSV 文字中的双引号须成对转义。');
      quoted = true;
    } else value += c;
  }
  return rows;
}

function unpack(bytes) {
  const paths = new Set();
  let expanded = 0;
  const files = unzipSync(bytes, {filter: ({name, originalSize, size}) => {
    const path = name.toLowerCase();
    if (paths.size >= 150 || paths.has(path) || /(?:^\/|\\|:|\0|(?:^|\/)\.\.?(?:\/|$))/.test(path)) fail('工作簿结构异常。');
    paths.add(path);
    expanded += Math.max(originalSize,size);
    if (expanded > 25*MB || originalSize > 5*MB) fail('解压数据过大，请另存为只含订单的表格。');
    if (/(?:externallinks|activex|embeddings|macrosheets|vbaproject|connections\.xml|\.bin$)/.test(path)) {
      fail('不接受带宏、嵌入文件或外部引用的工作簿。');
    }
    return /\.(xml|rels)$/.test(path);
  }});
  const docs = new Map();
  for (const [name, data] of Object.entries(files)) {
    const xml = decode(data);
    if (/<!(?:DOCTYPE|ENTITY)\b|<\?xml-stylesheet|\0/i.test(xml)) fail('拒绝外部实体、文档类型声明和样式指令。');
    if (/<(?:[\w.-]+:)?(?:f|formula|formula1|formula2)(?:\s|\/|>)|macroEnabled/i.test(xml)) {
      fail('不接受含公式或宏的工作簿，请先选择性粘贴为值。');
    }
    if (/TargetMode\s*=\s*["']External["']/i.test(xml)) fail('不接受外部引用或外部链接。');
    docs.set(name,xml);
  }
  return docs;
}

const all = (parent,tag) => Array.from(parent.getElementsByTagNameNS('*',tag));
const one = (parent,tag) => parent.getElementsByTagNameNS('*',tag)[0];
function readXml(docs, path, root) {
  const raw = docs.get(path);
  if (!raw) fail('工作簿缺少 ' + path + '。');
  const xml = new DOMParser().parseFromString(raw,'application/xml');
  if (xml.documentElement.localName !== root || one(xml,'parsererror')) fail('工作簿 XML 格式无效。');
  return xml;
}
function textParts(el) {
  return all(el,'t').filter(t => t.parentElement.localName !== 'rPh').map(t=>t.textContent).join('');
}
function sheetRows(bytes) {
  const docs = unpack(bytes);
  const book = readXml(docs,'xl/workbook.xml','workbook');
  const use1904 = /^(true|1)$/i.test(one(book,'workbookPr')?.getAttribute('date1904'));
  const sheets = all(book,'sheet');
  if (sheets.length !== 1 || /hidden/i.test(sheets[0].getAttribute('state'))) fail('请只保留一个可见的订单工作表。');
  const id = sheets[0].getAttribute('r:id') || sheets[0].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
  const rels = readXml(docs,'xl/_rels/workbook.xml.rels','Relationships');
  const rel = all(rels,'Relationship').find(n => n.getAttribute('Id')===id);
  const target = rel?.getAttribute('Target')?.replace(/^\/xl\//,'');
  if (!id || !target || !/^worksheets\/[^/]+\.xml$/.test(target)) fail('订单工作表路径无效。');
  const sheet = readXml(docs,'xl/'+target,'worksheet');
  if (one(sheet,'f') || one(sheet,'mergeCell')) fail('请取消合并单元格，并将所有公式粘贴为值。');
  const shared = docs.has('xl/sharedStrings.xml')
    ? all(readXml(docs,'xl/sharedStrings.xml','sst'),'si').map(textParts) : [];
  const rows = [];
  for (const r of all(sheet,'row')) {
    const row = [];
    let next = 0;
    for (const c of all(r,'c')) {
      const ref = c.getAttribute('r');
      let col = next;
      if (ref) {
        const m = /^([A-Z]{1,3})[1-9]\d{0,6}$/.exec(ref);
        if (!m) fail('单元格地址无效。');
        col = [...m[1]].reduce((a,b) => a*26+b.charCodeAt(0)-64,0)-1;
      }
      next = col + 1;
      const type = c.getAttribute('t') ?? 'n';
      let value = type === 'inlineStr' ? textParts(c) : one(c,'v')?.textContent ?? '';
      if (value === '') continue;
      if (type === 's') {
        if (!/^\d+$/.test(value) || shared[Number(value)]===undefined) fail('共享字符串索引无效。');
        value = shared[Number(value)];
      } else if (!['n','inlineStr','str','d'].includes(type)) fail('不接受布尔值或错误单元格，请核对原表。');
      if (col >= 64 || value.length > 512 || Object.hasOwn(row,col)) fail('单元格重复、列数或文字长度超限。');
      row[col] = value;
    }
    if (nonempty(row)) rows.push(row);
    if (rows.length > MAX_ORDERS+1) fail('每次最多导入 ' + MAX_ORDERS + ' 笔订单。');
  }
  return {rows,use1904};
}

function parseDate(s, use1904) {
  let iso = s.replace(/T00:00:00(?:\.0+)?Z?$/,'');
  if (/^\d+(?:\.0+)?$/.test(s)) {
    const day = Number(s);
    if (day < (use1904 ? 0 : 1) || day > 2958465 || (!use1904 && day===60)) fail('Excel 日期序列号无效。');
    const base = use1904 ? Date.UTC(1904,0,1) : Date.UTC(1899,11,day < 60 ? 31 : 30);
    iso = new Date(base + day*86400000).toISOString().slice(0,10);
  }
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(Date.parse(iso)) ||
      new Date(iso).toISOString().slice(0,10)!==iso) fail('交割日请填写 2000 至 2099 年的有效日期，格式为 YYYY-MM-DD。');
  return iso;
}

function number(s,key,fxDigits,fromExcel) {
  const isRate = key.endsWith('Rate');
  const digits = isRate ? 8 : key.endsWith('Cny') ? 2 : fxDigits;
  const m = /^(\d+)(?:\.(\d+))?(?:[Ee]([+-]?\d{1,2}))?$/.exec(s);
  const v = Number(s);
  const coefficient = m && (m[1]+(m[2]??''));
  if (!m || !Number.isFinite(v) || v > (isRate ? 1e4 : 1e12) || (isRate && v < 1e-8)) {
    fail(labelFor[key]+' 请填非负数字，汇率必须为正数。');
  }
  const places = (m[2]??'').length - Number(m[3]??0) - coefficient.match(/0*$/)[0].length;
  // Excel may serialize a binary float such as 0.072305 as 0.07230499999999999.
  // Only accept machine rounding noise, never silently round a genuine extra decimal.
  if (fromExcel && places > digits) {
    const fixed = Number(v.toFixed(digits));
    if (fixed > 0 && Math.abs(v-fixed) <= Math.min(v*Number.EPSILON, 10**(-digits-2))) return fixed;
  }
  if (places > digits || (v === 0 && /[1-9]/.test(coefficient))) fail(labelFor[key]+' 最多允许 '+digits+' 位小数。');
  return v;
}

function normalize(rows,use1904,fromExcel=false) {
  if (rows.length < 2) fail('表格为空，请填写订单数据后导入。');
  const header = rows.shift();
  const seen = new Set();
  const keys = header.map(value => {
    const label = value.trim().replace(/[＊*]$/,'');
    if (!label) return;
    const key = aliases.get(label.toLowerCase());
    if (!key) fail('无法识别表头“'+label+'”，请使用订单模板。');
    if (seen.has(key)) fail('表头重复：'+label);
    seen.add(key);
    return key;
  });
  for (const key of required) if (!seen.has(key)) fail('缺少列“'+labelFor[key]+'”。');
  const ids = new Set();
  return rows.map((row,index) => {
    try {
      const fields = {};
      row.forEach((v,i) => {
        const s = v.trim();
        if (!s) return;
        if (!keys[i]) fail('有数据列缺少表头。');
        if (/^[=+\-@＝＋－＠]/.test(s) || /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(s)) fail('不接受公式、负数或控制字符。');
        fields[keys[i]] = s;
      });
      for (const key of required) if (!fields[key]) fail('缺少“'+labelFor[key]+'”。');
      const {id,entity} = fields;
      const identifier = /^[\p{L}\p{N}][\p{L}\p{N}_ .()/（）-]{0,63}$/u;
      if (!identifier.test(id) || !identifier.test(entity)) fail('订单号和主体限 64 字，以字母、汉字或数字开头，允许空格、点、连字符、下划线、括号及斜线。');
      const unique = entity+'\0'+id;
      if (ids.has(unique)) fail('同一主体订单号重复，分期请分别编号。');
      ids.add(unique);
      const currency = fields.currency.toUpperCase();
      if (!supported.has(currency) || currency==='CNY') fail('请使用外币三字代码，例如 USD。');
      const digits = new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits;
      const order = {id,entity,currency,dueDate:parseDate(fields.dueDate,use1904)};
      for (const [key] of columns.slice(4)) {
        if (fields[key] !== undefined) order[key] = number(fields[key],key,digits,fromExcel);
      }
      if (order.lockedAmount > 0 && !order.lockedRate) fail('已有锁汇金额，请补充已锁汇率。');
      return order;
    } catch (err) { fail('第 '+(index+2)+' 行（含表头，忽略空行）'+err.message); }
  });
}

export async function importOrders(file) {
  if (!file?.size || file.size > 5*MB) fail('请选择非空的 XLSX 或 UTF-8 CSV 文件，大小不超过 5 MB。');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file.name ?? '';
  if (/\.xlsx$/i.test(name) || (!name && bytes[0]===80 && bytes[1]===75)) {
    const {rows,use1904} = sheetRows(bytes);
    return normalize(rows,use1904,true);
  }
  if (name && !/\.csv$/i.test(name)) fail('仅支持 .xlsx 和 UTF-8 .csv。');
  let text;
  try { text = decode(bytes); } catch { fail('请将文件另存为 UTF-8 CSV。'); }
  return normalize(csvRows(text),false);
}

const sheetNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const zipRels = 'http://schemas.openxmlformats.org/package/2006/relationships';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const styles = '<styleSheet xmlns="'+sheetNS+'">' +
  '<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="0.00######"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><color rgb="FF182F41"/><name val="Microsoft YaHei"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF174754"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf fontId="0" fillId="0" borderId="0" numFmtId="0"/></cellStyleXfs>' +
  '<cellXfs count="5"><xf fontId="0" fillId="0" borderId="0" numFmtId="0" xfId="0"/>' +
  '<xf fontId="1" fillId="2" borderId="0" numFmtId="0" xfId="0" applyFill="1" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
  [164,165,49].map(id => '<xf fontId="0" fillId="0" borderId="0" numFmtId="'+id+'" xfId="0" applyNumberFormat="1"/>').join('') +
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function escape(value) {
  return String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
}
function letter(index) {
  let result = '';
  for (let n=index+1; n; n=Math.floor((n-1)/26)) result = String.fromCharCode(65 + (n-1)%26) + result;
  return result;
}
function cell(ref,value,style) {
  if (value == null || value==='') return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('请检查导出数据，不能包含非有限数值。');
    return '<c r="'+ref+'" s="'+style+'"><v>'+value+'</v></c>';
  }
  const text = typeof value==='object' ? JSON.stringify(value) : String(value);
  if (text.length>32767) fail('单元格超过 Excel 文字长度上限。');
  // Even content beginning with "=" is emitted as text, never an Excel formula.
  return '<c r="'+ref+'" s="'+style+'" t="inlineStr"><is><t xml:space="preserve">'+escape(text)+'</t></is></c>';
}
function exportXlsx(title,fields,records) {
  if (!Array.isArray(records) || records.length > 5000 || fields.length < 1 || fields.length > 64) fail('工作表最多 5000 行、64 列，需至少一列。');
  const range = 'A1:'+letter(fields.length-1)+(records.length+1);
  const cols = fields.map(([key,,width],i) => '<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"'+
    (['id','entity','currency','dueDate'].includes(key)?' style="4"':'')+'/>').join('');
  let sheet = '<worksheet xmlns="'+sheetNS+'"><dimension ref="'+range+'"/>'+
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'+
    '<sheetFormatPr defaultRowHeight="19"/><cols>'+cols+'</cols><sheetData><row r="1" ht="26" customHeight="1">'+
    fields.map(([,label],i) => cell(letter(i)+'1',label,1)).join('')+'</row>';
  for (const [idx,record] of records.entries()) {
    const n = idx+2;
    sheet += '<row r="'+n+'">'+fields.map(([key],i) => {
      const style = key.endsWith('Cny') ? 2 : key.endsWith('Rate') ? 3 : key==='id' || key==='dueDate' ? 4 : 0;
      return cell(letter(i)+n,record[key],style);
    }).join('') + '</row>';
    if (sheet.length>12*MB) fail('导出文件过大，请分批处理。');
  }
  sheet += '</sheetData><autoFilter ref="'+range+'"/></worksheet>';
  const parts = {
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
      '<Override PartName="/xl/workbook.xml" ContentType="'+mime+'.main+xml"/>'+
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'+
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="'+zipRels+'"><Relationship Id="rId1" Type="'+officeRels+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+sheetNS+'" xmlns:r="'+officeRels+'"><sheets><sheet name="'+title+'" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+zipRels+'"><Relationship Id="rId1" Type="'+officeRels+'/worksheet" Target="worksheets/sheet1.xml"/>'+
      '<Relationship Id="rId2" Type="'+officeRels+'/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml':styles, 'xl/worksheets/sheet1.xml':sheet
  };
  const data = Object.fromEntries(Object.entries(parts).map(([name,raw]) =>
    [name,strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+raw)]));
  return new Blob([zipSync(data,{level:6})],{type:mime});
}

export function workbook(orders = []) {
  if (orders.length > MAX_ORDERS) fail('每次最多导出 '+MAX_ORDERS+' 笔订单。');
  return exportXlsx('订单台账',columns,orders);
}

const reportLabels = {
  ...labelFor, days:'剩余天数',netExposure:'净敞口',unhedged:'未锁外币',overHedge:'超额锁汇',
  additionalHedge:'需追加锁汇',openBreakEvenRate:'未锁部分保本汇率',openTargetRate:'未锁部分目标汇率',
  sensitivityPerCentCny:'汇率变动0.01的影响（元）',referenceRate:'日度参考价',referenceProfitCny:'参考利润（元）',
  kind:'分类',message:'预警内容',asOf:'参考日期'
};
export function report(rows) {
  const keys = [...new Set(rows.flatMap(row=>Object.keys(row)))];
  const fields = keys.map(key => {
    const label = Object.hasOwn(reportLabels,key) ? reportLabels[key] : key;
    return [key,label,Math.min(64,Math.max(18,label.length*2+5,key==='message'?60:0))];
  });
  return exportXlsx('风险报告',fields,rows);
}
