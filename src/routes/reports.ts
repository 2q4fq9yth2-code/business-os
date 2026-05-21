// =============================================
// 每日晨报 / 周报 / 月报 路由
// =============================================
import { Router, Request, Response } from 'express'
import { PrismaClient } from '@prisma/client'

const router = Router()
const prisma = new PrismaClient()

// GET /api/reports/daily?date=2026-05-14
router.get('/daily', async (req: Request, res: Response) => {
  try {
    const date = (req.query.date as string) || new Date().toISOString().slice(0, 10)
    const startDate = new Date(date)
    const endDate = new Date(date)
    endDate.setDate(endDate.getDate() + 1)

    // 订单数据
    const orders = await prisma.ordersfindMany({
      where: {
        createdAt: { gte: startDate, lt: endDate },
        status: { in: ['completed', 'preparing', 'ready'] }
      },
      include: { items: true, member: true }
    })

    const totalOrders = orders.length
    const totalRevenue = orders.reduce((s, o) => s + Number(o.actualAmount), 0)
    const totalCost = orders.reduce((s, o) => s + Number(o.costAmount), 0)
    const grossProfit = totalRevenue - totalCost
    const grossMargin = totalRevenue > 0 ? ((grossProfit / totalRevenue) * 100).toFixed(1) : '0.0'
    const avgOrderAmount = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0

    // TOP产品
    const productMap = new Map<string, { name: string; count: number; revenue: number }>()
    for (const order of orders) {
      for (const item of order.items) {
        const name = item.productName || '未知'
        const existing = productMap.get(name) || { name, count: 0, revenue: 0 }
        existing.count += item.quantity
        existing.revenue += Number(item.totalPrice)
        productMap.set(name, existing)
      }
    }
    const topProducts = [...productMap.values()]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5)
      .map(p => ({ name: p.name, count: p.count, revenue: p.revenue }))

    // 高峰时段
    const hourMap = new Map<number, number>()
    for (const order of orders) {
      const hour = new Date(order.createdAt).getHours()
      hourMap.set(hour, (hourMap.get(hour) || 0) + 1)
    }
    const peakHours = [...hourMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([hour, orders]) => ({ hour, orders }))

    // 支付方式
    const paymentMap: Record<string, number> = {}
    for (const order of orders) {
      const method = order.paymentMethod || 'unknown'
      paymentMap[method] = (paymentMap[method] || 0) + 1
    }

    // 新会员
    const newMembers = await prisma.member.count({
      where: {
        createdAt: { gte: startDate, lt: endDate }
      }
    })

    // 会员 vs 散客
    const memberOrders = orders.filter(o => o.memberId).length
    const guestOrders = totalOrders - memberOrders

    // 库存预警
    const inventoryAlerts = await prisma.inventory.findMany({
      where: { currentStock: { lte: prisma.inventory.fields.minStock } }
    })
    const alerts = inventoryAlerts.map(inv => ({
      name: inv.name,
      currentStock: Number(inv.currentStock),
      minStock: Number(inv.minStock),
      unit: inv.unit,
    }))

    // AI建议（简单规则引擎）
    const suggestions: string[] = []
    if (topProducts.length > 0) {
      const top = topProducts[0]
      suggestions.push(`昨日最畅销「${top.name}」售出${top.count}杯`)
    }
    if (Number(grossMargin) < 70) {
      suggestions.push('毛利率低于70%，建议检查成本结构')
    }
    if (alerts.length > 0) {
      suggestions.push(`${alerts.length}项库存低于安全线，建议立即补货`)
    }
    if (avgOrderAmount < 3000) {
      suggestions.push('客单价偏低，建议推送套餐优惠')
    }

    res.json({
      success: true,
      data: {
        date,
        totalOrders,
        totalRevenue,
        totalCost,
        grossProfit,
        grossMargin: `${grossMargin}%`,
        avgOrderAmount,
        topProducts,
        peakHours,
        paymentMethods: paymentMap,
        newMembers,
        memberOrders,
        guestOrders,
        inventoryAlerts: alerts,
        suggestion: suggestions.join('；') || '经营正常，继续保持',
      }
    })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

// GET /api/reports/weekly?start=2026-05-08&end=2026-05-14
router.get('/weekly', async (req: Request, res: Response) => {
  try {
    const start = (req.query.start as string) || (() => { const d = new Date(); d.setDate(d.getDate() - 7); return d.toISOString().slice(0, 10) })()
    const end = (req.query.end as string) || new Date().toISOString().slice(0, 10)

    const startDate = new Date(start)
    const endDate = new Date(end)
    endDate.setDate(endDate.getDate() + 1)

    const orders = await prisma.ordersfindMany({
      where: {
        createdAt: { gte: startDate, lt: endDate },
        status: { in: ['completed', 'preparing', 'ready'] }
      },
      include: { items: true }
    })

    // 按天汇总
    const dailyMap = new Map<string, { orders: number; revenue: number; cost: number }>()
    for (const order of orders) {
      const day = order.createdAt.toISOString().slice(0, 10)
      const existing = dailyMap.get(day) || { orders: 0, revenue: 0, cost: 0 }
      existing.orders++
      existing.revenue += Number(order.actualAmount)
      existing.cost += Number(order.costAmount)
      dailyMap.set(day, existing)
    }
    const dailyBreakdown = [...dailyMap.entries()].map(([date, d]) => ({
      date,
      orders: d.orders,
      revenue: d.revenue,
      cost: d.cost,
      profit: d.revenue - d.cost,
      margin: d.revenue > 0 ? ((d.revenue - d.cost) / d.revenue * 100).toFixed(1) + '%' : '0%',
    }))

    // TOP产品
    const productMap = new Map<string, { name: string; count: number; revenue: number }>()
    for (const order of orders) {
      for (const item of order.items) {
        const name = item.productName || '未知'
        const existing = productMap.get(name) || { name, count: 0, revenue: 0 }
        existing.count += item.quantity
        existing.revenue += Number(item.totalPrice)
        productMap.set(name, existing)
      }
    }
    const topProducts = [...productMap.values()]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10)

    const totalRevenue = orders.reduce((s, o) => s + Number(o.actualAmount), 0)
    const totalCost = orders.reduce((s, o) => s + Number(o.costAmount), 0)

    // 渠道分布
    const channelMap: Record<string, number> = {}
    for (const order of orders) {
      const ch = order.paymentMethod || 'unknown'
      channelMap[ch] = (channelMap[ch] || 0) + 1
    }

    res.json({
      success: true,
      data: {
        period: `${start} ~ ${end}`,
        totalOrders: orders.length,
        totalRevenue,
        totalCost,
        grossProfit: totalRevenue - totalCost,
        grossMargin: totalRevenue > 0 ? ((totalRevenue - totalCost) / totalRevenue * 100).toFixed(1) + '%' : '0%',
        avgDailyOrders: dailyBreakdown.length > 0 ? Math.round(orders.length / dailyBreakdown.length) : 0,
        dailyBreakdown,
        topProducts,
        paymentMethods: channelMap,
      }
    })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

// GET /api/reports/monthly?month=2026-05
router.get('/monthly', async (req: Request, res: Response) => {
  try {
    const month = (req.query.month as string) || new Date().toISOString().slice(0, 7)
    const startDate = new Date(`${month}-01`)
    const endDate = new Date(month)
    endDate.setMonth(endDate.getMonth() + 1)

    const orders = await prisma.ordersfindMany({
      where: {
        createdAt: { gte: startDate, lt: endDate },
        status: { in: ['completed', 'preparing', 'ready'] }
      },
      include: { items: true }
    })

    const totalRevenue = orders.reduce((s, o) => s + Number(o.actualAmount), 0)
    const totalCost = orders.reduce((s, o) => s + Number(o.costAmount), 0)

    // 按周汇总
    const weekMap = new Map<string, { orders: number; revenue: number }>()
    for (const order of orders) {
      const d = new Date(order.createdAt)
      const weekStart = new Date(d)
      weekStart.setDate(d.getDate() - d.getDay() + 1)
      const weekKey = weekStart.toISOString().slice(0, 10)
      const existing = weekMap.get(weekKey) || { orders: 0, revenue: 0 }
      existing.orders++
      existing.revenue += Number(order.actualAmount)
      weekMap.set(weekKey, existing)
    }

    // 产品排行
    const productMap = new Map<string, { name: string; count: number; revenue: number }>()
    for (const order of orders) {
      for (const item of order.items) {
        const name = item.productName || '未知'
        const existing = productMap.get(name) || { name, count: 0, revenue: 0 }
        existing.count += item.quantity
        existing.revenue += Number(item.totalPrice)
        productMap.set(name, existing)
      }
    }
    const topProducts = [...productMap.values()].sort((a, b) => b.revenue - a.revenue)

    // 新会员数
    const newMembers = await prisma.member.count({
      where: { createdAt: { gte: startDate, lt: endDate } }
    })

    res.json({
      success: true,
      data: {
        month,
        totalOrders: orders.length,
        totalRevenue,
        totalCost,
        grossProfit: totalRevenue - totalCost,
        grossMargin: totalRevenue > 0 ? ((totalRevenue - totalCost) / totalRevenue * 100).toFixed(1) + '%' : '0%',
        avgOrderAmount: orders.length > 0 ? Math.round(totalRevenue / orders.length) : 0,
        weeklyBreakdown: [...weekMap.values()],
        topProducts,
        newMembers,
      }
    })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

export default router
