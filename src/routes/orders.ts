// =============================================
// 三楼咖啡 API - 订单管理路由
// 版本: v1.0.0
// 日期: 2026-04-19
// =============================================

import { Router, Request, Response } from 'express'
import { PrismaClient } from '@prisma/client'
import { body, validationResult } from 'express-validator'

const router = Router()
const prisma = new PrismaClient()

const validate = (req: Request, res: Response, next: Function) => {
  const errors = validationResult(req)
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() })
  }
  next()
}

// 生成订单号
function generateOrderNo(): string {
  const date = new Date()
  const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '')
  const random = Math.random().toString(36).substr(2, 6).toUpperCase()
  return `FT${dateStr}${random}`
}

// =============================================
// GET /api/orders - 获取订单列表
// =============================================
router.get('/', async (req: Request, res: Response) => {
  try {
    const { page = 1, limit = 20, status, memberId, date, type } = req.query
    
    const where: any = {}
    if (status) where.status = status
    if (memberId) where.member_id = memberId
    if (type) where.type = type
    if (date) {
      const startDate = new Date(date as string)
      const endDate = new Date(date as string)
      endDate.setDate(endDate.getDate() + 1)
      where.created_at = { gte: startDate, lt: endDate }
    }

    const [orders, total] = await Promise.all([
      prisma.orders.findMany({
        where,
        skip: (Number(page) - 1) * Number(limit),
        take: Number(limit),
        orderBy: { created_at: 'desc' },
        include: {
          members: { select: { id: true, name: true, phone: true } },
          order_items: { include: { products: true } }
        }
      }),
      prisma.orders.count({ where })
    ])

    res.json({
      success: true,
      data: {
        list: orders,
        pagination: {
          page: Number(page),
          limit: Number(limit),
          total,
          pages: Math.ceil(total / Number(limit))
        }
      }
    })
  } catch (error) {
    console.error('获取订单列表失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// GET /api/orders/:id - 获取订单详情
// =============================================
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    
    const order = await prisma.orders.findUnique({
      where: { id },
      include: {
        member: true,
        items: { 
          include: { 
            product: true,
            variant: true,
            addons: { include: { addon: true } }
          } 
        },
        payment: true
      }
    })

    if (!order) {
      return res.status(404).json({ success: false, message: '订单不存在' })
    }

    res.json({ success: true, data: order })
  } catch (error) {
    console.error('获取订单详情失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/orders - 创建订单
// =============================================
router.post('/',
  [
    body('items').isArray({ min: 1 }).withMessage('订单至少包含一个商品'),
    body('items.*.productId').notEmpty().withMessage('商品ID无效')
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { memberId, type = 'retail', items, notes, pickupTime, useBalance } = req.body

      // 计算订单金额
      let totalAmount = 0
      const orderItems: any[] = []

      for (const item of items) {
        const product = await prisma.products.findUnique({
          where: { id: item.productId },
          include: { variants: true, addons: true }
        })

        if (!product || !product.isActive) {
          return res.status(400).json({ 
            success: false, 
            message: `商品"${product?.name || item.productId}"不存在或已下架` 
          })
        }

        // 获取规格价格
        let unitPrice = product.price.toNumber()
        let variantName = ''
        if (item.variantId) {
          const variant = product.variants.find(v => v.id === item.variantId)
          if (variant) {
            unitPrice += variant.priceModifier.toNumber()
            variantName = variant.name
          }
        }

        // 计算加料价格
        let addonsPrice = 0
        const selectedAddons = []
        if (item.addonIds?.length) {
          for (const addonId of item.addonIds) {
            const addon = product.addons.find(a => a.id === addonId)
            if (addon) {
              addonsPrice += addon.price.toNumber()
              selectedAddons.push(addon)
            }
          }
        }

        const itemTotalPrice = (unitPrice + addonsPrice) * item.quantity
        totalAmount += itemTotalPrice

        orderItems.push({
          productId: product.id,
          variantId: item.variantId || null,
          quantity: item.quantity,
          unitPrice,
          totalPrice: itemTotalPrice
        })
      }

      // 如果使用会员余额
      let actualAmount = totalAmount
      let discountAmount = 0
      let paymentMethod = 'cash'

      if (useBalance && memberId) {
        const member = await prisma.member.findUnique({ where: { id: memberId } })
        if (member && member.balance.toNumber() >= totalAmount) {
          actualAmount = 0
          paymentMethod = 'member_balance'
          // 扣减余额
          await prisma.member.update({
            where: { id: memberId },
            data: { balance: member.balance.toNumber() - totalAmount }
          })
        }
      }

      // 创建订单
      const order = await prisma.$transaction(async (tx) => {
        const created = await tx.order.create({
          data: {
            orderNo: generateOrderNo(),
            memberId,
            type,
            status: 'pending',
            totalAmount,
            discountAmount,
            actualAmount,
            paymentMethod: paymentMethod === 'member_balance' ? 'member_balance' : 'wechat',
            paymentStatus: actualAmount === 0 ? 'paid' : 'unpaid',
            notes,
            pickupTime: pickupTime ? new Date(pickupTime) : null,
            items: {
              create: orderItems
            }
          },
          include: {
            items: { include: { product: true } }
          }
        })

        // 如果是余额支付，创建支付记录
        if (actualAmount === 0 && memberId) {
          await tx.payment.create({
            data: {
              orderId: created.id,
              method: 'memberBalance',
              amount: totalAmount,
              status: 'completed',
              paidAt: new Date()
            }
          })
        }

        // 更新会员积分
        if (memberId) {
          await tx.member.update({
            where: { id: memberId },
            data: { points: { increment: Math.floor(totalAmount) } }
          })
        }

        return created
      })

      res.status(201).json({ 
        success: true, 
        data: order,
        message: paymentMethod === 'member_balance' ? '余额支付成功' : '订单创建成功'
      })
    } catch (error) {
      console.error('创建订单失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// PUT /api/orders/:id/status - 更新订单状态
// =============================================
router.put('/:id/status',
  [
    body('status').isIn(['pending', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled'])
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const { status, notes } = req.body

      const order = await prisma.orders.findUnique({ where: { id } })
      if (!order) {
        return res.status(404).json({ success: false, message: '订单不存在' })
      }

      const updated = await prisma.orders.update({
        where: { id },
        data: { 
          status,
          ...(notes && { notes: order.notes ? `${order.notes}\n${notes}` : notes })
        }
      })

      // 如果是取消订单，退还余额和积分
      if (status === 'cancelled' && order.paymentStatus === 'completed') {
        const refundAmount = order.actualAmount.toNumber()
        
        if (order.memberId && refundAmount > 0) {
          const member = await prisma.member.findUnique({ where: { id: order.memberId } })
          if (member) {
            await prisma.member.update({
              where: { id: order.memberId },
              data: { 
                balance: member.balance.toNumber() + refundAmount,
                points: { decrement: Math.floor(refundAmount) }
              }
            })
          }
        }

        await prisma.payment.updateMany({
          where: { orderId: id, status: 'completed' },
          data: { status: 'refunded' }
        })
      }

      res.json({ success: true, data: updated })
    } catch (error) {
      console.error('更新订单状态失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/orders/stats/today - 今日统计
// =============================================
router.get('/stats/today', async (req: Request, res: Response) => {
  try {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const tomorrow = new Date(today)
    tomorrow.setDate(tomorrow.getDate() + 1)

    const [orders, revenue, memberCount] = await Promise.all([
      prisma.orders.findMany({
        where: { 
          createdAt: { gte: today, lt: tomorrow },
          status: { not: 'cancelled' }
        }
      }),
      prisma.orders.aggregate({
        where: { 
          createdAt: { gte: today, lt: tomorrow },
          paymentStatus: 'completed',
          status: { not: 'cancelled' }
        },
        _sum: { actualAmount: true },
        _count: true
      }),
      prisma.member.count({
        where: { createdAt: { gte: today, lt: tomorrow } }
      })
    ])

    // 统计各状态订单数
    const statusStats: Record<string, number> = {}
    for (const order of orders) {
      statusStats[order.status] = (statusStats[order.status] || 0) + 1
    }

    // 统计热门商品
    const productStats: Record<string, { count: number; name: string }> = {}
    for (const order of orders) {
      const orderItems = await prisma.orderstem.findMany({
        where: { orderId: order.id },
        include: { product: true }
      })
      for (const item of orderItems) {
        if (!productStats[item.productId]) {
          productStats[item.productId] = { count: 0, name: item.product.name }
        }
        productStats[item.productId].count += item.quantity
      }
    }

    const topProducts = Object.entries(productStats)
      .map(([id, data]) => ({ id, ...data }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)

    res.json({
      success: true,
      data: {
        totalOrders: orders.length,
        totalRevenue: revenue._sum.actualAmount || 0,
        newMembers: memberCount,
        statusStats,
        topProducts
      }
    })
  } catch (error) {
    console.error('获取今日统计失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/orders/:id/pay-callback - 支付回调
// 由客户端确认支付成功后调用（替代微信支付回调）
// 微信支付真实接入时，需改为接收微信支付推送
// =============================================
router.post('/:id/pay-callback', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const { transactionId, paymentMethod = 'wechat', openid } = req.body

    const order = await prisma.orders.findUnique({
      where: { id },
      include: { member: true }
    })

    if (!order) {
      return res.status(404).json({ success: false, message: '订单不存在' })
    }

    if (order.paymentStatus === 'completed') {
      return res.json({ success: true, message: '订单已支付', data: { status: 'completed' } })
    }

    if (order.paymentStatus === 'cancelled') {
      return res.status(400).json({ success: false, message: '订单已取消' })
    }

    const paidAt = new Date()

    // 更新订单状态
    const updatedOrder = await prisma.$transaction(async (tx) => {
      // 1. 更新订单支付状态
      const updated = await tx.order.update({
        where: { id },
        data: {
          paymentStatus: 'completed',
          status: 'confirmed',
          paymentMethod,
          updatedAt: paidAt
        },
        include: { items: true, member: true }
      })

      // 2. 创建支付记录
      await tx.payment.create({
        data: {
          orderId: id,
          amount: order.actualAmount,
          method: paymentMethod,
          status: 'completed',
          transactionNo: transactionId || `manual_${Date.now()}`,
          paidAt
        }
      })

      // 3. 如果有会员，扣余额 + 奖积分
      if (order.memberId) {
        const member = order.member
        if (member) {
          // 扣余额
          if (order.actualAmount.toNumber() > 0) {
            await tx.member.update({
              where: { id: order.memberId },
              data: { balance: { decrement: order.actualAmount } }
            })
          }
          // 奖积分（1元=1积分）
          const earnedPoints = Math.floor(order.actualAmount.toNumber())
          if (earnedPoints > 0) {
            await tx.member.update({
              where: { id: order.memberId },
              data: { points: { increment: earnedPoints } }
            })
            await tx.transaction.create({
              data: {
                memberId: order.memberId,
                type: 'reward',
                amount: earnedPoints,
                balanceBefore: member.balance,
                balanceAfter: member.balance.toNumber() - order.actualAmount.toNumber(),
                orderId: id,
                notes: `消费获得积分 #${updated.orderNo}`
              }
            }).catch(e => console.error('创建积分记录失败:', e))
          }
        }
      }

      // 4. 扣减库存（如果启用BOM）
      // 这里简化处理，实际应走 /api/bom/consume

      return updated
    })

    res.json({
      success: true,
      message: '支付确认成功',
      data: {
        orderId: updatedOrder.id,
        orderNo: updatedOrder.orderNo,
        status: updatedOrder.status,
        paymentStatus: updatedOrder.paymentStatus
      }
    })
  } catch (error) {
    console.error('支付回调处理失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

export default router
