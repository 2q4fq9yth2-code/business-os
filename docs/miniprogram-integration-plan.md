# 三楼咖啡小程序 × BusinessOS API 对接方案

> 生成时间：2026-05-14  
> 小程序路径：~/文件归档/代码项目/third-floor-coffee-unified 修改版 5  
> BusinessOS API：localhost:8293

---

## 一、当前架构分析

### 1.1 小程序数据源现状

小程序目前采用 **三级降级策略**（优先级从高到低）：

| 优先级 | 数据源 | 路径/方式 |
|--------|--------|-----------|
| P0（首选） | 云函数 | `wx.cloud.callFunction`（orders / getProducts / users 等） |
| P1（备选） | 云托管 Express API | `wx.cloud.callContainer` → `services/api.js` → `utils/cloudrun.js` |
| P2（兜底） | 本地 Mock | `utils/cart.js` + 硬编码 fallback 数据 |

**关键发现：**
- `services/api.js` 已经定义了 product / order / member / cart 四个服务的 API 调用，但 cart 服务在 BusinessOS 中**尚未实现**
- `utils/cloudrun.js` 已封装 `wx.cloud.callContainer`，云托管环境 ID 为 `prod-d8gl39t9379c14371`，服务名为 `express-z2ap`
- 购物车目前完全依赖本地 Storage（`utils/cart.js`），**没有云端同步**
- 会员服务 `services/memberService.js` 目前只调用云函数，未接入 `services/api.js` 中的 member 接口

### 1.2 BusinessOS API 现状（localhost:8293）

已实现端点：

| 方法 | 路径 | 说明 | 状态 |
|------|------|------|------|
| GET | `/api/products` | 产品列表（含 variants/addons） | ✅ 可用 |
| GET | `/api/products/:id` | 单个产品详情 | ✅ 推测可用 |
| GET | `/api/products/categories` | 分类列表 | ✅ 推测可用 |
| GET | `/api/orders` | 订单列表 | ✅ 可用 |
| GET | `/api/orders/:id` | 订单详情 | ✅ 推测可用 |
| POST | `/api/orders` | 创建订单 | ✅ 可用 |
| GET | `/api/members` | 会员列表 | ✅ 可用 |
| GET | `/api/members/:id` | 会员详情 | ✅ 推测可用 |
| POST | `/api/members` | 创建会员 | ✅ 推测可用 |
| PUT | `/api/members/:id` | 更新会员 | ✅ 推测可用 |
| POST | `/api/members/:id/balance` | 余额调整 | ✅ 推测可用 |
| GET | `/api/reports/daily?date=YYYY-MM-DD` | 日报 | ✅ 可用 |

**缺失端点（小程序需要但 API 暂无）：**

| 端点 | 用途 | 优先级 |
|------|------|--------|
| `GET /api/categories` | 商品分类独立接口 | P1 |
| `GET /api/members/openid/:openid` | 通过 openid 查会员 | P0 |
| `GET /api/cart?openid=xxx` | 购物车查询（云端） | P1 |
| `POST /api/cart/add` | 加入购物车（云端） | P1 |
| `PUT /api/cart/update` | 更新购物车（云端） | P1 |
| `POST /api/cart/clear` | 清空购物车（云端） | P1 |
| `POST /api/orders/:id/cancel` | 取消订单 | P0 |
| `POST /api/orders/:id/pay-callback` | 支付回调 | P0 |
| `GET /api/members/:id/points-history` | 积分历史 | P2 |
| `GET /api/inventory/alerts` | 库存预警 | P1 |

### 1.3 数据格式差异分析

**产品数据（API → 小程序）：**

```json
// BusinessOS API 返回（已验证）
{
  "id": "prod_001",
  "name": "美式咖啡",
  "price": "2800",      // ⚠️ 字符串，单位是"分"
  "costPrice": "600",
  "category": "coffee",
  "isActive": true,
  "variants": [],
  "addons": []
}

// 小程序内部期望（menu.js normalizeProducts）
{
  "id": "prod_001",
  "name": "美式咖啡",
  "price": 2800,        // ⚠️ 数字，单位是"分"
  "priceYuan": "28.00", // 显示用（WXS 计算）
  "category": "coffee",
  "image": "☕"          // emoji 作为 image 字段
}
```

