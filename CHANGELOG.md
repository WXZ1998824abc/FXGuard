# 版本记录

## [1.1.0](https://github.com/WXZ1998824abc/FXGuard/releases/tag/v1.1.0)　2026-12-22

- 提供中英文首页、分客户端安装步骤、九个工具的示例与核对结果。新增从 GitHub Release 直接安装的命令行包，继续提供 ZIP。
- 新增 `fxguard doctor` 离线自检，支持按客户端接入、检查、验证和解除接入。可生成包含本机路径的 TOML、YAML 和 JSON 配置。
- Windows 菜单可单独选择 Codex、WorkBuddy 或 DeepSeek Harness 桌面和 Web 档案。增加空配置、重复安装和冲突保护测试。

English readers can start with the [installation instructions](docs/INSTALL.en.md) and [worked examples](docs/USAGE.en.md). The new release includes both a standalone ZIP and an npm-installable archive, client-specific setup, generated configuration and an offline MCP self-test.

## [1.0.0](https://github.com/WXZ1998824abc/FXGuard/releases/tag/v1.0.0)　2026-12-22

首个私有发行版，提供中文工作台、命令行和 9 个 MCP 工具。

- 监控 ECB 日度参考价、历史波动和价格阈值。离线时保留有日期的历史快照，并暂停价格提醒。
- 按主体、币种、月份汇总订单，支持 Excel 和 CSV 导入、压力情景比较、超额锁汇检查及到期提醒。
- 试算远期结汇、延期交割缺口、双向外汇掉期和买入欧式外汇看跌期权，支持结汇回单复盘。
- 提供 Codex、DeepSeek Harness、WorkBuddy 的注册和检查脚本，以及其他本地 MCP 客户端的配置示例。

需要 Node.js 22.13 或更高版本。台账默认只保存在本机，智能体共享须单独开启。当前版本不含银行交易执行或盘中报价。
