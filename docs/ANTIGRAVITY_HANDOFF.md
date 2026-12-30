# TKA 术后膝关节康复平台 — Agent 完整交接文档

> - **交接时间**：2026-12-30 14:10
> - **工作目录**：`d:\网站项目\tka-rehab-platform`
> - **当前分支**：`main`（与 `codex/sync-audit-fixes` 及远端 `origin/main` 完全同步）
> - **远端仓库**：`https://github.com/Zh666666666/-`
> - **最新代码基线**：见 `git log -1 --oneline`（含生产客户端 Supabase Auth 修复、CI PostgreSQL 容量回归修复与外键索引补齐）

新 Agent 接手时，建议按顺序先读本文件与 `docs/PROJECT_STATUS.md` 顶部最近条目，并执行 `git status -sb` 与 `git log -5 --oneline` 确认基线。

---

## 一、项目已完成全景（截至 `c014aa7`）

系统已从早期原型升级为具备**硬件采集 → 质量门控 → 临床安全筛查 → 量表与曲线 → 语音跟练 → 数据驱动 SOAP & 处方同步 → 分期中医安全门控 → 门诊 A4 复诊单**完整医疗产品闭环的平台：

| 阶段 / 提交 | 核心交付内容 |
|---|---|
| `3140efa` (Waves A–C) | `gravity-tilt-v2` 抗室内磁场漂移三维重力倾角、4 类六轴坏帧隔离与 `<=25%` 容错、双传感滑落识别 `SENSOR_DETACHED` + 300ms 尾段截断、OpenRouter 多免费模型容错链 + 确定性本地临床引擎 `local:clinical-evidence-v1`、`POST /api/evidence/diagnose`、双端（Windows Python / Android Java）网关故障隔离 |
| `7eb8f03` (Wave D) | `src/lib/movement-quality.ts` 有符号全行程活动度 `signedRomDeg`、零位折叠检测 `ZERO_OFFSET_SUSPECT`、逐周期峰值/停留/速度/卡顿拆解、TKA 日常功能里程碑 |
| `2c3dfe8` (Wave E) | OpenRouter 6 级中文优先免费模型链（`z-ai/glm-5.3:free` 领衔）+ 适老化 5 段白话报告组件 `src/components/clinical-report-view.tsx`（医护参数默认折叠） |
| `8db8ffd` (Wave 1) | `ClinicalCheckin` 模型 + 迁移 `20261227000000_add_clinical_checkins` + `supabase/verify-security.sql` 覆盖；`/family/safety-check` 每日 30s PE/DVT/切口快筛、Canvas 照片压缩、120 急救弹窗、抗凝/止痛药打卡与护士已阅 |
| `6ad016c` (Wave 2) | `/family/koos-jr` 官方 HSS 7 题 Rasch 换算（0–100）+ 术后 0–12 周人群恢复参考带 + 6 周黄金期关节僵硬风险提醒 |
| `5a879fe` (Wave 3) | `/family/coach` 术后三阶段 9 项动作跟练教练（10s 练前快问、SVG 动作示意、双传感实时圆环计数 / 无传感节拍、15 分钟冰敷计时）+ 中文 TTS 朗读（`src/lib/speech.ts`） |
| `ef39d63` (Wave 4) | 护士端 SOAP 记录一键带入最新 S/O 临床数据 + 可选保存并同步下发患者跟练处方（立即生效于 `/family/coach`）+ 护士专用目标屈曲角 `PATCH /api/patients/[id]` + A4 打印/PDF **「门诊复诊摘要单」**（`/nurse/patients/[id]/summary`） |
| `b0cfdd1` (Wave 5) | `/family/tcm-knowledge` 术后分期与安全快筛联动的中医调护安全引擎（禁忌项目自动锁定、服务端 `HTTP 409 TCM_CONTRAINDICATED` 强校验、抗凝药-活血药食出血警示、收藏与每日打卡持久化并同步 A4 复诊单） |
| `bb08d6c` (QA 精修) | 390px/1280px 全链路 5-Wave 交互回归与 UI 细节精修（家属首页首屏双列紧凑卡片、iOS 返回导航统一、护士详情页复诊摘要单胶囊按钮） |
| `c014aa7` (低延迟 & 3D 升级) | 16ms 网关本地 HTTP 长连接复用（3.5s 主动防 Node 5s 空闲断开）+ 16ms Broker 双侧帧合并 + `next.config.ts` SSE `no-transform` + 公网隧道缓冲自动 `?liveAttitude=1` 150ms 快刷兜底；WIT Z-up → Three.js Y-up 正交基变换（`src/lib/sensor-attitude.ts`）、`calibrationBaseline` 真实物理姿态还原、退化 IMU 纯视觉重力倾角纠偏 `correctTiltWithGravity`、圆角传感器建模 + 带标签 XYZ 轴 + 罗盘 + 拖拽视角 + 一键对齐朝向 |
| `34a52ed` (生产库与 CI 门禁) | `npm audit fix` 修复 `minimatch` 中危漏洞（`npm audit --audit-level=moderate` 归零）；新建 Supabase 生产项目 `twaxyyloojhscikboicf`（`us-east-1`）并完成全部 19 表迁移与后端只读安全基线（`verify-security.sql` 0 条告警）；合并 `main` 并完成 Vercel 生产部署，`/api/health/ready` 实测 `HTTP 200 OK`、`ready: true`、`durableStorage: true`、`authentication: true`、`gatewayAuthentication: true` |
| `2ab38be` (OpenRouter 实测提速) | 真实密钥在线实测 6 级免费模型链：将稳定高质的 `nvidia/nemotron-3-ultra-550b-a55b:free` 提至首位并同步本地 `.env` 与 Vercel 生产配置，加入 18s 总超时预算（单次 10s）；实测长辈适老 5 段报告耗时 5.7s / 8.5s（较优化前 37.8s 提速 4.5 倍），并已上线至 Vercel 生产部署 `dpl_AF8i8m8uvCEZdGRpbqcTUAXNvqr8`（`READY`） |

