// =============================================
// 三楼咖啡 API - 会员管理路由
// 版本: v1.0.0
// 日期: 2026-04-19
// =============================================

import { Router, Request, Response } from 'express'
import { PrismaClient } from '@prisma/client'
import { body, validationResult } from 'express-validator'

const router = Router()
const prisma = new PrismaClient()

// 中间件
const validate = (req: Request, res: Response, next: Function) => {
  const errors = validationResult(req)
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() })
  }
  next()
}

// =============================================
// GET /api/members - 获取会员列表
// =============================================
router.get('/', async (req: Request, res: Response) => {
  try {
    const { page = 1, limit = 20, keyword, level, tag } = req.query
    
    const where: any = {}
    if (keyword) {
      where.OR = [
        { name: { contains: keyword as string, mode: 'insensitive' } },
        { phone: { contains: keyword as string } }
      ]
    }
    if (level) where.level = level
    if (tag) where.tags = { has: tag as string }

    const [members, total] = await Promise.all([
      prisma.members.findMany({
        where,
        skip: (Number(page) - 1) * Number(limit),
        take: Number(limit),
        orderBy: { created_at: 'desc' },
        include: {
          _count: { select: { orders: true } }
        }
      }),
      prisma.members.count({ where })
    ])

    res.json({
      success: true,
      data: {
        list: members,
        pagination: {
          page: Number(page),
          limit: Number(limit),
          total,
          pages: Math.ceil(total / Number(limit))
        }
      }
    })
  } catch (error) {
    console.error('获取会员列表失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// GET /api/members/:id - 获取会员详情
// =============================================
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    
    const member = await prisma.members.findUnique({
      where: { id },
      include: {
        orders: {
          take: 10,
          orderBy: { created_at: 'desc' },
          include: { items: { include: { product: true } } }
        },
        transactions: {
          take: 20,
          orderBy: { created_at: 'desc' }
        },
        _count: { select: { orders: true } }
      }
    })

    if (!member) {
      return res.status(404).json({ success: false, message: '会员不存在' })
    }

    res.json({ success: true, data: member })
  } catch (error) {
    console.error('获取会员详情失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/members - 创建会员
// =============================================
router.post('/',
  [
    body('phone').isMobilePhone('zh-CN').withMessage('请输入正确的手机号'),
    body('name').optional().isLength({ min: 2, max: 50 })
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { phone, name, birthday, level, tags, balance, points } = req.body

      // 检查手机号是否已存在
      const existing = await prisma.members.findUnique({ where: { phone } })
      if (existing) {
        return res.status(400).json({ 
          success: false, 
          message: '该手机号已注册',
          data: existing 
        })
      }

      const member = await prisma.members.create({
        data: {
          phone,
          name,
          birthday: birthday ? new Date(birthday) : null,
          level: level || 'bronze',
          tags: tags || [],
          balance: balance || 0,
          points: points || 0
        }
      })

      res.status(201).json({ success: true, data: member })
    } catch (error) {
      console.error('创建会员失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// PUT /api/members/:id - 更新会员
// =============================================
router.put('/:id',
  [
    body('name').optional().isLength({ min: 2, max: 50 }),
    body('level').optional().isIn(['bronze', 'silver', 'gold', 'diamond']),
    body('balance').optional().isNumeric(),
    body('points').optional().isInt({ min: 0 })
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const { name, avatarUrl, level, birthday, tags } = req.body

      const member = await prisma.members.update({
        where: { id },
        data: {
          ...(name && { name }),
          ...(avatarUrl !== undefined && { avatarUrl }),
          ...(level && { level }),
          ...(birthday && { birthday: new Date(birthday) }),
          ...(tags && { tags })
        }
      })

      res.json({ success: true, data: member })
    } catch (error) {
      console.error('更新会员失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/members/:id/balance - 调整会员余额
// =============================================
router.post('/:id/balance',
  [
    body('amount').isNumeric().withMessage('金额必须是数字'),
    body('type').isIn(['recharge', 'consume', 'adjust', 'gift']).withMessage('类型无效')
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const { amount, type, notes, orderId } = req.body

      const member = await prisma.members.findUnique({ where: { id } })
      if (!member) {
        return res.status(404).json({ success: false, message: '会员不存在' })
      }

      const amountNum = Number(amount)
      const newBalance = type === 'consume' 
        ? member.balance.toNumber() - amountNum 
        : member.balance.toNumber() + amountNum

      if (newBalance < 0) {
        return res.status(400).json({ success: false, message: '余额不足' })
      }

      // 开启事务
      const result = await prisma.$transaction(async (tx) => {
        // 更新会员余额
        const updatedMember = await tx.member.update({
          where: { id },
          data: { balance: newBalance }
        })

        // 记录变动
        const transaction = await tx.transaction.create({
          data: {
            memberId: id,
            type,
            amount: amountNum,
            balanceBefore: member.balance,
            balanceAfter: newBalance,
            orderId,
            notes
          }
        })

        return { member: updatedMember, transaction }
      })

      res.json({ 
        success: true, 
        data: {
          balance: result.member.balance,
          transaction: result.transaction
        }
      })
    } catch (error) {
      console.error('调整余额失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/members/openid/:openid - 根据OpenID查询
// =============================================
router.get('/openid/:openid', async (req: Request, res: Response) => {
  try {
    const { openid } = req.params
    
    const member = await prisma.members.findUnique({
      where: { openid },
      include: {
        _count: { select: { orders: true } }
      }
    })

    if (!member) {
      return res.status(404).json({ success: false, message: '会员不存在' })
    }

    res.json({ success: true, data: member })
  } catch (error) {
    console.error('OpenID查询失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// GET /api/members/phone/:phone - 根据手机号查询
// =============================================
router.get('/phone/:phone', async (req: Request, res: Response) => {
  try {
    const { phone } = req.params
    
    const member = await prisma.members.findUnique({
      where: { phone },
      include: {
        _count: { select: { orders: true } }
      }
    })

    if (!member) {
      return res.status(404).json({ success: false, message: '会员不存在' })
    }

    res.json({ success: true, data: member })
  } catch (error) {
    console.error('手机号查询失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// DELETE /api/members/:id - 删除会员
// =============================================
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    
    // 检查是否有未完成的订单
    const hasActiveOrders = await prisma.orders.findFirst({
      where: { 
        memberId: id,
        status: { in: ['pending', 'confirmed', 'preparing', 'ready'] }
      }
    })

    if (hasActiveOrders) {
      return res.status(400).json({ 
        success: false, 
        message: '该会员有未完成的订单，无法删除' 
      })
    }

    await prisma.members.delete({ where: { id } })
    res.json({ success: true, message: '会员已删除' })
  } catch (error) {
    console.error('删除会员失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// GET /api/members/:id/points-history - 获取积分变动历史
// =============================================
router.get('/:id/points-history', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const { limit = '20', offset = '0' } = req.query

    const member = await prisma.members.findUnique({ where: { id } })
    if (!member) {
      return res.status(404).json({ success: false, message: '会员不存在' })
    }

    // 查询积分相关交易（reward=获得积分, consume=消费积分）
    const transactions = await prisma.transactions.findMany({
      where: {
        memberId: id,
        type: { in: ['reward', 'consume', 'points_earn', 'points_redeem'] }
      },
      orderBy: { created_at: 'desc' },
      take: Number(limit),
      skip: Number(offset)
    })

    res.json({
      success: true,
      data: {
        currentPoints: member.points,
        history: transactions.map(t => ({
          id: t.id,
          type: t.type,
          amount: t.amount.toString(),
          notes: t.notes,
          orderId: t.orderId,
          createdAt: t.createdAt
        }))
      }
    })
  } catch (error) {
    console.error('获取积分历史失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/members/:id/points - 调整会员积分
// =============================================
router.post('/:id/points',
  [
    body('amount').isInt({ min: -99999, max: 99999 }).withMessage('积分数无效'),
    body('type').isIn(['reward', 'consume', 'points_earn', 'points_redeem']).withMessage('类型无效')
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const { amount, type, notes, orderId } = req.body

      const member = await prisma.members.findUnique({ where: { id } })
      if (!member) {
        return res.status(404).json({ success: false, message: '会员不存在' })
      }

      const amountNum = Number(amount)
      const isEarning = amountNum > 0
      const newPoints = isEarning
        ? member.points + amountNum
        : member.points - Math.abs(amountNum)

      if (newPoints < 0) {
        return res.status(400).json({ success: false, message: '积分不足' })
      }

      const result = await prisma.$transaction(async (tx) => {
        const updatedMember = await tx.member.update({
          where: { id },
          data: { points: newPoints }
        })

        const transaction = await tx.transaction.create({
          data: {
            memberId: id,
            type: type,
            amount: amountNum,
            balanceBefore: member.points,
            balanceAfter: newPoints,
            orderId,
            notes
          }
        })

        return { member: updatedMember, transaction }
      })

      res.json({
        success: true,
        data: {
          points: result.member.points,
          transaction: { id: result.transaction.id, amount: result.transaction.amount.toString() }
        }
      })
    } catch (error) {
      console.error('调整积分失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

export default router
