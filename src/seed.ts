// =============================================
// BusinessOS Seed Data
// =============================================
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

function randomInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

function randomDate(dayStart: Date, dayEnd: Date): Date {
  return new Date(dayStart.getTime() + Math.random() * (dayEnd.getTime() - dayStart.getTime()))
}

async function main() {
  console.log('🌱 开始seed数据...')

  // 清理
  await prisma.orderItemAddon.deleteMany()
  await prisma.orderItem.deleteMany()
  await prisma.payment.deleteMany()
  await prisma.inventoryLog.deleteMany()
  await prisma.productBOM.deleteMany()
  await prisma.order.deleteMany()
  await prisma.memberCoupon.deleteMany()
  await prisma.couponUsage.deleteMany()
  await prisma.recharge.deleteMany()
  await prisma.transaction.deleteMany()
  await prisma.coupon.deleteMany()
  await prisma.productAddon.deleteMany()
  await prisma.productVariant.deleteMany()
  await prisma.product.deleteMany()
  await prisma.member.deleteMany()
  await prisma.inventory.deleteMany()
  await prisma.dailyReport.deleteMany()
  await prisma.settings.deleteMany()

  // ---- Products ----
  const products = [
    { id: 'prod_001', name: '美式咖啡', category: 'coffee', price: 2800, costPrice: 600 },
    { id: 'prod_002', name: '拿铁', category: 'coffee', price: 3200, costPrice: 1000 },
    { id: 'prod_003', name: '生椰拿铁', category: 'coffee', price: 3500, costPrice: 1100 },
    { id: 'prod_004', name: '卡布奇诺', category: 'coffee', price: 3000, costPrice: 1000 },
    { id: 'prod_005', name: '芒果冰沙', category: 'smoothie', price: 2800, costPrice: 500 },
    { id: 'prod_006', name: '桂花乌龙茶', category: 'tea', price: 2500, costPrice: 400 },
    { id: 'prod_007', name: '提拉米苏', category: 'dessert', price: 3200, costPrice: 800 },
    { id: 'prod_008', name: '牛肉三明治', category: 'lunch', price: 3500, costPrice: 1200 },
  ]

  for (const p of products) {
    await prisma.product.create({
      data: {
        id: p.id,
        name: p.name,
        nameEn: p.name,
        category: p.category,
        price: p.price,
        costPrice: p.costPrice,
        description: `${p.name} - 三楼咖啡招牌`,
        isActive: true,
        sortOrder: products.indexOf(p),
      }
    })
  }
  console.log('✅ 产品: 8个')

  // ---- Members ----
  const memberIds: string[] = []
  const members = [
    { id: 'mem_001', name: '张三', phone: '13800138001', level: 'gold', balance: 50000, points: 3200, tags: '["vip"]' },
    { id: 'mem_002', name: '李四', phone: '13800138002', level: 'silver', balance: 10000, points: 800, tags: '[]' },
    { id: 'mem_003', name: '王五', phone: '13800138003', level: 'bronze', balance: 0, points: 0, tags: '["trial"]' },
  ]

  for (const m of members) {
    await prisma.member.create({ data: m })
    memberIds.push(m.id)
  }
  console.log('✅ 会员: 3个')

  // ---- Inventory ----
  const inventoryItems = [
    { id: 'inv_001', name: '咖啡豆', category: 'coffee_bean', currentStock: 5.5, minStock: 2, unit: 'kg', supplier: '云南咖啡庄园' },
    { id: 'inv_002', name: '全脂牛奶', category: 'milk', currentStock: 30, minStock: 20, unit: 'L', supplier: '光明乳业' },
    { id: 'inv_003', name: '燕麦奶', category: 'milk', currentStock: 15, minStock: 10, unit: 'L', supplier: 'OATLY' },
    { id: 'inv_004', name: '椰浆', category: 'syrup', currentStock: 8, minStock: 5, unit: 'L', supplier: '椰树牌' },
    { id: 'inv_005', name: '一次性杯子', category: 'packaging', currentStock: 500, minStock: 200, unit: '个', supplier: '淘宝包装店' },
    { id: 'inv_006', name: '三明治面包', category: 'other', currentStock: 40, minStock: 20, unit: '片', supplier: '本地烘焙坊' },
  ]

  for (const inv of inventoryItems) {
    await prisma.inventory.create({ data: inv })
  }
  console.log('✅ 库存: 6项')

  // ---- BOM ----
  const bomData = [
    { productId: 'prod_001', inventoryId: 'inv_001', quantity: 0.018, unit: 'kg' },   // 美式: 咖啡豆18g
    { productId: 'prod_002', inventoryId: 'inv_001', quantity: 0.018, unit: 'kg' },   // 拿铁: 咖啡豆18g
    { productId: 'prod_002', inventoryId: 'inv_002', quantity: 0.25, unit: 'L' },     // 拿铁: 牛奶250ml
    { productId: 'prod_003', inventoryId: 'inv_001', quantity: 0.018, unit: 'kg' },   // 生椰拿铁: 咖啡豆18g
    { productId: 'prod_003', inventoryId: 'inv_004', quantity: 0.2, unit: 'L' },      // 生椰拿铁: 椰浆200ml
    { productId: 'prod_004', inventoryId: 'inv_001', quantity: 0.018, unit: 'kg' },   // 卡布奇诺: 咖啡豆18g
    { productId: 'prod_004', inventoryId: 'inv_002', quantity: 0.2, unit: 'L' },      // 卡布奇诺: 牛奶200ml
    { productId: 'prod_005', inventoryId: 'inv_002', quantity: 0.15, unit: 'L' },     // 芒果冰沙: 牛奶150ml
    { productId: 'prod_007', inventoryId: 'inv_002', quantity: 0.05, unit: 'L' },     // 提拉米苏: 牛奶50ml
    { productId: 'prod_008', inventoryId: 'inv_006', quantity: 2, unit: '片' },       // 牛肉三明治: 面包2片
  ]

  for (const bom of bomData) {
    await prisma.productBOM.create({ data: bom })
  }
  console.log('✅ BOM: 10条')

  // ---- Orders (5 days, 10-15 per day) ----
  // 畅销权重: 美式3x, 拿铁4x, 生椰拿铁2x, 卡布奇诺1x, 芒果冰沙2x, 桂花乌龙1x, 提拉米苏1x, 牛肉三明治1x
  const weightedProducts = [
    'prod_002', 'prod_002', 'prod_002', 'prod_002',
    'prod_001', 'prod_001', 'prod_001',
    'prod_003', 'prod_003',
    'prod_004',
    'prod_005', 'prod_005',
    'prod_006',
    'prod_007',
    'prod_008',
  ]

  const productCostMap: Record<string, number> = {
    prod_001: 600, prod_002: 1000, prod_003: 1100, prod_004: 1000,
    prod_005: 500, prod_006: 400, prod_007: 800, prod_008: 1200,
  }
  const productPriceMap: Record<string, number> = {
    prod_001: 2800, prod_002: 3200, prod_003: 3500, prod_004: 3000,
    prod_005: 2800, prod_006: 2500, prod_007: 3200, prod_008: 3500,
  }

  let totalOrders = 0

  for (let day = 0; day < 5; day++) {
    const date = new Date('2026-05-10')
    date.setDate(date.getDate() + day)
    const dayStr = date.toISOString().slice(0, 10)

    const orderCount = randomInt(10, 15)

    for (let i = 0; i < orderCount; i++) {
      // 时段分布: 早高峰40%, 午间35%, 下午25%
      const slot = Math.random()
      let hour: number, minute: number
      if (slot < 0.4) { hour = randomInt(7, 9); minute = randomInt(0, 59) }
      else if (slot < 0.75) { hour = randomInt(11, 13); minute = randomInt(0, 59) }
      else { hour = randomInt(14, 16); minute = randomInt(0, 59) }

      const orderDate = new Date(`${dayStr}T${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:${String(randomInt(0,59)).padStart(2,'0')}+08:00`)

      const itemCount = randomInt(1, 3)
      const selectedProducts = Array.from({ length: itemCount }, () => pickRandom(weightedProducts))
      const uniqueProducts = [...new Set(selectedProducts)]

      const memberId = Math.random() < 0.6 ? pickRandom(memberIds) : null
      const paymentMethod = Math.random() < 0.65 ? 'wechat' : 'alipay'

      let totalAmount = 0
      let totalCost = 0
      const items = uniqueProducts.map(prodId => {
        const qty = selectedProducts.filter(p => p === prodId).length
        const unitPrice = productPriceMap[prodId]
        const cost = productCostMap[prodId]
        totalAmount += unitPrice * qty
        totalCost += cost * qty
        return {
          productId: prodId,
          productName: products.find(p => p.id === prodId)!.name,
          quantity: qty,
          unitPrice,
          totalPrice: unitPrice * qty,
          costPrice: cost,
          category: products.find(p => p.id === prodId)!.category,
        }
      })

      const orderNo = `FT${dayStr.replace(/-/g, '')}${Math.random().toString(36).substr(2, 6).toUpperCase()}`

      await prisma.order.create({
        data: {
          orderNo,
          memberId,
          type: 'retail',
          status: Math.random() < 0.85 ? 'completed' : 'pending',
          totalAmount,
          discountAmount: 0,
          actualAmount: totalAmount,
          paymentMethod,
          paymentStatus: Math.random() < 0.85 ? 'paid' : 'unpaid',
          costAmount: totalCost,
          createdAt: orderDate,
          items: {
            create: items
          }
        }
      })

      totalOrders++
    }
    console.log(`  📅 ${dayStr}: ${orderCount}单`)
  }
  console.log(`✅ 订单: ${totalOrders}单`)

  // ---- Settings ----
  await prisma.settings.createMany({
    data: [
      { key: 'shop_name', value: '三楼咖啡', category: 'shop', description: '店铺名称' },
      { key: 'shop_address', value: '义乌市XX路XX号3楼', category: 'shop', description: '店铺地址' },
      { key: 'report_time', value: '07:00', category: 'shop', description: '晨报推送时间' },
    ]
  })
  console.log('✅ 配置: 3项')

  console.log('\n🎉 Seed完成！')
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
