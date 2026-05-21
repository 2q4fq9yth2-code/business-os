import { Router, Request, Response } from 'express'
import { PrismaClient, ProductCategory } from '@prisma/client'
import Decimal from 'decimal.js'

const router = Router()
const prisma = new PrismaClient()

// =============================================
// 生成报价单号
// =============================================

async function generateQuoteId(): Promise<string> {
  const today = new Date()
  const dateStr = today.toISOString().slice(0, 10).replace(/-/g, '')
  
  // 查找今天的最后一个报价单
  const lastQuote = await prisma.corporateOrder.findFirst({
    where: {
      quoteId: {
        startsWith: `QT${dateStr}`
      }
    },
    orderBy: {
      quoteId: 'desc'
    }
  })
  
  let sequence = 1
  if (lastQuote) {
    const lastSequence = parseInt(lastQuote.quoteId.slice(-3))
    sequence = lastSequence + 1
  }
  
  return `QT${dateStr}${sequence.toString().padStart(3, '0')}`
}

// =============================================
// AI 智能套餐推荐
// =============================================

interface ProductWithDetails {
  id: string
  name: string
  category: string
  price: Decimal
  costPrice?: Decimal | null
}

interface PackageItem {
  name: string
  quantity: number
  subtotal: number
}

interface PackageOption {
  name: string
  items: PackageItem[]
  totalAmount: number
  costPerPerson: number
  note: string
}

function generatePackageSuggestions(
  products: ProductWithDetails[],
  headcount: number,
  budgetPerPerson: number,
  preferences: string[]
): { suggested: PackageOption; options: PackageOption[] } {
  const totalBudget = new Decimal(budgetPerPerson).mul(headcount).toNumber()
  
  // 按偏好筛选产品
  const preferredCategories = preferences.map(p => {
    const pref = p.toLowerCase()
    if (pref.includes('咖啡')) return ['coffee']
    if (pref.includes('轻食') || pref.includes('食物')) return ['lightFood', 'lunch', 'dessert']
    if (pref.includes('茶')) return ['tea', 'beverage']
    return []
  }).flat()
  
  // 分类产品
  const coffeeProducts = products.filter(p => p.category === 'coffee')
  const lightFoodProducts = products.filter(p => ['lightFood', 'lunch', 'dessert'].includes(p.category))
  const beverageProducts = products.filter(p => ['tea', 'beverage'].includes(p.category))
  
  // 生成套餐组合
  const generateCombo = (
    name: string,
    targetPerPerson: number,
    ratio: { coffee: number; food: number; beverage: number }
  ): PackageOption => {
    const targetTotal = Math.floor(targetPerPerson * headcount)
    const items: PackageItem[] = []
    let totalAmount = 0
    
    // 咖啡
    const coffeeCount = Math.ceil(headcount * ratio.coffee)
    const selectedCoffee = coffeeProducts.length > 0 
      ? coffeeProducts.sort((a, b) => a.price.toNumber() - b.price.toNumber())[0]
      : null
    if (selectedCoffee) {
      const subtotal = Math.floor(selectedCoffee.price.toNumber() * coffeeCount)
      items.push({
        name: selectedCoffee.name,
        quantity: coffeeCount,
        subtotal
      })
      totalAmount += subtotal
    }
    
    // 轻食
    const foodCount = Math.ceil(headcount * ratio.food)
    const selectedFood = lightFoodProducts.length > 0
      ? lightFoodProducts.sort((a, b) => a.price.toNumber() - b.price.toNumber())[0]
      : null
    if (selectedFood) {
      const subtotal = Math.floor(selectedFood.price.toNumber() * foodCount)
      items.push({
        name: selectedFood.name,
        quantity: foodCount,
        subtotal
      })
      totalAmount += subtotal
    }
    
    // 饮品
    const bevCount = Math.ceil(headcount * ratio.beverage)
    const selectedBev = beverageProducts.length > 0
      ? beverageProducts.sort((a, b) => a.price.toNumber() - b.price.toNumber())[0]
      : null
    if (selectedBev) {
      const subtotal = Math.floor(selectedBev.price.toNumber() * bevCount)
      items.push({
        name: selectedBev.name,
        quantity: bevCount,
        subtotal
      })
      totalAmount += subtotal
    }
    
    const costPerPerson = Math.floor(totalAmount / headcount)
    const isWithinBudget = totalAmount <= totalBudget
    const budgetDiff = Math.floor((totalAmount - totalBudget) / headcount)
    
    let note = ''
    if (isWithinBudget) {
      note = `人均${costPerPerson}分，在预算内`
    } else {
      note = `人均${costPerPerson}分，超出预算${budgetDiff}分。调整搭配可控制在预算内。`
    }
    
    return {
      name,
      items,
      totalAmount,
      costPerPerson,
      note
    }
  }
  
  // 生成三个方案
  const economy = generateCombo('经济套餐', budgetPerPerson * 0.7, { coffee: 0.5, food: 0.3, beverage: 0.2 })
  const standard = generateCombo('标准套餐', budgetPerPerson * 0.85, { coffee: 0.6, food: 0.3, beverage: 0.1 })
  const premium = generateCombo('豪华套餐', budgetPerPerson * 1.0, { coffee: 0.5, food: 0.4, beverage: 0.1 })
  
  // 选择最佳推荐（最接近预算且不超过）
  const withinBudget = [economy, standard].filter(p => p.totalAmount <= totalBudget)
  const suggested = withinBudget.length > 0 ? withinBudget[withinBudget.length - 1] : standard
  
  return {
    suggested,
    options: [economy, standard, premium]
  }
}

// =============================================
// POST /api/corporate/quote
// 企业提交活动需求，AI自动生成套餐报价
// =============================================