---

## 一点五、云端生产基础设施现状（已上线全绿）

- **Supabase 生产库**：项目 `tka-rehab-platform`（ID：`twaxyyloojhscikboicf`，区域 `us-east-1`，URL：`https://twaxyyloojhscikboicf.supabase.co`），已通过官方 Supabase MCP 插件连通，19 张表全部启用 RLS 并撤销 `PUBLIC/anon/authenticated` 权限；已应用 `04_index_calibration_foreign_keys` 消除全部未索引外键提示，`verify-security.sql` 0 条告警。
- **Vercel 生产环境**：项目 `prj_ohYVLqciWqJW8x5uW1BiNlQb9Ydx`（Team：`team_p9FjYe9kp9qfmta09eBGP4ua`），已通过官方 Vercel MCP 插件连通；全部 14 项生产环境变量（含 `APP_MODE=production`、`NEXT_PUBLIC_APP_MODE=production`、`AUTH_MODE=supabase`、`NEXT_PUBLIC_AUTH_MODE=supabase`、`PATIENT_INVITE_SECRET`、`DATABASE_URL`、`DIRECT_URL`、`GATEWAY_API_TOKEN`、`OPENROUTER_API_KEY`、`OPENROUTER_MODEL=nvidia/nemotron-3-ultra-550b-a55b:free`）已生效；已同时绑定 `www.dorianaistudio.cloud` 与裸域 `dorianaistudio.cloud`（308 跳转至 `www`）。
- **自定义域名待切换 DNS**：`dorianaistudio.cloud` 托管在 Cloudflare（`maria.ns.cloudflare.com` / `chance.ns.cloudflare.com`），当前仍指旧 IP `103.242.13.17`；需在 Cloudflare 将 `www` 改为 CNAME → `56843a6abe663475.vercel-dns-017.com`（灰云「仅 DNS」），将 `@`（根域）改为 A → `216.198.79.1`（灰云「仅 DNS」）。

---

## 二、实体硬件资产与已核准映射（重要：切勿再弄反！）

用户手头有两只维特智能 `WT9011DCL-BT50`（广播名均为 `WT901BLE67`），**已完成实机物理核准**：

| 用户外壳手写标号 | BLE MAC 地址 | 角色分配 | 硬件健康状态与实测记录 |
|---|---|---|---|
| **7 号** | `F9:79:9E:74:9D:65` | **大腿（THIGH）** | **健康优良**：固件 `0x2e = 278`，`0x96 = [0, 500, 2, -3]`，0 坏帧，静态重力模长 `1.004g`，静止零漂 `0.0°/s`，欧拉角与重力倾角误差仅 `0.6°` |
| **9 号** | `D7:0F:8A:DA:BE:DB` | **小腿（SHANK）** | **已知 IMU 总线瑕疵**：约 10% 帧出现六轴撕裂 `ACC=(0,0,0)` 或 `(0,0,6.05g)`；固件 `0x2e = 266`，`0x96 = [0,0,0,0]`，静态模长 `1.025g`，快速翻面后片内卡尔曼收敛滞后。软件侧已通过 `<=25%` 坏帧容错 + `correctTiltWithGravity` 视觉纠偏缓解；正式演示/批量交付建议换货 |

**本地实测样本档案（位于未追踪目录 `artifacts/`，勿删除、勿提交 Git）**：
- `artifacts/real-leg-capture/leg-trial-20261226-225907-raw.json`：2026-12-26 满电（4.19V）814 帧真实上腿 5 次屈伸数据（有符号全行程 `119.3°`、峰值 `129.8°`，含尾段两次滑落）。
- `artifacts/flat-logo-up-ground-truth-20261229.json`：2026-12-29 双传感水平放置、Logo 朝上实机真值（已固化为 `src/lib/sensor-attitude.test.ts` 回归单测）。

**Android 网关 APK**：
- 已构建至 `mobile-gateway-android/app/build/outputs/apk/debug/app-debug.apk`（JVM 单测 74/74、Lint 0 错误；尚未在本轮实机安卓手机上联调）。