**差异点：**
1. API 返回 `price` 是**字符串**，`menu.js` 里按**数字**处理 → 需要 `parseInt(p.price)`
2. API 没有返回 `image` 字段 → 小程序用 emoji 映射或默认图兜底
3. `variants` / `addons` 结构需要验证是否匹配小程序的规格选择组件

**订单数据（API → 小程序）：**

```json
// BusinessOS API 返回（已验证）
{
  "id": "eeea3d91-...",
  "orderNo": "FT20260514A7GH2C",
  "totalAmount": "8300",     // ⚠️ 字符串，单位"分"
  "status": "completed",
  "paymentStatus": "paid",
  "member": { "id": "mem_003", "name": "王五" },
  "items": [{ "productName": "芒果冰沙", "quantity": 1, "unitPrice": "2800" }]
}

// 小程序 myorders.js 期望
{
  "id": "...",
  "orderNo": "...",
  "totalAmount": 8300,      // ⚠️ 数字，单位"分"
  "status": "completed",
  "total": "83.00"          // 显示用，在 JS 里除以 100
}
```

**差异点：**
1. `totalAmount` 是字符串 → 需要隐式类型转换或显式 `parseInt`
2. `myorders.js` 里用了 `order.totalAmount / 100` → 字符串除法在 JS 里可行，但建议统一转数字
3. `paymentStatus` 字段小程序部分页面会读取，需要确认映射关系

---

## 二、需要改造的文件列表

### 2.1 高优先级（P0 — 功能可用）

| 文件路径 | 改造内容 | 说明 |
|----------|----------|------|
| `services/api.js` | 验证所有已定义接口与 BusinessOS 实际路由匹配 | 目前是框架代码，需要对照实际 API |
| `services/orderService.js` | 将云函数调用改为直接调用 `services/api.js` | 目前云函数优先，需切换 |
| `services/memberService.js` | 同上，接入 API 版 member 服务 | 目前只走云函数 |
| `pages/menu/menu.js` | 验证 `normalizeProducts` 能正确处理 API 返回格式（price 字符串转数字） | 已部分实现 fallback，需完善 |
| `pages/checkout/checkout.js` | 提交订单改为调用 BusinessOS API，处理返回格式 | 目前 `orderService.createOrder` 有云函数/fallback 双路径 |
| `pages/myorders/myorders.js` | 订单列表/详情改为 API 数据源，处理字符串 price | 已部分实现，需完善 |
| `app.js` | 移除或可选保留云开发初始化（如果完全切到 API） | 取决于是否完全废弃云函数 |

### 2.2 中优先级（P1 — 体验完善）

| 文件路径 | 改造内容 | 说明 |
|----------|----------|------|
| `services/couponService.js` | 优惠券数据源切换到 API（需新增 `/api/coupons` 端点） | 目前依赖云函数 |
| `utils/cart.js` | 购物车支持云端同步（需 BusinessOS 实现 cart 相关端点） | 目前纯本地 Storage |
| `pages/cart/cart.js` | 接入云端购物车服务 | 目前 `utils.cart.getCart()` 是本地 |
| `pages/index/index.js` | 首页推荐商品改从 API 加载 | 目前部分硬编码 |
| `cloudfunctions/` 相关函数 | 逐步废弃，或改为 API 的异步补充（如打印/库存扣减） | 云函数目前负责打印、库存等副作用 |

### 2.3 低优先级（P2 — 长期优化）

| 文件路径 | 改造内容 |
|----------|----------|
| `pages/blindbox/` | 盲盒咖啡数据切换 |
| `pages/group/` | 团购功能切换 |
| `pages/pos/` | POS 收银端切换 |
| `pages/admin/` | 管理后台切换（目前硬编码 Mock 最多） |
| `utils/cloudrun.js` | 如果云托管不再需要，可移除 |

