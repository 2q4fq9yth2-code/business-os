import { Router, Request, Response } from 'express'
import { body, query, validationResult } from 'express-validator'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()
const router = Router()

const validate = (req: Request, res: Response, next: Function) => {
  const errors = validationResult(req)
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() })
  }
  next()
}

// =============================================
// GET /api/coupons - 查询可用优惠券
// =============================================
router.get('/',
  [
    query('memberId').optional().isUUID(),
    query('orderAmount').optional().isNumeric(),
    query('code').optional().isString()
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { memberId, orderAmount, code, status = 'active' } = req.query

      const now = new Date()

      const where: any = {}

      // 按优惠码精确查找
      if (code) {
        where.code = code as string
      } else {
        where.status = status
        // 未过期的
        where.OR = [
          { validUntil: null },
          { validUntil: { gte: now } }
        ]
        // 有剩余数量的
        where.usedCount = { lt: prisma.coupon.fields.usedCount || undefined }
      }

      const coupons = await prisma.coupon.findMany({
        where,
        orderBy: { createdAt: 'desc' }
      })

      // 如果有会员ID，过滤适用等级
      let memberLevel = ''
      if (memberId) {
        const member = await prisma.member.findUnique({ where: { id: memberId as string } })
        memberLevel = member?.level || ''
      }

      // 检查每个券是否可用于当前订单
      const orderAmountNum = Number(orderAmount) || 0

      const usableCoupons = coupons
        .filter(coupon => {
          // 会员等级过滤
          if (coupon.memberLevels && !coupon.memberLevels.includes(memberLevel)) {
            return false
          }
          // 最低消费过滤
          if (coupon.minAmount && orderAmountNum < coupon.minAmount.toNumber()) {
            return false
          }
          return true
        })
        .map(coupon => ({
          id: coupon.id,
          code: coupon.code,
          name: coupon.name,
          type: coupon.type,
          value: coupon.value.toString(),
          minAmount: coupon.minAmount.toString(),
          maxDiscount: coupon.maxDiscount?.toString() || null,
          validFrom: coupon.validFrom,
          validUntil: coupon.validUntil,
          status: coupon.status
        }))

      res.json({ success: true, data: { coupons: usableCoupons, total: usableCoupons.length } })
    } catch (error) {
      console.error('查询优惠券失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/coupons/validate - 验证优惠券是否可用
// =============================================
router.post('/validate',
  [
    body('code').isString().notEmpty().withMessage('优惠码不能为空'),
    body('orderAmount').isNumeric().withMessage('订单金额无效'),
    body('memberId').optional().isUUID()
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { code, orderAmount, memberId } = req.body
      const now = new Date()

      const coupon = await prisma.coupon.findUnique({ where: { code: code.toUpperCase() } })

      if (!coupon) {
        return res.status(404).json({ success: false, message: '优惠券不存在' })
      }

      if (coupon.status !== 'active') {
        return res.status(400).json({ success: false, message: '优惠券已停用' })
      }

      if (coupon.validFrom && coupon.validFrom > now) {
        return res.status(400).json({ success: false, message: '优惠券尚未生效' })
      }

      if (coupon.validUntil && coupon.validUntil < now) {
        return res.status(400).json({ success: false, message: '优惠券已过期' })
      }

      if (coupon.usedCount >= coupon.totalCount) {
        return res.status(400).json({ success: false, message: '优惠券已用完' })
      }

      const orderAmountNum = Number(orderAmount)
      if (orderAmountNum < coupon.minAmount.toNumber()) {
        return res.status(400).json({
          success: false,
          message: `订单金额需满¥${coupon.minAmount.toNumber()}才可用`
        })
      }

      // 计算优惠金额
      let discountAmount = coupon.value.toNumber()
      if (coupon.type === 'percent') {
        discountAmount = (orderAmountNum * discountAmount / 100)
        if (coupon.maxDiscount && discountAmount > coupon.maxDiscount.toNumber()) {
          discountAmount = coupon.maxDiscount.toNumber()
        }
      }

      res.json({
        success: true,
        data: {
          couponId: coupon.id,
          code: coupon.code,
          name: coupon.name,
          type: coupon.type,
          discountAmount: Math.round(discountAmount * 100) / 100,
          originalAmount: orderAmountNum,
          finalAmount: Math.max(0, orderAmountNum - discountAmount)
        }
      })
    } catch (error) {
      console.error('验证优惠券失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/coupons/use - 使用优惠券
// =============================================
router.post('/use',
  [
    body('code').isString().notEmpty().withMessage('优惠码不能为空'),
    body('orderId').isUUID().withMessage('订单ID无效'),
    body('memberId').optional().isUUID(),
    body('discountAmount').isNumeric().withMessage('优惠金额无效')
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { code, orderId, memberId, discountAmount } = req.body

      const coupon = await prisma.coupon.findUnique({ where: { code: code.toUpperCase() } })
      if (!coupon) {
        return res.status(404).json({ success: false, message: '优惠券不存在' })
      }

      if (coupon.usedCount >= coupon.totalCount) {
        return res.status(400).json({ success: false, message: '优惠券已用完' })
      }

      // 记录使用
      const usage = await prisma.couponUsage.create({
        data: {
          couponId: coupon.id,
          memberId: memberId || null,
          orderId,
          discountAmount
        }
      })

      // 更新已使用数量
      await prisma.coupon.update({
        where: { id: coupon.id },
        data: { usedCount: { increment: 1 } }
      })

      res.json({
        success: true,
        data: {
          usageId: usage.id,
          couponId: coupon.id,
          discountAmount
        }
      })
    } catch (error) {
      console.error('使用优惠券失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/coupons - 创建优惠券
// =============================================
router.post('/',
  [
    body('code').isString().notEmpty().withMessage('优惠码不能为空'),
    body('name').isString().notEmpty().withMessage('名称不能为空'),
    body('type').isIn(['fixed', 'percent']).withMessage('类型无效'),
    body('value').isNumeric().withMessage('优惠值无效')
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const {
        code, name, type, value, minAmount = 0,
        maxDiscount, totalCount = 100, perUserLimit = 1,
        validFrom, validUntil, memberLevels, categories, notes
      } = req.body

      const existing = await prisma.coupon.findUnique({ where: { code: code.toUpperCase() } })
      if (existing) {
        return res.status(400).json({ success: false, message: '优惠码已存在' })
      }

      const coupon = await prisma.coupon.create({
        data: {
          code: code.toUpperCase(),
          name,
          type,
          value,
          minAmount: minAmount || 0,
          maxDiscount: maxDiscount || null,
          totalCount: totalCount || 100,
          perUserLimit: perUserLimit || 1,
          validFrom: validFrom ? new Date(validFrom) : null,
          validUntil: validUntil ? new Date(validUntil) : null,
          memberLevels: memberLevels || '',
          categories: categories || '',
          notes: notes || null
        }
      })

      res.json({ success: true, data: coupon })
    } catch (error) {
      console.error('创建优惠券失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

export default router