---

## 三、本地环境、运行与验证速查

### 1. 本地 `.env` 配置状态（`.env` 已 gitignore，严禁提交）
已配置（均为非空 `<SET>`）：`DATABASE_URL`、`DIRECT_URL`、`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`NEXT_PUBLIC_APP_URL`、`OPENROUTER_BASE_URL`、`OPENROUTER_MODEL`（默认 `z-ai/glm-5.3:free`）、`OPENROUTER_API_KEY`。

### 2. 常用命令（Windows PowerShell 5.1，禁止使用 `&&` / `||`，改用 `;` 并检查 `$LASTEXITCODE`）

```powershell
# 1) 全量自动化验证（截至 c014aa7 全部通过）
Set-Location "d:\网站项目\tka-rehab-platform"
npm test                                                       # runtime(147+) + gateway + api(54+) + live(2) + simulate:*
python -m unittest discover -s scripts -p "test*ble*.py" -v    # Windows BLE 网关 7/7
node --test supabase/security.test.mjs                         # Supabase 安全审计 4/4
npm run lint; npm run check:status; npm run build              # ESLint + 状态文档门禁 + 65/65 路由生产构建

# 2) 启动本地生产预览服务（Demo 模式，端口 3015）
$env:APP_MODE="demo"; $env:NEXT_PUBLIC_APP_MODE="demo"
npx next start -p 3015 -H 127.0.0.1

# 3) 启动公网手机预览隧道（需先启动 3015）
npx --yes cloudflared tunnel --url http://127.0.0.1:3015

# 4) 启动 Windows 双路实时 BLE 网关（7号大腿 F9 + 9号小腿 D7）
python -u scripts/windows-ble-gateway.py --url http://127.0.0.1:3015 --patient-id demo-patient-1 --thigh F9:79:9E:74:9D:65 --shank D7:0F:8A:DA:BE:DB --duration 0
```

---

## 四、用户偏好与协作约束

1. **双 Agent 协同（Codex CLI）**：
   - 用户明确要求：遇到复杂/高难度的后端、并发事务、算法、3D 数学与深度排查任务，优先调用本机 **Codex CLI**（模型锁定 `gpt-6.3-astra`，推理强度 `medium`），调用脚本：`C:\Users\17299_5n2r1tj\.gemini\config\skills\codex\scripts\dispatch.py`（`review` / `edit`）。
   - 每次只委派一个明确范围的单任务，不与 Codex 同时编辑同一文件；Codex 完成后必须由主 Agent 独立对照 `git diff` 并运行测试验证。
2. **产品与视觉风格**：
   - 偏好 **Apple Health / 苹果现代临床极简风**；手机端（390px）优先首屏紧凑、去除多层巨型套框，信息表达面向老年患者与家属（先结论与行动，再专业参数）。
3. **Git 与安全红线**：
   - **严禁暂存或提交**未追踪本地文件：`.claude/`、`artifacts/`、`debug.log`、`scripts/__pycache__/`、`.env`。
   - 任何代码提交必须同步更新 `docs/PROJECT_STATUS.md` 并通过 `npm run check:status`。
   - 严禁削弱任何医疗安全门禁（200ms 双传感配对、单侧退化/滑落标记、`soap-data.ts` 屏蔽 `DEMO` 样本、TCM 服务端 409 禁忌拦截、多租户患者权限隔离）。

---

## 五、下一步待办（按优先级排序）

1. **完成自定义域名 DNS 切换与首批正式账号建档**（需人工在 Cloudflare / 提供邮箱开通）：
   - 在 Cloudflare DNS 将 `www` 记录改为 CNAME 指向 `56843a6abe663475.vercel-dns-017.com`（灰云「仅 DNS」），将 `@` 记录改为 A 指向 `216.198.79.1`（灰云「仅 DNS」），并验证 `https://www.dorianaistudio.cloud/api/health/ready` 返回 `ready: true`；
   - 在 Supabase Auth 后台（`https://supabase.com/dashboard/project/twaxyyloojhscikboicf/auth/users`）创建首批真实护士账号（`app_metadata: {"role": "nurse"}`）和家属账号（`app_metadata: {"role": "family"}` 或 `{"role": "patient"}`，两者现均兼容映射为家属端），走通线上真实登录建档与 AI 报告语音朗读（手机 Safari/微信兼容性）。
2. **实机验收 `c014aa7` 翻面纠偏与 9 号传感器处置**：
   - 连接 **7 号（大腿 `F9`）+ 9 号（小腿 `D7`）**，现场实测 `correctTiltWithGravity` 对 9 号翻面滞后的实际改善效果；
   - 正式临床演示或批量采购前，建议更换 9 号（`D7`）为无六轴掉零批次，并按 `docs/USER_FIELD_GUIDE.md` 完成 0°/30°/60°/90°/110° 量角器定量真值验收。
3. **Android 端实机联调**：
   - 用户拿到安卓手机后安装 `app-debug.apk`，完成生产 Token 扫码/录入、双路 BLE 实机采集、断网续传与离线证据包导出验证。
