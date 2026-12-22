# 汇盾 FXGuard

**简体中文** · [English](README.en.md)　|　[安装教程](docs/INSTALL.zh-CN.md) · [使用手册](docs/USAGE.zh-CN.md) · [下载 ZIP](https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/FXGuard-1.1.0.zip) · [版本与校验值](https://github.com/WXZ1998824abc/FXGuard/releases/tag/v1.1.0)

给出口企业财务和外贸团队用的本地外汇风险工具。导入收付款计划，查看人民币结算敞口，比较远期、掉期展期和买入期权的现金流。可使用中文工作台，也可让智能体通过 **9 个 MCP 工具**完成测算。

![汇盾工作台中的美元兑人民币曲线、模拟订单及风险提示](docs/dashboard.png)

*截图含示例订单和带日期的历史参考价。交易前请另向银行询价。*

## 三步接入智能体

### 1. 安装并自检

先安装 [Node.js](https://nodejs.org/en/download) 22.13 或更新版本。打开系统终端，执行下面两行。下载来自公开的 GitHub Release，无需 GitHub 登录、克隆仓库或配置 FXGuard API 密钥。

```sh
npm install -g --ignore-scripts https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/fxguard-local-1.1.0.tgz
fxguard doctor
```

看到 `"ok": true`、`"tools": 9` 即表示本机可用。自检会启动 MCP，执行 4 个离线示例，不修改智能体设置。Windows PowerShell 若拦截脚本，可改用 `npm.cmd` 和 `fxguard.cmd`。

### 2. 只安装需要的客户端

先启动一次目标客户端，完成初始化并退出。每行先执行接入命令，再执行验证命令。`desktop` 和 `web` 对应 DeepSeek Harness 的两个独立档案。

| 客户端 | 接入 | 验证 |
| --- | --- | --- |
| Codex，已装 CLI | `fxguard install codex` | `fxguard verify codex` |
| DeepSeek Harness 桌面 | `fxguard install desktop` | `fxguard verify desktop` |
| DeepSeek Harness Web 的本地主机 | `fxguard install web` | `fxguard verify web` |
| WorkBuddy | `fxguard install workbuddy` | `fxguard verify workbuddy` |

**没有 Codex CLI** 可运行 `fxguard config codex` 生成 TOML。**其他本地 MCP 客户端** 可用 `fxguard config mcp`，VS Code 用 `fxguard config vscode`。输出已包含本机绝对路径。手动合并、离线安装、迁移旧版本和卸载见[分客户端教程](docs/INSTALL.zh-CN.md)。仅支持远程 HTTP 接口的客户端无法直接启动本地 stdio 服务。

### 3. 重新打开客户端，在新对话中试用

WorkBuddy 首次使用可能要求在「MCP 服务管理 → 我的 MCP → fxguard」确认信任。核对路径后再授权。发送下面这段话，检查是否真的出现工具调用记录。

> 请调用 fxguard 的 fx_status 报告版本和工具数量。再用 fx_analyze_order 分析同日美元收汇 100 万、可抵扣付款 20 万、其他成本 520 万元、目标利润 10 万元、无已锁金额。假设远期结汇价 6.70，压力价 6.40，比较 6.40、6.70、7.00 三种情景。只做模拟。

预期净敞口 **80 万美元**。压力价下未对冲收入 512 万元，距 530 万元目标收入差 18 万元。每锁 1 美元在该情景下弥补 0.30 元，对应新增远期 **60 万美元**。这个结果只适用于上述假设。

## 不用智能体也能使用

运行 `fxguard ui --open`。或将 [ZIP](https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/FXGuard-1.1.0.zip) 解压到固定目录，在其中运行 `node fxguard.mjs ui --open`。Windows 也可双击 **打开汇盾.cmd**。选择「查看示例 → 订单台账 → EX-1028 → 测算」试用，再用[空白模板](examples/订单模板.xlsx)导入自己的订单。[表格说明](docs/表格导入.md) · [模拟订单](examples/模拟订单.xlsx)

| 业务问题 | 工具 |
| --- | --- |
| 服务是否就绪，参考汇率何时更新？ | `fx_status`、`fx_rates` |
| 净敞口多大，哪些订单临近交割或超套？ | `fx_analyze_order`、`fx_portfolio`、`fx_monitor` |
| 回款延期要补多少外币，两端现金流如何？ | `fx_plan_roll`、`fx_swap` |
| 期权费如何影响利润，实际结汇偏差多少？ | `fx_put_option`、`fx_reconcile` |

[逐项调用和结果解读](docs/USAGE.zh-CN.md) · [JSON 参数定义](docs/tools.json) · [变更记录](CHANGELOG.md) · [安全说明](SECURITY.md) · [开发指南](CONTRIBUTING.md)

## 使用边界

- 报价单位为每 1 外币折人民币元。按每 100 外币报价时请先除以 100。区分 CNY 与 CNH、银行买卖方向和两个交割日。已匹配的付款和费用不能重复扣减。
- 行情取自[欧洲央行日度参考汇率](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html)。离线或过期时暂停价格预警。工作台关闭后没有后台监控任务。汇盾不执行交易，不提供银行实时报价或收益保证。
- 账户目录下的 `.fxguard` 保存台账与缓存。默认关闭智能体共享。向智能体传入的订单和工具结果可能进入模型上下文，请脱敏。请勿公开启动网址、配置备份或企业台账。
- 复核依据可参阅外汇局[《企业汇率风险管理指引》](https://www.safe.gov.cn/safe/2024/0830/24924.html)、[汇发〔2022〕15号](https://www.safe.gov.cn/safe/2022/0520/20982.html)、[出口套保案例集](https://www.safe.gov.cn/safe/file/file/20240531/8aafe316d3834a97a67d879d2c79e9aa.pdf)和[中国银行掉期说明](https://www.bankofchina.com/cbservice/cb4/cb41/202511/t20251114_25569753.html)。请由企业按真实敞口复核银行报价、授信、保证金和审批条件。
- 仓库公开供下载、安装和运行，原创部分未附开源许可证。[权利与数据来源](NOTICE.md) · [第三方许可](vendor/NOTICES.txt)
