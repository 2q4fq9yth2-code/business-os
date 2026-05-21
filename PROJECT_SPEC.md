# 三楼咖啡 (FU TIAN CAFE) — 数字化作战总纲

> **版本**: v1.0.0  
> **更新日期**: 2026-04-19  
> **状态**: 规划中 → 开发中  
> **技术宪法级别**: ★★★ 必须遵循

---

## 一、项目愿景与战略定位

### 1.1 产品目标
构建 **"三楼咖啡 All-in-One 数字化整合方案"** — 一套独立创业者的数字化生产流水线，让一家咖啡店可以用极低成本实现数字化运营。

### 1.2 核心价值主张

| 维度 | 传统方案 | 三楼咖啡方案 |
|------|----------|--------------|
| **开发成本** | SaaS月租¥2000+ | 一次性开发¥0-5000 |
| **数据主权** | 依赖平台 | 完全自持 |
| **运营效率** | 手动记账 | 自动化流水 |
| **扩展能力** | 受限于平台 | 完全自定义 |

### 1.3 目标用户画像

```
Primary User: 独立咖啡店老板 (一人全店)
Secondary User: 饮品研发人员
Tertiary User: 小型连锁店店长
```

---

## 二、系统架构全景图

### 2.1 技术架构

```
┌─────────────────────────────────────────────────────────────┐
│                      用户触达层                               │
├─────────────┬─────────────┬─────────────┬────────────────────┤
│  微信小程序  │   H5管理后台  │  iOS收银端   │   Chrome插件      │
│  (客户点单)  │  (运营管理)   │  (门店收银)  │  (配方实验室)     │
└──────┬──────┴──────┬──────┴──────┬──────┴─────────┬──────────┘
       │              │             │                │
       └──────────────┴─────────────┴────────────────┘
                              │
                    ┌─────────▼─────────┐
                    │     API Gateway     │
                    │   (Express + JWT)   │
                    │    localhost:8293   │
                    └─────────┬─────────┘
                              │
              ┌───────────────┼───────────────┐
              │               │               │
       ┌──────▼──────┐ ┌─────▼─────┐ ┌──────▼──────┐
       │   PostgreSQL │ │  Redis    │ │   文件存储   │
       │   (Prisma)   │ │ (缓存/会话) │ │  (本地备份)  │
       └──────────────┘ └───────────┘ └──────────────┘
```

### 2.2 技术栈选型

| 层级 | 技术选型 | 决策理由 |
|------|----------|----------|
| **前端-小程序** | React + Taro | 多端一致体验 |
| **前端-管理后台** | Vue3 + Vite | 快速开发 |
| **前端-收银端** | Swift (iOS) | 原生性能 |
| **后端-API** | Express + Prisma | 轻量 + 类型安全 |
| **数据库** | PostgreSQL | 关系型 + JSON支持 |
| **缓存** | Redis | 高性能会话 |
| **AI推理** | Ollama (本地) | 零成本、隐私安全 |
| **AI复杂逻辑** | OpenRouter (按需) | Claude 3.5按量付费 |
| **部署** | 本地服务器/Docker | 完全可控 |

### 2.3 开发环境

```bash
# AI 开发助手配置
编辑器: VS Code
AI插件: Continue (开源免费)
本地模型: Ollama + qwen2.5-coder (日常任务)
云端模型: OpenRouter + Claude 3.5 Sonnet (复杂架构)

# 开发端口约定
API服务:  8293
管理后台: 929
小程序:   3000 (H5预览)
收银端:    Native iOS
```

---

## 三、数据库 Schema (核心经营逻辑)

### 3.1 核心实体关系

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   Member     │     │    Order     │     │   Product    │
│   会员       │────<│    订单       │>────│   产品       │
├──────────────┤     ├──────────────┤     ├──────────────┤
│ id           │     │ id           │     │ id           │
│ phone        │     │ memberId     │     │ name         │
│ name         │     │ items[]      │     │ category     │
│ level        │     │ totalAmount  │     │ price        │
│ balance      │     │ status       │     │ costPrice    │
│ points       │     │ createdAt    │     │ isActive     │
│ birthday     │     │ type         │     │ image        │
└──────────────┘     └──────────────┘     └──────────────┘
                            │
                            │
              ┌─────────────┼─────────────┐
              │             │             │
       ┌──────▼──────┐ ┌────▼─────┐ ┌──────▼──────┐
       │ OrderItem    │ │Payment   │ │Inventory    │
       │ 订单明细     │ │ 支付记录  │ │  库存       │
       └──────────────┘ └──────────┘ └──────────────┘
