# 三楼咖啡 AI 协作引擎 — 自动化方案

**日期**: 2026-04-19  
**目标**: 从手动流程一步到位到自动化  
**技术**: OpenClaw Subagent System + Node.js 调度层

---

## 一、核心架构

```
┌─────────────────────────────────────────────────────────────┐
│                     June (导演)                             │
│                                                             │
│   "帮我加一个员工打卡功能"                                  │
│                                                             │
└─────────────────────────┬───────────────────────────────────┘
                          │
                          ▼
┌─────────────────────────────────────────────────────────────┐
│                   Orchestrator (调度引擎)                    │
│                                                             │
│  1. 解析意图 → 分类任务                                     │
│  2. 创建任务 → 分配给对应 Agent                             │
│  3. 监控执行 → 处理交接                                     │
│  4. 验证结果 → 自动检查                                     │
│  5. 汇报结果 → 简洁输出                                     │
│                                                             │
└─────────────────────────┬───────────────────────────────────┘
                          │
         ┌────────────────┼────────────────┐
         │                │                │
         ▼                ▼                ▼
┌─────────────┐  ┌─────────────┐  ┌─────────────┐
│  Architect  │  │   Coder     │  │  Reviewer   │
│  架构师      │  │   编码员    │  │   质检员    │
│              │  │            │  │            │
│  子会话      │  │  子会话     │  │  子会话     │
└──────┬──────┘  └──────┬──────┘  └──────┬──────┘
       │                │                │
       │                │                │
       ▼                ▼                ▼
┌─────────────┐  ┌─────────────┐  ┌─────────────┐
│ 设计文档     │  │   代码      │  │  审查报告   │
│ (JSON)       │  │  (文件)     │  │   (JSON)    │
└──────┬──────┘  └──────┬──────┘  └──────┬──────┘
       │                │                │
       └────────────────┴────────────────┘
                         │
                         ▼
              ┌─────────────────────┐
              │   Validator (验证)  │
              │                     │
              │ • TypeScript 编译   │
              │ • 单元测试          │
              │ • Lint 检查         │
              │ • 实际运行测试      │
              └──────────┬──────────┘
                         │
                         ▼
              ┌─────────────────────┐
              │   Memory (记忆)    │
              │                     │
              │ • 任务历史         │
              │ • 成功模式         │
              │ • 失败教训         │
              │ • 上下文总结       │
              └─────────────────────┘
```

---

## 二、技术方案

### 2.1 技术选型

| 组件 | 技术 | 原因 |
|------|------|------|
| 调度层 | Node.js/TypeScript | 与项目统一 |
| Agent 调用 | OpenClaw sessions_spawn | 原生支持 |
| 上下文传递 | 共享文件 + JSON | 可靠、可追溯 |
| 任务队列 | 内存队列 | 单机够用 |
| 验证执行 | child_process | 调用 npm scripts |

### 2.2 目录结构

```
~/business-os/
├── engine/                    # 自动化引擎
│   ├── index.ts              # 入口文件
│   ├── Orchestrator.ts       # 调度核心
│   ├── agents/
│   │   ├── Agent.ts          # Agent 基类
│   │   ├── Architect.ts       # 架构师 Agent
│   │   ├── Coder.ts          # 编码员 Agent
│   │   └── Reviewer.ts       # 质检员 Agent
│   ├── services/
│   │   ├── TaskManager.ts     # 任务管理
│   │   ├── Memory.ts         # 记忆系统
│   │   ├── Validator.ts      # 自动验证
│   │   └── Handoff.ts        # 交接管理
│   ├── config/
│   │   └── agents.ts         # Agent 配置
│   ├── types/
│   │   └── index.ts          # 类型定义
│   └── templates/
│       ├── task-template.ts   # 任务模板
│       ├── handoff-template.ts # 交接模板
│       └── report-template.ts  # 报告模板
├── tasks/                    # 任务目录
│   ├── active/               # 正在执行
│   ├── completed/            # 已完成
│   └── failed/               # 失败
├── memory/                   # 记忆目录
│   ├── daily/                # 每日摘要
│   ├── patterns/             # 成功/失败模式
│   └── metrics/              # 指标数据
└── .continue/
    └── config.json           # Continue 配置
```

---

## 三、核心组件

### 3.1 Orchestrator (调度核心)

```typescript
class Orchestrator {
  // 主流程
  async run(userMessage: string): Promise<TaskResult> {
    // 1. 解析意图
    const task = await this.parseIntent(userMessage)
    
    // 2. 选择 Agent
    const agent = this.selectAgent(task)
    
    // 3. 执行任务
    const result = await this.execute(agent, task)
    
    // 4. 验证结果
    const verified = await this.validate(result)
    
    // 5. 存储记忆
    await this.storeMemory(task, result, verified)
    
    // 6. 汇报结果
    return this.report(verified)
  }
}
```

### 3.2 Agent 基类