router.post('/quote', async (req: Request, res: Response) => {
  try {
    const {
      companyName,
      contactName,
      contactPhone,
      eventDate,
      eventTime,
      headcount,
      budgetPerPerson,
      preferences,
      deliveryType,
      notes
    } = req.body
    
    // 验证必填字段
    if (!companyName || !contactName || !contactPhone || !eventDate || !headcount || !budgetPerPerson) {
      return res.status(400).json({
        success: false,
        message: '缺少必填字段'
      })
    }
    
    // 获取所有可用产品
    const products = await prisma.productsfindMany({
      where: {
        isActive: true
      }
    })
    
    // 生成套餐建议
    const { suggested, options } = generatePackageSuggestions(
      products.map(p => ({
        id: p.id,
        name: p.name,
        category: p.category,
        price: p.price,
        costPrice: p.costPrice
      })),
      headcount,
      budgetPerPerson,
      preferences || []
    )
    
    // 生成报价单号
    const quoteId = await generateQuoteId()
    
    // 保存报价记录
    const corporateOrder = await prisma.corporateOrder.create({
      data: {
        quoteId,
        companyName,
        contactName,
        contactPhone,
        eventDate: new Date(eventDate + (eventTime ? `T${eventTime}` : 'T12:00')),
        headcount,
        budgetPerPerson: new Decimal(budgetPerPerson),
        preferences: JSON.stringify(preferences || []),
        deliveryType: deliveryType || 'self_pickup',
        suggestedPackage: JSON.stringify({
          suggested,
          budgetOptions: options
        }),
        notes
      }
    })
    
    res.json({
      success: true,
      data: {
        quoteId: corporateOrder.quoteId,
        companyName: corporateOrder.companyName,
        headcount: corporateOrder.headcount,
        suggestedPackage: suggested,
        budgetOptions: options
      }
    })
    
  } catch (error: any) {
    console.error('生成报价失败:', error)
    res.status(500).json({
      success: false,
      message: error.message || '生成报价失败'
    })
  }
})

// =============================================
// GET /api/corporate/orders
// 查询所有企业订单列表
// =============================================

router.get('/orders', async (req: Request, res: Response) => {
  try {
    const { status, page = '1', limit = '20' } = req.query
    
    const where: any = {}
    if (status) {
      where.status = status
    }
    
    const pageNum = parseInt(page as string)
    const limitNum = parseInt(limit as string)
    const skip = (pageNum - 1) * limitNum
    
    const [orders, total] = await Promise.all([
      prisma.corporateOrder.findMany({
        where,
        orderBy: {
          createdAt: 'desc'
        },
        skip,
        take: limitNum
      }),
      prisma.corporateOrder.count({ where })
    ])
    
    res.json({
      success: true,
      data: {
        orders: orders.map(order => ({
          id: order.id,
          quoteId: order.quoteId,
          companyName: order.companyName,
          contactName: order.contactName,
          contactPhone: order.contactPhone,
          eventDate: order.eventDate,
          headcount: order.headcount,
          budgetPerPerson: order.budgetPerPerson.toNumber(),
          deliveryType: order.deliveryType,
          status: order.status,
          createdAt: order.createdAt
        })),
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum)
        }
      }
    })
    
  } catch (error: any) {
    console.error('查询企业订单失败:', error)
    res.status(500).json({
      success: false,
      message: error.message || '查询失败'
    })
  }
})

// =============================================
// POST /api/corporate/orders/:id/confirm
// 确认企业订单，创建正式Order
// =============================================

router.post('/orders/:id/confirm', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    
    // 查找企业订单
    const corporateOrder = await prisma.corporateOrder.findUnique({
      where: { id }
    })
    
    if (!corporateOrder) {
      return res.status(404).json({
        success: false,
        message: '企业订单不存在'
      })
    }
    
    if (corporateOrder.status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: `订单状态为 ${corporateOrder.status}，无法确认`
      })
    }
    
    // 解析套餐信息
    const packageInfo = JSON.parse(corporateOrder.suggestedPackage)
    const suggested = packageInfo.suggested || packageInfo
    
    // 生成订单号
    const orderCount = await prisma.orderscount()
    const orderNo = `CORP${String(orderCount + 1).padStart(6, '0')}`
    
    // 创建正式订单
    const order = await prisma.orderscreate({
      data: {
        orderNo,
        type: 'corporate',
        status: 'confirmed',
        totalAmount: new Decimal(suggested.totalAmount),
        actualAmount: new Decimal(suggested.totalAmount),
        paymentStatus: 'unpaid',
        notes: `企业订单: ${corporateOrder.companyName}, 联系人: ${corporateOrder.contactName}, 电话: ${corporateOrder.contactPhone}`,
        items: {
          create: suggested.items.map((item: any) => ({
            productId: '', // 需要从产品名称反查ID，这里先留空
            quantity: item.quantity,
            unitPrice: new Decimal(item.subtotal).div(item.quantity),
            totalPrice: new Decimal(item.subtotal),
            productName: item.name
          }))
        }
      },
      include: {
        items: true
      }
    })
    
    // 更新企业订单状态
    await prisma.corporateOrder.update({
      where: { id },
      data: {
        status: 'confirmed',
        orderId: order.id
      }
    })
    
    res.json({
      success: true,
      data: {
        orderId: order.id,
        orderNo: order.orderNo,
        totalAmount: order.totalAmount.toNumber(),
        status: order.status,
        message: '订单已确认，等待付款'
      }
    })
    
  } catch (error: any) {
    console.error('确认订单失败:', error)
    res.status(500).json({
      success: false,
      message: error.message || '确认订单失败'
    })
  }
})

export default router