```

### 3.2 核心数据表定义

```sql
-- =============================================
-- 会员管理
-- =============================================
CREATE TABLE members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone VARCHAR(20) UNIQUE NOT NULL,
    name VARCHAR(100),
    avatar_url VARCHAR(500),
    level VARCHAR(20) DEFAULT 'bronze', -- bronze/silver/gold/diamond
    balance DECIMAL(10,2) DEFAULT 0,
    points INT DEFAULT 0,
    birthday DATE,
    tags TEXT[], -- ['vip', 'employee', 'wholesaler']
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- =============================================
-- 产品管理
-- =============================================
CREATE TABLE products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    name_en VARCHAR(100),
    category VARCHAR(50) NOT NULL, -- coffee/light_food/lunch/dessert/tea
    subcategory VARCHAR(50), -- 手冲/特调/意式 等
    price DECIMAL(10,2) NOT NULL,
    cost_price DECIMAL(10,2), -- 成本价
    image_url VARCHAR(500),
    description TEXT,
    is_active BOOLEAN DEFAULT true,
    is_featured BOOLEAN DEFAULT false,
    sort_order INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
);

-- =============================================
-- 产品规格/定制选项
-- =============================================
CREATE TABLE product_variants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID REFERENCES products(id) ON DELETE CASCADE,
    name VARCHAR(100), -- 大杯/中杯/冷/热
    price_modifier DECIMAL(10,2) DEFAULT 0,
    is_default BOOLEAN DEFAULT false
);

CREATE TABLE product_addons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID REFERENCES products(id) ON DELETE CASCADE,
    name VARCHAR(100), -- 燕麦奶/加浓缩/加糖
    price DECIMAL(10,2) DEFAULT 0,
    cost_price DECIMAL(10,2) DEFAULT 0
);

-- =============================================
-- 订单管理
-- =============================================
CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_no VARCHAR(50) UNIQUE NOT NULL,
    member_id UUID REFERENCES members(id),
    type VARCHAR(20) DEFAULT 'retail', -- retail/corporate/wholesale
    status VARCHAR(20) DEFAULT 'pending', -- pending/confirmed/preparing/ready/completed/cancelled
    items JSONB NOT NULL, -- [{productId, variantId, addons[], quantity, price}]
    total_amount DECIMAL(10,2) NOT NULL,
    discount_amount DECIMAL(10,2) DEFAULT 0,
    actual_amount DECIMAL(10,2) NOT NULL,
    payment_method VARCHAR(20), -- wechat/alipay/cash/card/member_balance
    payment_status VARCHAR(20) DEFAULT 'unpaid',
    notes TEXT,
    pickup_time TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- =============================================
-- 库存管理
-- =============================================
CREATE TABLE inventory (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    category VARCHAR(50), -- 咖啡豆/牛奶/糖浆/耗材
    unit VARCHAR(20) NOT NULL, -- kg/L/个/箱
    current_stock DECIMAL(10,2) DEFAULT 0,
    min_stock DECIMAL(10,2) DEFAULT 0, -- 警戒线
    cost_price DECIMAL(10,2) DEFAULT 0,
    supplier VARCHAR(100),
    last_restock_at TIMESTAMP,
    updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE inventory_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    inventory_id UUID REFERENCES inventory(id),
    type VARCHAR(20) NOT NULL, -- purchase/consume/adjust/waste
    quantity DECIMAL(10,2) NOT NULL,
    order_id UUID REFERENCES orders(id), -- 关联订单消耗
    notes TEXT,
    created_at TIMESTAMP DEFAULT NOW()
);

-- =============================================
-- 配方管理 (Opening Method 核心)
-- =============================================
CREATE TABLE recipes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    category VARCHAR(50) NOT NULL, -- 咖啡/茶饮/鸡尾酒
    base_type VARCHAR(50), -- 冷萃/浓缩/茶基底
    cost_price DECIMAL(10,2) NOT NULL,
    selling_price DECIMAL(10,2) NOT NULL,
    gross_margin DECIMAL(5,2), -- 毛利率
    ingredients JSONB NOT NULL, -- [{inventoryId, quantity}]
    flavor_profile JSONB, -- {sweet: 3, bitter: 2, sour: 4, aroma: 5}
    description TEXT,
    is_draft BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT NOW()
);