```typescript
abstract class Agent {
  name: string
  model: 'qwen' | 'claude'
  prompt: string
  
  async execute(task: Task): Promise<AgentResult> {
    // 1. 加载上下文
    const context = await this.loadContext(task)
    
    // 2. 构建 Prompt
    const fullPrompt = this.buildPrompt(task, context)
    
    // 3. 调用子会话
    const result = await this.callAgent(fullPrompt)
    
    // 4. 解析输出
    return this.parseOutput(result)
  }
  
  abstract execute(task: Task): Promise<AgentResult>
}
```

### 3.3 交接管理 (Handoff)

```typescript
class HandoffManager {
  // 架构师 → 编码员
  async architectToCoder(designDoc: DesignDoc): Promise<HandoffDoc> {
    return {
      task_id: designDoc.task_id,
      phase: 'implementation',
      from: 'Architect',
      to: 'Coder',
      design_summary: designDoc.summary,
      schema_changes: designDoc.schema_changes,
      api_contract: designDoc.api_contract,
      acceptance_criteria: designDoc.acceptance_criteria,
      files_to_create: designDoc.files,
      files_to_modify: designDoc.modifications,
      risks: designDoc.risks,
      timestamp: new Date().toISOString()
    }
  }
  
  // 编码员 → 质检员
  async coderToReviewer(codeResult: CodeResult): Promise<HandoffDoc> {
    return {
      task_id: codeResult.task_id,
      phase: 'review',
      from: 'Coder',
      to: 'Reviewer',
      files_changed: codeResult.files,
      tests_written: codeResult.tests,
      self_review: codeResult.self_review,
      timestamp: new Date().toISOString()
    }
  }
}
```

---

## 四、工作流定义

### 4.1 新功能开发流程

```
用户: "我要添加员工打卡功能"

Orchestrator:
  │
  ├─→ [1] Architect Agent
  │     │
  │     ├─ 读取 PROJECT_SPEC.md
  │     ├─ 读取数据库 Schema
  │     ├─ 设计数据库变更
  │     ├─ 设计 API 接口
  │     ├─ 列出实现步骤
  │     └─ 输出: design-{task_id}.json
  │           {
  │             "task_id": "TASK-20260419-001",
  │             "schema_changes": [...],
  │             "api_design": [...],
  │             "implementation_steps": [...],
  │             "acceptance_criteria": [...]
  │           }
  │
  ├─→ [2] Coder Agent (接收 design-{task_id}.json)
  │     │
  │     ├─ 读取设计文档
  │     ├─ 创建/修改代码文件
  │     ├─ 编写单元测试
  │     ├─ 自检清单检查
  │     └─ 输出: code-{task_id}.json
  │           {
  │             "task_id": "...",
  │             "files_created": [...],
  │             "files_modified": [...],
  │             "tests_written": [...],
  │             "self_review": {...}
  │           }
  │
  ├─→ [3] Reviewer Agent (接收 code-{task_id}.json)
  │     │
  │     ├─ 审查代码
  │     ├─ 安全审计
  │     ├─ 性能检查
  │     └─ 输出: review-{task_id}.json
  │           {
  │             "task_id": "...",
  │             "issues": [...],
  │             "severity": "low/medium/high",
  │             "recommendations": [...]
  │           }
  │
  ├─→ [4] Validator (接收所有输出)
  │     │
  │     ├─ TypeScript 编译检查
  │     ├─ 运行单元测试
  │     ├─ Lint 检查
  │     └─ 输出: validation-{task_id}.json
  │
  └─→ [5] 汇总报告 → 用户
```

### 4.2 快速修改流程

```
用户: "帮我把会员手机号改成可选的"

Orchestrator:
  │
  ├─→ [1] Coder Agent (跳过架构师)
  │     │
  │     ├─ 直接修改代码
  │     └─ 输出: code-{task_id}.json
  │
  ├─→ [2] Validator
  │     │
  │     └─ 自动验证
  │
  └─→ [3] 汇总报告 → 用户
```

### 4.3 Bug 修复流程

```
用户: "订单状态更新接口报错了"

Orchestrator:
  │
  ├─→ [1] Coder Agent (定位 + 修复)
  │     │
  │     ├─ 读取相关代码
  │     ├─ 定位问题
  │     ├─ 修复 Bug
  │     └─ 验证修复
  │
  ├─→ [2] Reviewer Agent (审查修复)
  │     │
  │     └─ 确认修复完整性
  │
  └─→ [3] 汇总报告 → 用户
```

---

## 五、记忆系统

### 5.1 任务记忆

```typescript
// 每次任务完成后存储
interface TaskMemory {
  task_id: string
  task_type: 'feature' | 'fix' | 'refactor'
  summary: string
  duration: number  // 毫秒
  agents_used: string[]
  issues_count: number
  issues_severity: 'low' | 'medium' | 'high'
  revision_needed: boolean
  timestamp: string
}
```

### 5.2 模式记忆

```typescript
// 成功的模式
interface SuccessPattern {
  pattern: string           // 什么类型的任务
  effective_prompt: string // 有效的 Prompt
  agent_sequence: string[]  // 有效的 Agent 序列
  success_rate: number
}

// 失败的模式
interface FailurePattern {
  pattern: string
  failure_reason: string
  occurrence_count: number
  last_occurrence: string
}
```

### 5.3 上下文总结