---

## 三、API 映射表（小程序功能 → BusinessOS 端点）

| 小程序功能 | 当前数据源 | 目标 API 端点 | 状态 |
|-----------|-----------|--------------|------|
| 菜单列表 | 云函数 → API → Mock | `GET /api/products` | ✅ 已有，需格式适配 |
| 商品详情 | 云函数 → API | `GET /api/products/:id` | ✅ 推测可用 |
| 分类列表 | 从产品提取 → API | `GET /api/products/categories` | ✅ 推测可用 |
| 加入购物车 | 本地 Storage | `POST /api/cart/add` | ❌ 需新增 |
| 购物车列表 | 本地 Storage | `GET /api/cart?openid=:openid` | ❌ 需新增 |
| 提交订单 | 云函数 → API | `POST /api/orders` | ✅ 已有 |
| 订单列表 | 云函数 → API | `GET /api/orders` | ✅ 已有 |
| 订单详情 | 云函数 → API | `GET /api/orders/:id` | ✅ 推测可用 |
| 取消订单 | 云函数 | `POST /api/orders/:id/cancel` | ❌ 需新增 |
| 会员信息 | 云函数 | `GET /api/members/openid/:openid` | ❌ 需新增 |
| 会员充值 | 云函数 | `POST /api/members/:id/balance` | ✅ 推测可用 |
| 每日报表 | 未实现 | `GET /api/reports/daily?date=:date` | ✅ 已有 |
| 库存预警 | 云函数 | `GET /api/inventory/alerts` | ❌ 需新增 |

---

## 四、用户认证方案（会员登录/识别）

### 当前方案（云开发）
- `wx.cloud.callFunction` 内通过 `cloud.getWXContext().OPENID` 获取用户 openid
- 云函数用 openid 查/创建会员记录

### 目标方案（BusinessOS API）

**推荐方案：openid 作为会员唯一标识**

```
小程序端:
  1. 调用云函数 getOpenId 或 wx.login + 后端 code2Session 获取 openid
  2. 将 openid 存储在本地 Storage 和 globalData
  3. 所有 API 请求携带 openid（放在 header 或 query 参数）

BusinessOS 端:
  1. GET /api/members/openid/:openid → 查会员
  2. 若不存在 → 自动创建（在 POST /api/orders 时隐式创建，或专门的注册接口）
  3. 返回会员 UUID（BusinessOS 内部 ID），后续请求用 UUID
```

**实施步骤：**
1. BusinessOS 新增 `GET /api/members/openid/:openid` 端点
2. 小程序 `app.js` 启动时获取 openid 并缓存
3. `services/api.js` 的所有请求自动附加 `openid` 参数
4. 订单创建时关联 `memberId`（通过 openid 查到的 UUID）

---

## 五、分阶段实施计划

### Phase 0（基础设施）— 预估 1-2 天

- [ ] BusinessOS 新增缺失端点（`/api/members/openid/:openid`、`/api/orders/:id/cancel`、`/api/cart/*`）
- [ ] 验证已有端点的实际返回格式（用 curl 逐个测试）
- [ ] 确认价格字段类型一致性（API 返回数字而非字符串）
- [ ] 小程序端新增 `utils/apiAdapter.js`（统一处理格式转换：分→元、字符串→数字）

### Phase 1（核心交易链路）— 预估 3-5 天

- [ ] 菜单页：`pages/menu/menu.js` 切换为 API 数据源，验证格式适配
- [ ] 购物车：实现云端购物车或暂保持本地（Phase 1 可暂缓）
- [ ] 结算页：`pages/checkout/checkout.js` 提交订单改调 API
- [ ] 订单列表：`pages/myorders/myorders.js` 切换为 API 数据源
- [ ] 订单详情：切换为 API 数据源
- [ ] 会员信息：接入 `services/api.js` 的 member 服务

### Phase 2（会员/营销）— 预估 2-3 天