-- =============================================
-- 财务报表
-- =============================================
CREATE TABLE daily_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_date DATE UNIQUE NOT NULL,
    total_orders INT DEFAULT 0,
    total_revenue DECIMAL(10,2) DEFAULT 0,
    total_cost DECIMAL(10,2) DEFAULT 0,
    gross_profit DECIMAL(10,2) DEFAULT 0,
    top_products JSONB, -- [{productId, count, revenue}]
    member_new_count INT DEFAULT 0,
    peak_hour JSONB, -- {hour: 14, orders: 25}
    notes TEXT,
    created_at TIMESTAMP DEFAULT NOW()
);

-- =============================================
-- 系统配置
-- =============================================
CREATE TABLE settings (
    key VARCHAR(100) PRIMARY KEY,
    value JSONB NOT NULL,
    description TEXT,
    updated_at TIMESTAMP DEFAULT NOW()
);
```

---

## 四、功能模块规划

### 4.1 C端 — 微信小程序

| 模块 | 功能点 | 优先级 |
|------|--------|--------|
| **首页** | 时间问候、天气推荐、老样子快捷键 | P0 |
| **点单** | 分类浏览、加购、定制选项 | P0 |
| **会员** | 余额、积分、优惠券、月卡 | P0 |
| **订单** | 订单追踪、历史订单、再下单 | P0 |
| **个人中心** | 咖啡日记、勋章、足迹分析 | P1 |
| **社交** | 咖啡故事、请客功能 | P2 |

### 4.2 管理端 — H5后台

| 模块 | 功能点 | 优先级 |
|------|--------|--------|
| **数据看板** | 今日营收、订单量、库存预警 | P0 |
| **订单管理** | 订单列表、状态变更、退款 | P0 |
| **会员管理** | 会员列表、标签、余额调整 | P0 |
| **产品管理** | 上架/下架、价格调整 | P0 |
| **库存管理** | 入库、出库、警戒线设置 | P1 |
| **配方实验室** | AI生成配方、成本计算 | P1 |
| **财务报表** | 日报、周报、月报导出 | P1 |
| **系统设置** | 店铺信息、打印配置 | P2 |

### 4.3 收银端 — iOS原生

| 模块 | 功能点 | 优先级 |
|------|--------|--------|
| **快速点单** | 扫码/搜索、一键加购 | P0 |
| **支付收款** | 微信/支付宝/现金/会员卡 | P0 |
| **订单展示** | 等待叫号、通知 | P0 |
| **班次交接** | 收银汇总、交班签字 | P1 |
| **日结打印** | 小票打印、日结单 | P1 |

### 4.4 配方实验室 — Chrome插件

| 模块 | 功能点 | 优先级 |
|------|--------|--------|
| **配方生成** | 基底+风味+场景+成本约束 | P0 |
| **配方库** | 收藏、分类、标签 | P0 |
| **灵感推荐** | 趋势分析、季节特辑 | P1 |
| **成本计算** | 原料成本、毛利率分析 | P0 |

---

## 五、经营防御体系

### 5.1 数据主权保障

```bash
# 每日自动备份脚本
#!/bin/bash
DATE=$(date +%Y%m%d)
BACKUP_DIR=~/business-os/backup

# PostgreSQL 备份
pg_dump -U postgres futian_cafe > $BACKUP_DIR/db_$DATE.sql

# 备份压缩
gzip $BACKUP_DIR/db_$DATE.sql

# 保留最近30天
find $BACKUP_DIR -name "*.sql.gz" -mtime +30 -delete

# 上传到本地NAS/移动硬盘 (可选)
# rsync -avz $BACKUP_DIR /Volumes/BACKUP/futian-cafe/
```

### 5.2 监控告警

```yaml
# UptimeRobot 监控配置
monitor:
  - name: "FU TIAN CAFE API"
    url: "http://你的公网IP:8293/health"
    interval: 5  # 分钟
    alerts:
      - email
      - telegram  # 可选
    
  - name: "管理后台"
    url: "http://你的域名:929"
    interval: 15