```typescript
// 定期总结当前项目的上下文
interface ContextSummary {
  project_state: string      // 当前项目状态
  recent_changes: string[]   // 最近变更
  pending_issues: string[]   // 待处理问题
  common_patterns: string[]  // 常见模式
  recommendations: string[]  // 建议
  last_updated: string
}
```

---

## 六、验证系统

### 6.1 自动化验证清单

```typescript
const VALIDATION_STEPS = [
  {
    name: 'TypeScript 编译',
    command: 'npx tsc --noEmit',
    timeout: 60000,
    critical: true
  },
  {
    name: 'ESLint 检查',
    command: 'npm run lint',
    timeout: 30000,
    critical: false
  },
  {
    name: '单元测试',
    command: 'npm run test',
    timeout: 120000,
    critical: true
  },
  {
    name: 'API 测试',
    command: 'npm run test:api',
    timeout: 120000,
    critical: false
  },
  {
    name: '实际运行测试',
    command: 'npm run smoke-test',
    timeout: 60000,
    critical: true
  }
]
```

### 6.2 验证报告

```typescript
interface ValidationReport {
  task_id: string
  timestamp: string
  results: {
    step: string
    passed: boolean
    duration: number
    output: string
    error?: string
  }[]
  overall: 'passed' | 'failed' | 'partial'
  blockers: string[]  // 必须修复的问题
  warnings: string[] // 建议修复的问题
}
```

---

## 七、CLI 接口

### 7.1 命令设计

```bash
# 启动引擎
cd ~/business-os
npx ts-node engine/index.ts start

# 提交任务
npx ts-node engine/index.ts submit "我要添加员工打卡功能"

# 查看任务状态
npx ts-node engine/index.ts status TASK-20260419-001

# 查看任务列表
npx ts-node engine/index.ts list

# 手动触发验证
npx ts-node engine/index.ts validate TASK-20260419-001

# 查看记忆/上下文
npx ts-node engine/index.ts memory summary

# 监听模式（持续运行）
npx ts-node engine/index.ts watch
```

### 7.2 交互式模式

```bash
$ npx ts-node engine/index.ts interactive

🤖 三楼咖啡 AI 协作引擎

当前项目: ~/business-os
活跃任务: 2
内存使用: 45%

> 你: 添加员工打卡功能

[1/4] 架构师分析中...  ✅ 完成 (23s)
[2/4] 编码员实现中...  ✅ 完成 (45s)
[3/4] 质检员审查中... ✅ 完成 (18s)
[4/4] 验证检查中...    ✅ 完成 (12s)

✅ 任务完成！

📊 报告:
├── 任务ID: TASK-20260419-001
├── 类型: 新功能
├── 耗时: 98秒
├── 代码: 4 文件修改
├── 问题: 1 个中等问题 (已处理)
└── 状态: ✅ 通过验证

[输入下一条指令，或 Ctrl+C 退出]
```

---

## 八、执行计划

### Phase 1: 核心框架 (2-3小时)

```
完成:
□ Task 类型定义
□ Agent 基类
□ 简单的 Orchestrator
□ 基础配置文件
```

### Phase 2: 单 Agent 执行 (2小时)

```
完成:
□ Architect Agent
□ 与 PROJECT_SPEC.md 集成
□ 输出标准化交接文档
```

### Phase 3: 多 Agent 协作 (3小时)

```
完成:
□ Coder Agent
□ Reviewer Agent
□ HandoffManager
□ 任务状态跟踪
```

### Phase 4: 验证系统 (2小时)

```
完成:
□ Validator 实现
□ 自动化验证清单
□ 验证报告
```

### Phase 5: 记忆系统 (2小时)

```
完成:
□ Memory 服务
□ 任务历史存储
□ 成功/失败模式记录
□ 上下文总结
```

### Phase 6: CLI 与集成 (2小时)

```
完成:
□ 命令行接口
□ 与 VS Code 集成
□ 日志与监控
```

---

## 九、总工作量估算

| Phase | 内容 | 时间 |
|-------|------|------|
| 1 | 核心框架 | 2-3h |
| 2 | 单 Agent | 2h |
| 3 | 多 Agent 协作 | 3h |
| 4 | 验证系统 | 2h |
| 5 | 记忆系统 | 2h |
| 6 | CLI 集成 | 2h |
| **总计** | | **13-14h** |

---

## 十、风险与对策

| 风险 | 影响 | 对策 |
|------|------|------|
| Agent 输出格式不稳定 | 交接失败 | 添加输出解析容错 |
| Token 超出限制 | 任务中断 | 自动压缩上下文 |
| 验证失败率高 | 流程卡住 | 允许人工跳过验证 |
| 子会话超时 | 任务挂起 | 添加超时重试机制 |
| 上下文丢失 | 重复工作 | 强制保存中间状态到文件 |

---

## 十一、成功标准

```
✅ 可以自动执行完整流程
✅ Agent 之间可以正确交接
✅ 验证系统可以自动发现问题
✅ 记忆系统可以记住上下文
✅ CLI 可以简洁输出结果
```

---

*设计方案: 2026-04-19 by QClaw*
