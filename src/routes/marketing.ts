/**
 * 营销活动 API
 * 涵盖：活动管理、优惠券、满减、新客礼、储值卡
 */

import { Router, Request, Response } from 'express'
import { body, query, validationResult } from 'express-validator'
import { PrismaClient } from '@prisma/client'
import crypto from 'crypto'

const prisma = new PrismaClient()
const router = Router()

const validate = (req: Request, res: Response, next: Function) => {
  const errors = validationResult(req)
  if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() })
  next()
}

// =============================================
// GET /api/marketing/campaigns - 营销活动列表
// =============================================
router.get('/campaigns',
  query('status').optional().isIn(['active', 'inactive', 'all']),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { status = 'all' } = req.query
      const now = new Date()

      let where: any = {}
      if (status === 'active') {
        where = {
          OR: [
            { validUntil: null },
            { validUntil: { gte: now } }
          ],
          isActive: true
        }
      } else if (status === 'inactive') {
        where = {
          OR: [
            { validUntil: { lt: now } },
            { isActive: false }
          ]
        }
      }

      const campaigns = await prisma.coupon.findMany({
        where,
        orderBy: { createdAt: 'desc' }
      })

      const formatted = campaigns.map(c => ({
        id: c.id,
        name: c.name,
        type: c.type,
        code: c.code,
        discountType: c.discountType,
        discountValue: c.discountValue,
        minOrderAmount: c.minOrderAmount,
        totalCount: c.totalCount,
        usedCount: c.usedCount,
        validFrom: c.validFrom,
        validUntil: c.validUntil,
        isActive: c.isActive,
        createdAt: c.createdAt
      }))

      res.json({ success: true, data: formatted })
    } catch (error) {
      console.error('获取营销活动失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/marketing/campaigns - 创建营销活动
// =============================================
router.post('/campaigns',
  body('name').isString().trim().notEmpty(),
  body('type').isIn(['coupon', 'discount', 'gift', 'stored']),
  body('discountType').optional().isIn(['fixed', 'percent']),
  body('discountValue').isNumeric(),
  body('minOrderAmount').optional().isNumeric(),
  body('totalCount').optional().isInt({ min: 1 }),
  body('validFrom').optional().isISO8601(),
  body('validUntil').optional().isISO8601(),
  body('applicableTypes').optional().isArray(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const {
        name, type, discountType = 'fixed', discountValue,
        minOrderAmount = 0, totalCount = 100,
        validFrom, validUntil, applicableTypes,
        applicableProducts, applicableCategories
      } = req.body

      // 生成优惠码
      const code = req.body.code || `CAMP${crypto.randomBytes(3).toString('hex').toUpperCase()}`

      const campaign = await prisma.coupon.create({
        data: {
          name,
          code,
          type,
          discountType,
          discountValue: parseFloat(discountValue),
          minOrderAmount: parseFloat(minOrderAmount),
          totalCount: parseInt(totalCount),
          usedCount: 0,
          validFrom: validFrom ? new Date(validFrom) : new Date(),
          validUntil: validUntil ? new Date(validUntil) : null,
          applicableTypes: applicableTypes || ['all'],
          applicableProducts: applicableProducts || [],
          applicableCategories: applicableCategories || [],
          isActive: true,
          status: 'active'
        }
      })

      res.json({ success: true, message: '营销活动已创建', data: campaign })
    } catch (error) {
      console.error('创建营销活动失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// PUT /api/marketing/campaigns/:id - 更新营销活动
// =============================================
router.put('/campaigns/:id',
  body('name').optional().isString(),
  body('discountValue').optional().isNumeric(),
  body('minOrderAmount').optional().isNumeric(),
  body('totalCount').optional().isInt({ min: 0 }),
  body('validUntil').optional().isISO8601(),
  body('isActive').optional().isBoolean(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const updates = req.body

      const campaign = await prisma.coupon.update({
        where: { id },
        data: {
          ...(updates.name && { name: updates.name }),
          ...(updates.discountValue !== undefined && { discountValue: parseFloat(updates.discountValue) }),
          ...(updates.minOrderAmount !== undefined && { minOrderAmount: parseFloat(updates.minOrderAmount) }),
          ...(updates.totalCount !== undefined && { totalCount: parseInt(updates.totalCount) }),
          ...(updates.validUntil && { validUntil: new Date(updates.validUntil) }),
          ...(updates.isActive !== undefined && { isActive: updates.isActive })
        }
      })

      res.json({ success: true, message: '营销活动已更新', data: campaign })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/marketing/campaigns/:id/publish - 发布活动
// =============================================
router.post('/campaigns/:id/publish', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    await prisma.coupon.update({
      where: { id },
      data: { isActive: true, status: 'active' }
    })
    res.json({ success: true, message: '活动已发布' })
  } catch (error) {
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/marketing/campaigns/:id/stop - 停止活动
// =============================================
router.post('/campaigns/:id/stop', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    await prisma.coupon.update({
      where: { id },
      data: { isActive: false, status: 'inactive' }
    })
    res.json({ success: true, message: '活动已停止' })
  } catch (error) {
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// GET /api/marketing/coupons - 优惠券列表（兼容旧接口）
// =============================================
router.get('/coupons',
  query('memberId').optional().isUUID(),
  query('orderAmount').optional().isNumeric(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { memberId, orderAmount } = req.query
      const now = new Date()

      // 获取有效优惠券
      const coupons = await prisma.coupon.findMany({
        where: {
          status: 'active',
          isActive: true,
          OR: [
            { validUntil: null },
            { validUntil: { gte: now } }
          ],
          
        }
      })

      // 如果有订单金额，过滤出可用的
      let availableCoupons = coupons
      if (orderAmount) {
        const amount = parseFloat(orderAmount as string)
        availableCoupons = coupons.filter(c =>
          c.minOrderAmount === null || c.minOrderAmount === 0 || amount >= c.minOrderAmount
        )
      }

      // 如果有会员ID，检查等级限制
      if (memberId) {
        const member = await prisma.member.findUnique({ where: { id: memberId } })
        if (member) {
          // 根据会员等级过滤
          availableCoupons = availableCoupons.filter(c => {
            if (!c.applicableLevels || c.applicableLevels.length === 0) return true
            return c.applicableLevels.includes(member.level)
          })
        }
      }

      res.json({ success: true, data: availableCoupons })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/marketing/coupons - 发放优惠券给会员
// =============================================
router.post('/coupons',
  body('couponId').isUUID(),
  body('memberId').isUUID(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { couponId, memberId } = req.body

      // 检查优惠券是否可用
      const coupon = await prisma.coupon.findUnique({ where: { id: couponId } })
      if (!coupon) return res.status(404).json({ success: false, message: '优惠券不存在' })
      if (!coupon.isActive) return res.status(400).json({ success: false, message: '优惠券已停用' })
      if (coupon.usedCount >= coupon.totalCount) return res.status(400).json({ success: false, message: '优惠券已发完' })

      // 检查是否已发放
      const existing = await prisma.memberCoupon.findFirst({
        where: { couponId, memberId }
      })
      if (existing) return res.status(400).json({ success: false, message: '该会员已有此优惠券' })

      // 发放
      const memberCoupon = await prisma.memberCoupon.create({
        data: {
          couponId,
          memberId,
          status: 'unused',
          receivedAt: new Date()
        }
      })

      res.json({ success: true, message: '优惠券已发放', data: memberCoupon })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/marketing/coupons/:id/issue-batch - 批量发放优惠券
// =============================================
router.post('/coupons/:id/issue-batch',
  body('memberIds').isArray(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { id: couponId } = req.params
      const { memberIds } = req.body

      const coupon = await prisma.coupon.findUnique({ where: { id: couponId } })
      if (!coupon) return res.status(404).json({ success: false, message: '优惠券不存在' })

      const results = { success: 0, failed: 0, duplicates: 0 }
      for (const memberId of memberIds) {
        try {
          const existing = await prisma.memberCoupon.findFirst({
            where: { couponId, memberId }
          })
          if (existing) {
            results.duplicates++
            continue
          }
          await prisma.memberCoupon.create({
            data: { couponId, memberId, status: 'unused', receivedAt: new Date() }
          })
          results.success++
        } catch {
          results.failed++
        }
      }

      res.json({ success: true, message: `发放完成：成功 ${results.success}，重复 ${results.duplicates}，失败 ${results.failed}` })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/marketing/stored-cards - 储值卡列表
// =============================================
router.get('/stored-cards', async (req: Request, res: Response) => {
  try {
    const storedCards = await prisma.coupon.findMany({
      where: { type: 'stored' },
      orderBy: { createdAt: 'desc' }
    })
    res.json({ success: true, data: storedCards })
  } catch (error) {
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/marketing/stored-cards - 创建储值卡方案
// =============================================
router.post('/stored-cards',
  body('name').isString().trim().notEmpty(),
  body('denominations').isArray(),
  body('bonusRules').optional().isArray(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { name, denominations, bonusRules = [] } = req.body

      const card = await prisma.coupon.create({
        data: {
          name,
          code: `SC${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          type: 'stored',
          discountType: 'fixed',
          discountValue: 0,
          totalCount: 0,
          denominations: JSON.stringify(denominations),
          bonusRules: JSON.stringify(bonusRules),
          isActive: true,
          status: 'active'
        }
      })

      res.json({ success: true, message: '储值卡方案已创建', data: card })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/marketing/recharge - 会员充值（储值）
// =============================================
router.post('/recharge',
  body('memberId').isUUID(),
  body('amount').isNumeric(),
  body('bonusAmount').optional().isNumeric(),
  body('paymentMethod').optional().isIn(['wechat', 'alipay', 'cash']),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { memberId, amount, bonusAmount = 0, paymentMethod = 'wechat' } = req.body
      const totalAmount = parseFloat(amount) + parseFloat(bonusAmount)

      // 更新会员余额
      const member = await prisma.member.update({
        where: { id: memberId },
        data: { storedBalance: { increment: totalAmount } }
      })

      // 记录充值历史
      // 可以在 orders 表中用特殊订单类型记录，或新建 recharge 表
      const rechargeOrder = await prisma.orderscreate({
        data: {
          orderSn: `RC${Date.now()}${crypto.randomBytes(2).toString('hex')}`.toUpperCase(),
          memberId,
          orderType: 'recharge',
          payMethod: paymentMethod,
          totalAmount: parseFloat(amount),
          status: 'completed',
          note: `充值送 ${bonusAmount}`
        }
      })

      res.json({
        success: true,
        message: `充值成功，充值 ${amount} 元${bonusAmount > 0 ? `，赠送 ${bonusAmount} 元` : ''}`,
        data: {
          memberId,
          amount: parseFloat(amount),
          bonusAmount: parseFloat(bonusAmount),
          totalAmount,
          newBalance: member.storedBalance
        }
      })
    } catch (error) {
      console.error('会员充值失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/marketing/stats - 营销数据统计
// =============================================
router.get('/stats', async (req: Request, res: Response) => {
  try {
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

    // 优惠券统计
    const [totalCoupons, activeCoupons, usedCoupons] = await Promise.all([
      prisma.coupon.count({ where: { type: 'coupon' } }),
      prisma.coupon.count({ where: { type: 'coupon', isActive: true } }),
      prisma.coupon.aggregate({ where: { type: 'coupon' }, _sum: { usedCount: true } })
    ])

    // 发放统计（本月）
    const monthIssued = await prisma.memberCoupon.count({
      where: { receivedAt: { gte: monthStart } }
    })

    // 储值统计（本月）
    const monthRecharge = await prisma.ordersaggregate({
      where: { orderType: 'recharge', status: 'completed', createdAt: { gte: monthStart } },
      _sum: { totalAmount: true }
    })

    res.json({
      success: true,
      data: {
        coupons: {
          total: totalCoupons,
          active: activeCoupons,
          used: usedCoupons._sum.usedCount || 0,
          monthIssued
        },
        recharge: {
          monthAmount: (monthRecharge._sum.totalAmount || 0).toFixed(2),
          monthCount: monthIssued
        }
      }
    })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

export default router