```

### 5.3 应急预案 — 手动记账模式

```typescript
// 降级开关
// src/config/emergency.ts
export const EMERGENCY_MODE = {
  enabled: process.env.EMERGENCY_MODE === 'true',
  
  // 当云端故障时自动切换
  autoSwitch: true,
  
  // 本地缓存配置
  localCache: {
    products: 'localStorage:products',
    members: 'localStorage:members', 
    orders: 'localStorage:orders',
  },
  
  // 故障时的经营策略
  strategy: {
    allowCashOnly: true,
    disableOnlinePayment: false,
    printOfflineReceipt: true,
  }
}
```

**触发条件**:
- API 连续 3 次请求超时
- 订单提交失败率 > 50%
- 监控告警触发

**降级流程**:
1. 前端检测到故障 → 弹窗提示"切换到离线模式"
2. 开启本地缓存读写
3. 小票打印机切换到离线模式
4. 故障恢复后自动同步数据

---

## 六、AI 协作范式

### 6.1 角色定义

```
┌─────────────────────────────────────────────────────────┐
│  June (导演/裁判)                                       │
│  - 制定 PROJECT_SPEC.md                                 │
│  - 审查代码质量                                         │
│  - 最终验收                                             │
├─────────────────────────────────────────────────────────┤
│  AI 助手 (执行官)                                      │
│  - 读取 @PROJECT_SPEC.md 获取上下文                     │
│  - 执行代码编写与修改                                   │
│  - 遵守编码规范                                         │
└─────────────────────────────────────────────────────────┘
```

### 6.2 协作流程

```
1. 需求提出 (June)
      │
      ▼
2. 架构师制定规范 (June → PROJECT_SPEC.md)
      │
      ▼
3. 执行官读取上下文 (@ 符号引用文档)
      │
      ▼
4. 代码编写 (AI)
      │
      ▼
5. 质检官审查 (June)
      │
      ├── 通过 → 合并到主分支
      │
      └── 不通过 → 返回步骤 3
```

### 6.3 Prompt 模板

```markdown
## @PROJECT_SPEC.md

请根据技术宪法中的数据库 Schema 和编码规范，
实现以下功能：

### 功能描述
[粘贴功能需求]

### 约束条件
- 必须使用 TypeScript
- API 遵循 RESTful 规范
- 数据库操作使用 Prisma ORM

### 验收标准
- [ ] 功能正常运行
- [ ] 单元测试通过
- [ ] 类型检查通过
```

---

## 七、项目里程碑

### Phase 1: 核心闭环 (MVP)
- [x] ~~小程序云开发版本~~ (历史版本)
- [x] ~~H5管理后台原型~~ (localhost:929)
- [x] ~~后端API原型~~ (localhost:8293)
- [ ] **Prisma 数据库初始化脚本** ← 当前
- [ ] iOS收银端开发

### Phase 2: 数据驱动
- [ ] 经营日报 Cron 自动生成
- [ ] 库存预警系统
- [ ] 财务报表导出

### Phase 3: 智能化
- [ ] AI配方生成接入
- [ ] 智能库存预测
- [ ] 客户画像分析

### Phase 4: 商业化
- [ ] 多店铺支持
- [ ] 移动端管理App
- [ ] SaaS化输出

---

## 八、当前任务

### 立即执行

根据本 PROJECT_SPEC.md 中定义的数据库 Schema，请生成：

1. **Prisma 数据库初始化脚本**
   - schema.prisma 文件
   - seed 初始数据脚本

2. **Express API 路由骨架**
   - /api/members
   - /api/products
   - /api/orders
   - /api/inventory

---

## 九、附录

### 9.1 端口使用规范

| 端口 | 服务 | 状态 |
|------|------|------|
| 8293 | API 服务 | 开发中 |
| 929 | 管理后台 | 待重启 |
| 3000 | 小程序H5预览 | 待整合 |

### 9.2 相关文档索引

| 文档 | 路径 | 说明 |
|------|------|------|
| 小程序分析 | workspace/3f-coffee-miniprogram-analysis_2026-04-17.md | 现有功能参考 |
| 项目总结 | workspace/FU-TIAN-CAFE-*.md | 各阶段交付物 |
| UI规范 | workspace/opening-method-ui-spec.md | Opening Method |

### 9.3 术语表

| 术语 | 定义 |
|------|------|
| 经营防御 | 确保业务在各种异常情况下都能持续运营的机制 |
| 数字化生产流水线 | 用最小成本实现最大数字化覆盖的开发模式 |
| 技术宪法 | 不可违背的项目规范文档 |

---

**本文件为三楼咖啡数字化系统的"技术宪法"**  
**所有代码开发必须遵循本文件的规范**  
**如有冲突，以本文件为准进行讨论**

---

*最后更新: 2026-04-19 by QClaw*
