# 手机调度与双工作区协作

手机连接的是 Antigravity 桌面会话，不是 Codex 对话。任务以 Git 提交交接，不依赖聊天记录。每次开始先读 AGENTS.md、docs/PROJECT_STATUS.md 最新条目和 docs/SIMULATION.md。运行 git status -sb、git log -3 --oneline，遇到未知修改先保留。

## 当前分工

- Antigravity：在独立工作树 codex/antigravity-review 中做离线验证。首次用 npm ci、npm run db:generate。不要复制主目录的 .env、凭据、生产数据或本地日志。
- Codex：在 codex/sync-audit-fixes 中负责正式代码、复核和整合。两个工作树共享 Git 对象，不共享未提交修改。双方不要切换、重置或强推对方的分支。
- 每次交接提供分支、提交哈希、改动文件、测试结果、未解决问题。按 AGENTS.md 同步更新 PROJECT_STATUS；并行修改日志时由整合方保留双方记录。未经明确指示不要部署、连接生产库或调用外部 AI。

## 可直接派发的首个任务

只在 scripts/bt50-offset-change.test.ts 新增独立合成回放，复用 bt50-offset.ts。固定校时后令单侧延迟突变、缓慢变化、恢复，加入无变化及共同延迟对照。输出可配对覆盖率、超 3° 比例和最差角度误差，区分不可判定与准确；不得用真值做补偿。不要修改正式算法、阈值或已有测试。运行 node --import tsx --test scripts/bt50-offset-change.test.ts，更新交接记录并提交，返回哈希给用户。实机验证最后进行。

## 当前限制

实时页只评估最近至多 36 秒，整段历史以结束时复核为准。窗口外早期异常可能只在整段复核检出。固定时差仍无可靠硬件时间参考。正式测角六项已知失败必须保留，不以离线候选替代正式结果。