- [ ] 优惠券：`services/couponService.js` 切换为 API（需新增 `/api/coupons`）
- [ ] 积分系统：接入 API 版积分查询/变动接口
- [ ] 会员等级/余额：在个人中心页面切换为 API

### Phase 3（管理后台/报表）— 预估 2-3 天

- [ ] 日报：`GET /api/reports/daily` 接入首页或管理页
- [ ] 库存预警：新增端点并接入
- [ ] 管理后台页面逐步去 Mock

### Phase 4（清理/优化）— 预估 1-2 天

- [ ] 移除废弃的云函数调用代码
- [ ] 统一错误处理和加载状态
- [ ] 性能优化（缓存策略、分页）
- [ ] 文档更新

---

## 六、风险点和注意事项

### 6.1 数据格式风险

- **价格字段类型**：API 返回 `price: "2800"`（字符串），小程序期望数字 → 可能导致计算错误
  - **建议**：BusinessOS 统一返回数字类型；小程序端加 `parseInt` 防御
- **日期格式**：API 返回 ISO 字符串，小程序 `myorders.js` 用 `new Date(ts)` 解析 → 需确认 `createdAt` 字段名一致

### 6.2 认证/安全问题

- openid 在当前架构中通过云函数获取，直接调 API 时需要**自行获取 openid**（wx.login + 后端 code2Session）
- API 当前**没有鉴权层**（localhost 直接访问） → 部署到生产环境必须加 API Key 或 JWT 鉴权
- 小程序 `wx.cloud.callContainer` 自带云托管鉴权，切换到直连 API 会失去这层保护

### 6.3 购物车同步问题

- 当前购物车纯本地，**未登录用户无法跨设备同步**
- 实现云端购物车需要：
  1. BusinessOS 新增 cart 相关端点
  2. 小程序端处理本地/云端合并逻辑（如用户登录后合并本地购物车）
  3. 考虑离线场景的降级方案

### 6.4 云函数副作用

目前云函数不仅读写数据库，还负责：
- **飞鹅打印机调用**（`cloudfunctions/orders` 内调用打印 API）
- **库存扣减**（`cloudfunctions/deductInventory`）
- **订阅消息通知**（`cloudfunctions/notifications`）

切换到 API 后，这些副作用需要：
- 在 BusinessOS API 的订单创建/支付回调里同步调用打印/库存接口
- 或保留云函数作为 Webhook 消费者（API 发起 HTTP 回调到云函数 URL）

### 6.5 小程序 HTTP 请求限制

- 小程序 **不支持** 直接 `fetch` 或 `XMLHttpRequest` 访问任意 HTTP 地址
- 必须用 `wx.cloud.callContainer`（云托管）或 `wx.request`（需配置域名白名单）
- 当前 `utils/cloudrun.js` 用的是 `wx.cloud.callContainer` → 要求 BusinessOS 部署到云托管
- 如果 BusinessOS 是本地服务（localhost:8293），**小程序真机无法访问** → 需要云托管部署或开发环境用模拟器

### 6.6 回滚策略

- 保持三级降级策略：**API 优先 → 云函数备选 → 本地 Mock 兜底**
- 每个页面切换后保留云函数 fallback 代码（注释掉但保留），便于快速回滚
- 用 feature flag 控制数据源切换（如 `app.globalData.useApiFirst = true`）

---

## 七、总结

| 维度 | 现状 | 目标 |
|------|------|------|
| 产品列表 | 云函数优先 | API 优先 |
| 订单创建 | 云函数优先 | API 优先 |
| 会员查询 | 云函数 | API（需新增 openid 端点） |
| 购物车 | 本地 Storage | 本地优先，可选云端同步 |
| 认证 | 云函数隐式 openid | 小程序获取 openid + API 传递 |
| 打印/库存 | 云函数负责 | API 负责（需集成副作用） |

**最关键路径**：先完善 BusinessOS 缺失端点（特别是 openid 查询和订单取消），再逐步将小程序页面切换到 API 数据源，保留云函数作为降级兜底。
