# 汇盾 FXGuard 1.0

本地中文外汇工作台和 MCP 工具包，面向以人民币核算的出口企业。规划收汇、套保和交割，核对银行回单。无银行账号接入，不会下单、付款或替企业作出交易决定。

[下载发行包](https://github.com/WXZ1998824abc/FXGuard/releases/latest) · [更新记录](CHANGELOG.md) · [测试结果](https://github.com/WXZ1998824abc/FXGuard/actions/workflows/test.yml) · [安全与隐私](SECURITY.md) · [参与开发](CONTRIBUTING.md)

![汇盾工作台示例，美元兑人民币参考汇率曲线和模拟订单的交割、利润提醒](docs/dashboard.png)

截图使用模拟订单，图中行情仅代表标注日期。企业可独立使用工作台，也可通过 Codex、DeepSeek Harness 或 WorkBuddy 调用 9 个 MCP 工具。

## 在本机开始

1. Windows 用户双击 **打开汇盾.cmd**。其他系统在解压目录运行 `node fxguard.mjs ui --open`。需要 Node.js 22.13 或以上，推荐 24 或 26。已随包提供运行依赖，无需执行 npm install。
2. 选择右上角“查看示例”，打开“订单台账”，在 EX-1028 行点“测算”。切到“展期”，对照下文检查交割缺口。示例仅在页面内存中，刷新后重置。
3. 返回“我的台账”，选择“导入 Excel”。[空白模板](examples/订单模板.xlsx)、[模拟订单](examples/模拟订单.xlsx)和[字段说明](docs/表格导入.md)都在本地。在册上限 500 条，分期收款请分行，不同主体不相互抵扣。
4. 在“风险概览”选择货币对，再点“预警设置”。页面在概览或台账打开期间每 30 分钟检查更新。临近交割按北京时间自然日计算，默认提前 7 天。休眠、关闭页面或切换到测算及复盘页后不保证刷新，没有安装后台计划任务。
5. 收到完整结汇回单后，在台账点击“结清”，填入当期结汇毛到账、独立差额损益及费用，在“结汇复盘”核对偏差并导出。撤回结清只影响本地台账。关闭启动窗口可停止网页服务，MCP 可独立工作。

## 让智能体使用

首次使用时，先在解压目录双击“接入智能体.cmd”，或按下方命令选择需要接入的客户端。已经注册的用户无需重复安装。新建对话或重启客户端，输入下面的话，并确认出现真实工具调用记录。

> 使用 fxguard 的 fx_status 检查工具。用 fx_analyze_order 测算美元收汇 100 万，同日可抵扣采购款 20 万美元，其他成本 520 万元，目标利润 10 万元。假设远期结汇价 6.70，压力汇率 6.40。比较 6.40、6.70 和 7.00 下不锁、目标方案和全锁的利润。请列出条件，不做交易。

> 请用 fx_plan_roll 复核。原远期结汇 60 万美元，汇率 6.70，已到账 60 万美元，要支付采购 20 万美元，剩余 40 万美元延迟 30 天到账。假设近端购汇 6.60，远端结汇 6.58，分别列出缺口、两个交割日的收支和调整额。

> 调用 fx_rates，查询美元、欧元、日元兑人民币近 30 日的参考汇率和年化波动率。先说明数据来源、日期和 stale 状态。若为历史快照，请不要给即时预警。

- **Codex** 可用 `codex mcp get fxguard` 检查，接入方式见 [Codex MCP 文档](https://developers.openai.com/codex/mcp/)。
- **DeepSeek Harness** 的桌面和 Web 档案分别加载各自的 cordis.patch.yml，工具名称通常为 `mcp__fxguard__fx_status` 等。参见 [Harness 的 MCP 配置](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/mcp-memory.md)。
- **WorkBuddy** 首次在“服务管理 / MCP 服务管理 → 我的 MCP → fxguard”确认本机路径并选择“信任”。如看不到，退出应用后重新打开。客户端可能另行提示单次调用授权。[WorkBuddy 连接器文档](https://open.workbuddy.cn/docs/connector)
- **其他支持本地 stdio 的客户端** 可用 [mcpServers 示例](examples/mcp.json) 或 [VS Code 配置示例](examples/vscode.mcp.json)。把入口改为实际绝对路径，必要时将 command 改为 node 的绝对路径。只支持远程 HTTP 的平台不能直接使用这个本地包。

### 换机器与移除

解压到固定目录再注册。双击“接入智能体.cmd”或运行以下命令。检查与应用可指定一个或多个客户端。脚本只修改现有配置，修改前在同目录生成有时间标记的备份，遇到同名不同路径会停止。备份可能含其他服务器的配置，请勿分享。

```powershell
node scripts/connect.mjs --check
node scripts/connect.mjs --apply codex workbuddy desktop web
node scripts/verify-clients.mjs
```

移动目录前在旧目录运行 `node scripts/connect.mjs --remove codex workbuddy desktop web`。移除只针对匹配本目录的注册项，不清除本地台账。客户端未安装或没有现有配置时可从命令中省去对应名称。

## 9 个工具

| 工具 | 用途 |
|---|---|
| fx_status | 列出版本、能力及计算单位 |
| fx_rates | 查询 ECB 日度交叉价、波动率、历史序列和价格阈值 |
| fx_analyze_order | 计算净敞口、保本汇率、指定压力情景下最低锁汇额和利润 |
| fx_plan_roll | 识别交割缺口，核对可展期金额和调整损益 |
| fx_swap | 近购远结或近结远购的外币及人民币现金流 |
| fx_put_option | 买入普通欧式外汇看跌期权，扣费后与即期、远期比较 |
| fx_portfolio | 对传入订单分主体、币种和交割月汇总，提示超套、压力及到期风险 |
| fx_monitor | 结合日度参考价检查订单，可选读取已明确授权的本机台账 |
| fx_reconcile | 核对银行回单、实际利润、预算差额与综合汇率 |

参数约束见 [工具清单](docs/tools.json)。JSON 数值按元或外币原额填写，无千位符。命令行也可直接使用。

```powershell
node fxguard.mjs list
node fxguard.mjs call fx_analyze_order '@examples/order.json'
node fxguard.mjs call fx_plan_roll '@examples/roll.json'
node fxguard.mjs call fx_rates '{"currencies":["USD","EUR"],"days":7,"offline":true}'
node --test tests/*.test.mjs
```

## 财务口径和边界

- 每 1 外币折人民币。若牌价按每 100 外币报价，需要先除以 100。银行买入外币对应企业卖出外币，需区分现汇、现钞及交易方向。CNY 与 CNH 不混用。不得用中间价或日度参考价代替银行远期或掉期报价。
- 同一主体、同一币种、交割前可用的同一笔回款只能用一次。先扣可匹配付款，再扣已锁金额。成本、税费和融资等按实际情况填入，不能重复计入。汇率最多 8 位小数，内部金额按最小货币单位运算。
- 示例中 80 万美元净敞口、目标人民币净收入 530 万元。压力价 6.40 下缺 18 万元，若新增远期 6.70，所需锁汇为 60 万美元。该比例只针对这组假设。市场转好时可能少赚，回款变化时可能产生履约缺口。
- 延期示例的可交割美元为 40 万，缺口 20 万。若银行接受近购远结，近端支付 132 万元，履行对应原合同收回 134 万元，远端收 131.6 万元。合计 133.6 万元，比原计划少 4,000 元。若已给出综合展期价，避免再扣相同掉期价差。未计资金时间价值、授信成本和未填费用。
- 汇率预警只看 [欧洲央行日度参考汇率](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html)，目前快照含 29 种外币。原始数据可从 ECB 免费获取，交叉价为同日每欧元人民币数除以每欧元外币数，分析结果由汇盾自行计算。[数据使用条件](https://www.ecb.europa.eu/services/using-our-site/disclaimer/html/index.en.html)。年化波动率采用日对数收益率样本标准差乘以 √252。行情失效或离线时停止价格预警，交割和手工压力检查仍可用。无盘中报价、自动下单、银行审批或回报保证。
- 以真实业务为依据，企业自行复核可用外币、银行适当性、授信保证金、当期报价和审批。参考外汇局[《企业汇率风险管理指引》](https://www.safe.gov.cn/safe/2024/0830/24924.html)、[汇发〔2022〕15号](https://www.safe.gov.cn/safe/2022/0520/20982.html)、[出口套保案例集](https://www.safe.gov.cn/safe/file/file/20240531/8aafe316d3834a97a67d879d2c79e9aa.pdf)和[中国银行掉期说明](https://www.bankofchina.com/cbservice/cb4/cb41/202511/t20251114_25569753.html)。

## 数据与权限

工作台只监听本机回环地址，启动令牌每次变化，请勿分享启动网址。台账和行情缓存在当前系统账户的 `.fxguard` 文件夹，也可通过环境变量 FXGUARD_HOME 指定。SQLite 文件未另行加密，建议使用受权限控制的个人账户和加密磁盘，定期导出并安全备份。当前为单用户版本，不含多级审批或企业权限系统。

默认不向 MCP 工具开放本机台账。在“订单台账”选择“智能体共享已关闭”，确认后允许各客户端使用 `fx_monitor` 加 `{"useSaved":true}` 读取当前在册数据的风险摘要。再次点击可关闭。此选项仅控制工具访问，不限制有本机文件读取权限的其他应用。使用智能体时，提供的输入和工具返回内容可能进入模型上下文，请先脱敏。行情请求只下载公开日表。

[验证说明](docs/验证记录.md) 中列出本机测试范围。第三方运行依赖及授权见 [NOTICES](vendor/NOTICES.txt)。如需重建第三方模块，使用 npm ci 后运行 npm run build。

本项目未授予开源许可。第三方代码和行情数据的使用条件见[权利与数据来源说明](NOTICE.md)。
