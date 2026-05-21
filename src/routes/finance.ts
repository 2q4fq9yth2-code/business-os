/**
 * 财务报表 API
 * 涵盖：营收报表、毛利分析、支付渠道对账、财务明细
 */

import { Router, Request, Response } from 'express'
import { query, body, validationResult } from 'express-validator'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()
const router = Router()

const validate = (req: Request, res: Response, next: Function) => {
  const errors = validationResult(req)
  if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() })
  next()
}

// =============================================
// GET /api/finance/overview - 财务概览
// =============================================
router.get('/overview',
  query('startDate').optional().isISO8601(),
  query('endDate').optional().isISO8601(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { startDate, endDate } = req.query
      const now = new Date()
      const start = startDate ? new Date(startDate as string) : new Date(now.getFullYear(), now.getMonth(), 1)
      const end = endDate ? new Date(endDate as string) : now

      // 查询订单统计
      const orders = await prisma.orders.findMany({
        where: {
          created_at: { gte: start, lte: end },
          status: { notIn: ['cancelled'] }
        }
      })

      // 计算各项指标
      const totalRevenue = orders.reduce((sum, o) => sum + Number(o.total_amount), 0)
      const totalCost = orders.reduce((sum, o) => sum + (Number(o.cost_amount) || 0), 0)
      const grossProfit = totalRevenue - totalCost
      const grossMargin = totalRevenue > 0 ? ((grossProfit / totalRevenue) * 100).toFixed(1) : '0'

      // 按支付方式分组
      const byPaymentMethod: Record<string, { count: number; amount: number }> = {}
      for (const order of orders) {
        const method = order.pay_method || 'cash'
        if (!byPaymentMethod[method]) byPaymentMethod[method] = { count: 0, amount: 0 }
        byPaymentMethod[method].count++
        byPaymentMethod[method].amount += Number(order.total_amount)
      }

      // 退款统计
      const refunds = await prisma.orders.count({
        where: { status: 'refunded', created_at: { gte: start, lte: end } }
      })
      const refundAmount = await prisma.orders.aggregate({
        where: { status: 'refunded', created_at: { gte: start, lte: end } },
        _sum: { total_amount: true }
      })

      // 今日数据
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const todayOrders = await prisma.orders.findMany({
        where: { created_at: { gte: today }, status: { notIn: ['cancelled'] } }
      })
      const todayRevenue = todayOrders.reduce((sum, o) => sum + Number(o.total_amount), 0)
      const todayOrdersCount = todayOrders.length
      const todayAvgPrice = todayOrdersCount > 0 ? (todayRevenue / todayOrdersCount).toFixed(2) : '0'

      res.json({
        success: true,
        data: {
          period: { start: start.toISOString(), end: end.toISOString() },
          today: {
            revenue: todayRevenue.toFixed(2),
            orders: todayOrdersCount,
            avgPrice: todayAvgPrice
          },
          summary: {
            totalRevenue: totalRevenue.toFixed(2),
            totalCost: totalCost.toFixed(2),
            grossProfit: grossProfit.toFixed(2),
            grossMargin: grossMargin,
            ordersCount: orders.length,
            refundCount: refunds,
            refundAmount: (refundAmount._sum.total_amount || 0).toFixed(2)
          },
          byPaymentMethod: Object.entries(byPaymentMethod).map(([method, data]) => ({
            method,
            count: data.count,
            amount: data.amount.toFixed(2)
          }))
        }
      })
    } catch (error) {
      console.error('财务概览获取失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/finance/revenue - 营收趋势（按天/按月）
// =============================================
router.get('/revenue',
  query('period').optional().isIn(['daily', 'weekly', 'monthly']),
  query('days').optional().isInt({ min: 7, max: 365 }),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { period = 'daily', days = '30' } = req.query
      const daysNum = parseInt(days as string)
      const now = new Date()
      const start = new Date(now.getTime() - daysNum * 24 * 60 * 60 * 1000)

      const orders = await prisma.orders.findMany({
        where: {
          created_at: { gte: start },
          status: { notIn: ['cancelled'] }
        },
        orderBy: { created_at: 'asc' }
      })

      // 按天聚合
      const dailyData: Record<string, { date: string; revenue: number; orders: number; cost: number }> = {}
      
      for (const order of orders) {
        const dateKey = order.created_at.toISOString().split('T')[0]
        if (!dailyData[dateKey]) {
          dailyData[dateKey] = { date: dateKey, revenue: 0, orders: 0, cost: 0 }
        }
        dailyData[dateKey].revenue += Number(order.total_amount)
        dailyData[dateKey].cost += Number(order.cost_amount) || 0
        dailyData[dateKey].orders++
      }

      const trend = Object.values(dailyData).map(d => ({
        ...d,
        revenue: parseFloat(d.revenue.toFixed(2)),
        cost: parseFloat(d.cost.toFixed(2)),
        grossProfit: parseFloat((d.revenue - d.cost).toFixed(2)),
        grossMargin: d.revenue > 0 ? parseFloat(((d.revenue - d.cost) / d.revenue * 100).toFixed(1)) : 0
      }))

      res.json({ success: true, data: trend })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/finance/products - 商品销售排行
// =============================================
router.get('/products',
  query('startDate').optional().isISO8601(),
  query('endDate').optional().isISO8601(),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { startDate, endDate, limit = '20' } = req.query
      const now = new Date()
      const start = startDate ? new Date(startDate as string) : new Date(now.getFullYear(), now.getMonth(), 1)
      const end = endDate ? new Date(endDate as string) : now

      const orders = await prisma.orders.findMany({
        where: { created_at: { gte: start, lte: end }, status: { notIn: ['cancelled'] } },
        include: { items: true }
      })

      // 聚合商品销售
      const productSales: Record<string, { name: string; qty: number; revenue: number; cost: number }> = {}
      
      for (const order of orders) {
        for (const item of order.order_items) {
          const productId = String(item.productId)
          if (!productSales[productId]) {
            productSales[productId] = {
              name: String(item.productName || item.productId),
              qty: 0,
              revenue: 0,
              cost: 0
            }
          }
          productSales[productId].qty += Number(item.quantity)
          productSales[productId].revenue += Number(item.price) * Number(item.quantity)
          productSales[productId].cost += Number(item.costPrice || 0) * Number(item.quantity)
        }
      }

      const ranking = Object.entries(productSales)
        .map(([id, data]) => ({
          productId: id,
          ...data,
          grossProfit: data.revenue - data.cost,
          grossMargin: data.revenue > 0 ? parseFloat(((data.revenue - data.cost) / data.revenue * 100).toFixed(1)) : 0
        }))
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, parseInt(limit as string))
        .map((item, idx) => ({ ...item, rank: idx + 1 }))

      res.json({ success: true, data: ranking })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/finance/payment-channel - 支付渠道对账
// =============================================
router.get('/payment-channel',
  query('startDate').optional().isISO8601(),
  query('endDate').optional().isISO8601(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { startDate, endDate } = req.query
      const now = new Date()
      const start = startDate ? new Date(startDate as string) : new Date(now.getFullYear(), now.getMonth(), 1)
      const end = endDate ? new Date(endDate as string) : now

      const orders = await prisma.orders.findMany({
        where: { created_at: { gte: start, lte: end } }
      })

      // 按支付渠道分组
      const channelStats: Record<string, {
        channel: string
        channelName: string
        incomeCount: number
        incomeAmount: number
        refundCount: number
        refundAmount: number
        netAmount: number
        fee: number
      }> = {}

      const channelNames: Record<string, string> = {
        wechat: '微信支付',
        alipay: '支付宝',
        cash: '现金',
        members: '会员余额',
        other: '其他'
      }

      for (const order of orders) {
        const method = order.pay_method || 'cash'
        if (!channelStats[method]) {
          channelStats[method] = {
            channel: method,
            channelName: channelNames[method] || method,
            incomeCount: 0,
            incomeAmount: 0,
            refundCount: 0,
            refundAmount: 0,
            netAmount: 0,
            fee: 0
          }
        }

        if (order.status === 'refunded') {
          channelStats[method].refundCount++
          channelStats[method].refundAmount += Number(order.total_amount)
        } else if (order.status !== 'cancelled') {
          channelStats[method].incomeCount++
          channelStats[method].incomeAmount += Number(order.total_amount)
          // 微信支付费率 0.6%
          if (method === 'wechat') {
            channelStats[method].fee += Number(order.total_amount) * 0.006
          }
        }
      }

      // 计算净额
      for (const channel of Object.values(channelStats)) {
        channel.netAmount = channel.incomeAmount - channel.refundAmount - channel.fee
        channel.incomeAmount = parseFloat(channel.incomeAmount.toFixed(2))
        channel.refundAmount = parseFloat(channel.refundAmount.toFixed(2))
        channel.fee = parseFloat(channel.fee.toFixed(2))
        channel.netAmount = parseFloat(channel.netAmount.toFixed(2))
      }

      res.json({
        success: true,
        data: {
          period: { start: start.toISOString(), end: end.toISOString() },
          channels: Object.values(channelStats)
        }
      })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/finance/daily - 每日收支明细
// =============================================
router.get('/daily',
  query('startDate').optional().isISO8601(),
  query('endDate').optional().isISO8601(),
  query('page').optional().isInt({ min: 1 }),
  query('pageSize').optional().isInt({ min: 10, max: 100 }),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { startDate, endDate, page = '1', pageSize = '20' } = req.query
      const now = new Date()
      const start = startDate ? new Date(startDate as string) : new Date(now.getFullYear(), now.getMonth(), 1)
      const end = endDate ? new Date(endDate as string) : now
      const skip = (parseInt(page as string) - 1) * parseInt(pageSize as string)

      const [orders, total] = await Promise.all([
        prisma.orders.findMany({
          where: { created_at: { gte: start, lte: end } },
          include: { members: true },
          orderBy: { created_at: 'desc' },
          skip,
          take: parseInt(pageSize as string)
        }),
        prisma.orders.count({ where: { created_at: { gte: start, lte: end } } })
      ])

      const details = orders.map(o => ({
        id: o.id,
        order_no: o.order_no,
        order_type: o.order_type,
        pay_method: o.pay_method,
        total_amount: Number(o.total_amount),
        cost_amount: Number(o.cost_amount) || 0,
        grossProfit: (Number(o.total_amount) - (Number(o.cost_amount) || 0)).toFixed(2),
        status: o.status,
        created_at: o.created_at,
        memberName: o.member?.name || '散客'
      }))

      res.json({
        success: true,
        data: {
          list: details,
          pagination: {
            page: parseInt(page as string),
            pageSize: parseInt(pageSize as string),
            total,
            pages: Math.ceil(total / parseInt(pageSize as string))
          }
        }
      })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/finance/category-analysis - 品类分析
// =============================================
router.get('/category-analysis',
  query('startDate').optional().isISO8601(),
  query('endDate').optional().isISO8601(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { startDate, endDate } = req.query
      const now = new Date()
      const start = startDate ? new Date(startDate as string) : new Date(now.getFullYear(), now.getMonth(), 1)
      const end = endDate ? new Date(endDate as string) : now

      const orders = await prisma.orders.findMany({
        where: { created_at: { gte: start, lte: end }, status: { notIn: ['cancelled'] } },
        include: { items: true }
      })

      // 按品类分组
      const categorySales: Record<string, { category: string; count: number; revenue: number; cost: number }> = {}

      for (const order of orders) {
        for (const item of order.order_items) {
          const category = String(item.category || '其他')
          if (!categorySales[category]) {
            categorySales[category] = { category, count: 0, revenue: 0, cost: 0 }
          }
          categorySales[category].count += Number(item.quantity)
          categorySales[category].revenue += Number(item.price) * Number(item.quantity)
          categorySales[category].cost += Number(item.costPrice || 0) * Number(item.quantity)
        }
      }

      const totalRevenue = Object.values(categorySales).reduce((sum, c) => sum + c.revenue, 0)

      const analysis = Object.values(categorySales)
        .map(c => ({
          category: c.category,
          count: c.count,
          revenue: parseFloat(c.revenue.toFixed(2)),
          cost: parseFloat(c.cost.toFixed(2)),
          grossProfit: parseFloat((c.revenue - c.cost).toFixed(2)),
          grossMargin: c.revenue > 0 ? parseFloat(((c.revenue - c.cost) / c.revenue * 100).toFixed(1)) : 0,
          proportion: totalRevenue > 0 ? parseFloat((c.revenue / totalRevenue * 100).toFixed(1)) : 0
        }))
        .sort((a, b) => b.revenue - a.revenue)

      res.json({ success: true, data: analysis })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/finance/record - 记录一笔账
// =============================================
router.post('/record',
  [
    body('type').isIn(['income', 'expense']),
    body('category').notEmpty(),
    body('amount').isNumeric(),
    body('source').optional().isString(),
    body('sourceId').optional().isString(),
    body('description').optional().isString(),
    body('date').optional().isISO8601()
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const {
        type,
        category,
        amount,
        source = 'manual',
        sourceId,
        description,
        date = new Date().toISOString()
      } = req.body

      // 检查 sourceId 是否已存在
      if (sourceId) {
        const existing = await prisma.finance_records.findUnique({
          where: { source_id: sourceId }
        })
        if (existing) {
          return res.json({
            success: true,
            message: '该交易记录已存在',
            data: existing
          })
        }
      }

      // 创建记账记录
      const record = await prisma.finance_records.create({
        data: {
          type,
          category,
          amount: Number(amount) / 100, // 分为单位转元
          source,
          source_id: sourceId,
          description,
          date: new Date(date)
        }
      })

      res.json({
        success: true,
        message: '记账成功',
        data: {
          ...record,
          amount: Number(record.amount) * 100 // 返回时转回分
        }
      })
    } catch (error: any) {
      if (error.code === 'P2002') {
        return res.json({
          success: true,
          message: '该交易记录已存在'
        })
      }
      console.error('记账失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/finance/records - 查询记账记录
// =============================================
router.get('/records',
  query('start').optional().isISO8601(),
  query('end').optional().isISO8601(),
  query('type').optional().isIn(['income', 'expense']),
  query('category').optional().isString(),
  query('page').optional().isInt({ min: 1 }),
  query('pageSize').optional().isInt({ min: 1, max: 100 }),
  validate,
  async (req: Request, res: Response) => {
    try {
      const {
        start,
        end,
        type,
        category,
        page = '1',
        pageSize = '20'
      } = req.query

      const where: any = {}
      if (start || end) {
        where.date = {}
        if (start) where.date.gte = new Date(start as string)
        if (end) where.date.lte = new Date(end as string)
      }
      if (type) where.type = type
      if (category) where.category = category

      const skip = (parseInt(page as string) - 1) * parseInt(pageSize as string)

      const [records, total] = await Promise.all([
        prisma.finance_records.findMany({
          where,
          orderBy: { date: 'desc' },
          skip,
          take: parseInt(pageSize as string)
        }),
        prisma.finance_records.count({ where })
      ])

      // 转换为分单位
      const formattedRecords = records.map(r => ({
        ...r,
        amount: Number(r.amount) * 100
      }))

      res.json({
        success: true,
        data: {
          list: formattedRecords,
          pagination: {
            page: parseInt(page as string),
            pageSize: parseInt(pageSize as string),
            total,
            pages: Math.ceil(total / parseInt(pageSize as string))
          }
        }
      })
    } catch (error) {
      console.error('查询记账记录失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/finance/summary - 财务汇总
// =============================================
router.get('/summary',
  query('start').optional().isISO8601(),
  query('end').optional().isISO8601(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { start, end } = req.query
      const now = new Date()
      const startDate = start ? new Date(start as string) : new Date(now.getFullYear(), now.getMonth(), 1)
      const endDate = end ? new Date(end as string) : now

      // 查询所有记账记录
      const records = await prisma.finance_records.findMany({
        where: {
          date: { gte: startDate, lte: endDate }
        }
      })

      // 计算汇总
      let totalIncome = 0
      let totalExpense = 0
      const categoryMap: Record<string, { amount: number; type: string }> = {}
      const dailyMap: Record<string, { income: number; expense: number }> = {}

      for (const record of records) {
        const amount = Number(record.amount) * 100 // 转分
        const dateKey = record.date.toISOString().split('T')[0]

        if (record.type === 'income') {
          totalIncome += amount
        } else {
          totalExpense += amount
        }

        // 按分类汇总
        if (!categoryMap[record.category]) {
          categoryMap[record.category] = { amount: 0, type: record.type }
        }
        categoryMap[record.category].amount += amount

        // 按日汇总
        if (!dailyMap[dateKey]) {
          dailyMap[dateKey] = { income: 0, expense: 0 }
        }
        if (record.type === 'income') {
          dailyMap[dateKey].income += amount
        } else {
          dailyMap[dateKey].expense += amount
        }
      }

      const byCategory = Object.entries(categoryMap).map(([category, data]) => ({
        category,
        amount: Math.round(data.amount),
        type: data.type
      }))

      const dailyBreakdown = Object.entries(dailyMap)
        .map(([date, data]) => ({ date, ...data }))
        .sort((a, b) => a.date.localeCompare(b.date))

      res.json({
        success: true,
        data: {
          totalIncome: Math.round(totalIncome),
          totalExpense: Math.round(totalExpense),
          netProfit: Math.round(totalIncome - totalExpense),
          byCategory,
          dailyBreakdown
        }
      })
    } catch (error) {
      console.error('财务汇总失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/finance/reconcile - 自动对账
// =============================================
router.post('/reconcile',
  [
    body('startDate').optional().isISO8601(),
    body('endDate').optional().isISO8601()
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { startDate, endDate } = req.body
      const now = new Date()
      const start = startDate ? new Date(startDate) : new Date(now.getFullYear(), now.getMonth(), 1)
      const end = endDate ? new Date(endDate) : now

      // 获取订单收入
      const orders = await prisma.orders.findMany({
        where: {
          created_at: { gte: start, lte: end },
          status: { notIn: ['cancelled'] }
        }
      })

      // 获取记账收入记录
      const incomeRecords = await prisma.finance_records.findMany({
        where: {
          type: 'income',
          date: { gte: start, lte: end }
        }
      })

      // 对账逻辑
      const orderAmount = orders.reduce((sum, o) => sum + Number(o.total_amount) * 100, 0)
      const recordAmount = incomeRecords.reduce((sum, r) => sum + Number(r.amount) * 100, 0)

      const matched: any[] = []
      const unmatchedOrders: any[] = []
      const unmatchedRecords: any[] = []

      // 简单匹配：按金额和日期
      for (const order of orders) {
        const orderTime = order.created_at.toISOString().split('T')[0]
        const orderAmt = Number(order.total_amount) * 100

        const matchIdx = incomeRecords.findIndex(r => {
          const recordDate = r.date.toISOString().split('T')[0]
          const recordAmt = Number(r.amount) * 100
          return !r.matched && recordDate === orderTime && Math.abs(recordAmt - orderAmt) < 100 // 允许1元误差
        })

        if (matchIdx >= 0) {
          const matchedRecord = incomeRecords[matchIdx]
          matched.push({
            orderId: order.id,
            orderNo: order.orderNo,
            orderAmount: Math.round(orderAmt),
            recordId: matchedRecord.id,
            recordAmount: Math.round(Number(matchedRecord.amount) * 100),
            date: orderTime
          })
          // 标记为已匹配
          await prisma.finance_records.update({
            where: { id: matchedRecord.id },
            data: { matched: true, matched_order_id: order.id }
          })
          incomeRecords.splice(matchIdx, 1) // 移除已匹配的
        } else {
          unmatchedOrders.push({
            orderId: order.id,
            orderNo: order.order_no,
            amount: Math.round(orderAmt),
            date: orderTime
          })
        }
      }

      // 剩余的未匹配记账记录
      for (const record of incomeRecords) {
        if (!record.matched) {
          unmatchedRecords.push({
            recordId: record.id,
            amount: Math.round(Number(record.amount) * 100),
            date: record.date.toISOString().split('T')[0],
            source: record.source,
            description: record.description
          })
        }
      }

      const difference = orderAmount - recordAmount

      res.json({
        success: true,
        data: {
          period: { start: start.toISOString(), end: end.toISOString() },
          summary: {
            orderTotal: Math.round(orderAmount),
            recordTotal: Math.round(recordAmount),
            difference: Math.round(difference),
            matchedCount: matched.length,
            unmatchedOrderCount: unmatchedOrders.length,
            unmatchedRecordCount: unmatchedRecords.length
          },
          matched,
          unmatchedOrders,
          unmatchedRecords
        }
      })
    } catch (error) {
      console.error('自动对账失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

export default router
