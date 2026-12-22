# 参与汇盾开发

普通问题可用 Issue 模板提交。请用虚构的订单号、客户名和金额复现问题。若涉及越权读取、令牌泄露等安全风险，请按[安全报告说明](SECURITY.md)私下反馈。

## 运行与验证

在项目根目录使用 Node.js 22.13 或更高版本。运行依赖已随仓库提供。

```sh
node fxguard.mjs call fx_status
node fxguard.mjs call fx_analyze_order '@examples/order.json'
node fxguard.mjs call fx_plan_roll '@examples/roll.json'
node --test tests/*.test.mjs
```

订单示例的净敞口为 800,000 美元，指定压力情景下的最低锁汇总额为 600,000 美元。展期示例的交割缺口为 200,000 美元，现金流调整额为 −4,000 元人民币。修改计算逻辑时，可先用这两个例子核对单位、方向和舍入方式。

## 提交变更

- 修改金融计算时，在 `tests/` 补充能复现问题的输入和预期结果，说明汇率方向、金额单位及费用是否已包含。
- 修改工作台时，运行 `node fxguard.mjs ui --open`，使用“查看示例”检查操作结果。需要测试持久化时，将 `FXGUARD_HOME` 指向专用测试目录。
- 修改 MCP 参数时，运行 `node scripts/prepare.mjs` 更新工具清单与示例，检查生成文件的差异。该命令会重新生成示例工作簿。
- 修改打包依赖时，运行 `npm ci` 和 `npm run build`，检查锁文件、打包产物及第三方声明。

在拉取请求中写明改动原因、验证命令、结果和未验证的范围。只提交相关文件，排除本机台账、配置备份和含个人信息的截图。
