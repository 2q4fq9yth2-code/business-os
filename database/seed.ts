// =============================================
// 三楼咖啡 (FU TIAN CAFE)
// 数据库初始化脚本 - Seed Data
// 版本: v1.0.0
// 日期: 2026-04-19
// 使用: npx tsx database/seed.ts
// =============================================

import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  console.log('🌱 开始初始化数据库...')

  // =============================================
  // 1. 系统配置（使用新的 Settings 模型）
  // =============================================
  await prisma.settings.upsert({
    where: { key: 'shop_info' },
    update: { updated_at: new Date() },
    create: {
      id: 'cfg_shop_info',
      key: 'shop_info',
      category: 'shop',
      description: '店铺基本信息',
      updated_at: new Date(),
      value: JSON.stringify({
        name: '三楼咖啡',
        name_en: '3F COFFEE',
        address: '义乌市 CBD 写字楼',
        phone: '400-888-8888',
        businessHours: '07:30 - 21:00',
        description: '写字楼里的精品咖啡'
      })
    }
  })

  await prisma.settings.upsert({
    where: { key: 'business_config' },
    update: { updated_at: new Date() },
    create: {
      id: 'cfg_business_config',
      key: 'business_config',
      category: 'shop',
      description: '经营配置',
      updated_at: new Date(),
      value: JSON.stringify({
        lowStockAlert: true,
        lowStockThreshold: 20,
        autoBackup: true,
        memberPointsRate: 1,
        newMemberBonus: 100,
        birthdayBonusPoints: 200
      })
    }
  })

  // =============================================
  // 2. 初始会员
  // =============================================
  const testMembers = [
    { phone: '13800138001', name: '张三', level: 'gold', balance: 500, points: 2800, birthday: new Date('1990-05-20'), tags: 'vip' },
    { phone: '13800138002', name: '李四', level: 'silver', balance: 200, points: 1200, tags: '' },
    { phone: '13800138003', name: '王五', level: 'bronze', balance: 50, points: 380, birthday: new Date('1988-11-15'), tags: 'trial' }
  ]

  for (const m of testMembers) {
    await prisma.members.upsert({
      where: { phone: m.phone },
      update: {},
      create: { ...m, id: `mem_${m.phone}` }
    })
  }
  console.log('✅ 会员数据初始化完成')

  // =============================================
  // 3. 产品分类与产品
  // =============================================
  const products = [
    { id: 'meishi-americano', name: '美式咖啡', name_en: 'Americano', category: 'coffee', subcategory: '意式', price: 22, cost_price: 4.5, description: '双份浓缩加水，经典美式', is_featured: true, is_active: true },
    { id: 'naite-latte', name: '拿铁', name_en: 'Caffè Latte', category: 'coffee', subcategory: '意式', price: 28, cost_price: 6.8, description: 'espresso + 蒸奶，奶泡拉花', is_featured: true, is_active: true },
    { id: 'coldbrew', name: '冷萃咖啡', name_en: 'Cold Brew', category: 'coffee', subcategory: '冷萃', price: 32, cost_price: 5.2, description: '12小时低温萃取，清爽回甘', is_featured: true, is_active: true },
    { id: 'shouchong', name: '手冲单品', name_en: 'Pour Over', category: 'coffee', subcategory: '手冲', price: 38, cost_price: 8.5, description: '每日精选单一产区咖啡豆', is_featured: false, is_active: true },
    { id: 'haiyan-yuzi', name: '海盐柚子冷萃', name_en: 'Yuzu Cold Brew', category: 'coffee', subcategory: '特调', price: 36, cost_price: 7.2, description: '冷萃+柚子蜂蜜+海盐，清新夏日', is_featured: true, is_active: true },
    { id: 'guihua-wulong', name: '桂花乌龙拿铁', name_en: 'Osmanthus Oolong Latte', category: 'coffee', subcategory: '特调', price: 32, cost_price: 6.5, description: '乌龙茶+浓缩+燕麦奶+桂花糖', is_featured: true, is_active: true },
    { id: 'bosi-hongcha', name: '伯爵红茶拿铁', name_en: 'Earl Grey Milk Tea', category: 'tea', subcategory: '茶拿铁', price: 26, cost_price: 5.5, description: '伯爵红茶+蒸奶', is_featured: false, is_active: true },
    { id: 'moca-latte', name: '抹茶拿铁', name_en: 'Matcha Latte', category: 'tea', subcategory: '茶拿铁', price: 30, cost_price: 6.8, description: '日本宇治抹茶+蒸奶', is_featured: false, is_active: true },
    { id: 'sanmingzhi', name: '三明治套餐', name_en: 'Sandwich Set', category: 'light_food', subcategory: '轻食', price: 38, cost_price: 15, description: '鸡肉牛油果三明治 + 咖啡套餐价', is_featured: false, is_active: true },
    { id: 'tilamisu', name: '提拉米苏', name_en: 'Tiramisu', category: 'dessert', subcategory: '蛋糕', price: 32, cost_price: 12, description: '意式经典，手指饼干+马斯卡彭', is_featured: true, is_active: true },
    { id: 'baske', name: '巴斯克芝士蛋糕', name_en: 'Basque Cheesecake', category: 'dessert', subcategory: '蛋糕', price: 28, cost_price: 10, description: '焦香外皮，软糯内心', is_featured: false, is_active: true }
  ]

  for (const p of products) {
    await prisma.products.upsert({
      where: { id: p.id },
      update: {},
      create: p
    })

    // 规格
    if (p.id === 'meishi-americano') {
      await prisma.product_variants.upsert({ where: { id: `${p.id}-medium` }, update: {}, create: { id: `${p.id}-medium`, product_id: p.id, name: '中杯', price_modifier: 0, is_default: true } })
      await prisma.product_variants.upsert({ where: { id: `${p.id}-large` }, update: {}, create: { id: `${p.id}-large`, product_id: p.id, name: '大杯', price_modifier: 4, is_default: false } })
    }
    if (p.id === 'naite-latte') {
      await prisma.product_variants.upsert({ where: { id: `${p.id}-medium` }, update: {}, create: { id: `${p.id}-medium`, product_id: p.id, name: '中杯', price_modifier: 0, is_default: true } })
      await prisma.product_variants.upsert({ where: { id: `${p.id}-large` }, update: {}, create: { id: `${p.id}-large`, product_id: p.id, name: '大杯', price_modifier: 4, is_default: false } })
    }

    // 加料
    if (p.id === 'meishi-americano') {
      await prisma.product_addons.upsert({ where: { id: `${p.id}-jia` }, update: {}, create: { id: `${p.id}-jia`, product_id: p.id, name: '加浓缩', price: 6, cost_price: 1.5 } })
      await prisma.product_addons.upsert({ where: { id: `${p.id}-yanmai` }, update: {}, create: { id: `${p.id}-yanmai`, product_id: p.id, name: '燕麦奶', price: 4, cost_price: 2 } })
    }
  }
  console.log('✅ 产品数据初始化完成')

  // =============================================
  // 4. 库存数据
  // =============================================
  const inventoryItems = [
    { id: 'yishi-peibi', name: '意式拼配咖啡豆', category: 'coffeeBean', unit: 'kg', current_stock: 10, min_stock: 3, cost_price: 120, supplier: '云南咖啡庄园' },
    { id: 'yijia-xuefei', name: '耶加雪菲单品豆', category: 'coffeeBean', unit: 'kg', current_stock: 3, min_stock: 1, cost_price: 280, supplier: '埃塞俄比亚进口商' },
    { id: 'xian-niunai', name: '鲜牛奶', category: 'milk', unit: 'L', current_stock: 20, min_stock: 5, cost_price: 8, supplier: '本地奶站' },
    { id: 'yanmai-nai', name: '燕麦奶', category: 'milk', unit: 'L', current_stock: 8, min_stock: 2, cost_price: 25, supplier: 'OATLY' },
    { id: 'ye-nai', name: '椰奶', category: 'milk', unit: 'L', current_stock: 5, min_stock: 1.5, cost_price: 22, supplier: 'Kara' },
    { id: 'caolf-tangjiang', name: '焦糖糖浆', category: 'syrup', unit: '瓶', current_stock: 5, min_stock: 2, cost_price: 35, supplier: 'MONIN' },
    { id: 'guihua-tangjiang', name: '桂花糖浆', category: 'syrup', unit: '瓶', current_stock: 4, min_stock: 1, cost_price: 45, supplier: '自有熬制' },
    { id: 'youzi-fengmi', name: '柚子蜂蜜糖浆', category: 'syrup', unit: '瓶', current_stock: 3, min_stock: 1, cost_price: 55, supplier: '自有熬制' },
    { id: 'zhongyang-bei', name: '一次性杯(中)', category: 'packaging', unit: '个', current_stock: 600, min_stock: 150, cost_price: 0.6, supplier: '本地供应商' },
    { id: 'dabei', name: '一次性杯(大)', category: 'packaging', unit: '个', current_stock: 500, min_stock: 100, cost_price: 0.8, supplier: '本地供应商' }
  ]

  for (const item of inventoryItems) {
    await prisma.inventory.upsert({
      where: { id: item.id },
      update: {},
      create: item
    })
  }
  console.log('✅ 库存数据初始化完成')

  // =============================================
  // 5. 示例订单
  // =============================================
  const member = await prisma.members.findFirst({ where: { phone: '13800138001' } })
  const product = await prisma.products.findFirst({ where: { id: 'meishi-americano' } })

  if (member && product) {
    await prisma.orders.upsert({
      where: { order_no: 'TEST-20260419-001' },
      update: {},
      create: {
        id: 'order_TEST-20260419-001',
        order_no: 'TEST-20260419-001',
        members: { connect: { id: member.id } },
        type: 'retail',
        status: 'completed',
        total_amount: 22,
        discount_amount: 0,
        actual_amount: 22,
        payment_method: 'wechat',
        payment_status: 'completed',
        order_items: {
          create: [{
            id: 'item_TEST-20260419-001',
            products: { connect: { id: product.id } },
            quantity: 1,
            unit_price: 22,
            total_price: 22
          }]
        }
      }
    })
    console.log('✅ 示例订单数据初始化完成')
  }

  console.log('🎉 数据库初始化完成!')
}

main()
  .catch((e) => {
    console.error('❌ 初始化失败:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
