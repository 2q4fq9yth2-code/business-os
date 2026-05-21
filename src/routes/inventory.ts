// =============================================
// 三楼咖啡 API - 库存管理路由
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

// =============================================
// GET /api/inventory - 获取库存列表
// =============================================
router.get('/', async (req: Request, res: Response) => {
  try {
    const { category, keyword, lowStock } = req.query
    
    const where: any = {}
    if (category) where.category = category
    if (keyword) {
      where.name = { contains: keyword as string, mode: 'insensitive' }
    }
    // 低库存过滤：先获取后过滤（Prisma 不支持跨字段 compare）
    let inventory = await prisma.inventory.findMany({
      where,
      orderBy: { updated_at: 'desc' },
      include: {
        _count: { select: { inventory_logs: true } }
      }
    })

    if (lowStock === 'true') {
      inventory = inventory.filter(i => i.current_stock.toNumber() <= i.min_stock.toNumber() || i.current_stock.toNumber() < 0.1)
    }

    // 计算库存预警
    const withAlert = inventory.map(item => ({
      ...item,
      isLowStock: item.current_stock.toNumber() <= item.min_stock.toNumber(),
      stockPercent: item.min_stock.toNumber() > 0 
        ? Math.round((item.current_stock.toNumber() / item.min_stock.toNumber()) * 100) 
        : 100
    }))

    res.json({ success: true, data: withAlert })
  } catch (error) {
    console.error('获取库存列表失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// GET /api/inventory/alerts - 库存预警列表
// =============================================
router.get('/alerts', async (req: Request, res: Response) => {
  try {
    // Fetch all active items, then filter by threshold in JS
    const allItems = await prisma.inventory.findMany({
      orderBy: { category: 'asc' }
    })

    const alerts = allItems.filter(item => {
      const current = item.current_stock.toNumber()
      const min = item.min_stock.toNumber()
      const isAlert = current <= 0 || current <= min
      return isAlert
    })

    const formatted = alerts
      .sort((a, b) => a.current_stock.toNumber() - b.current_stock.toNumber())
      .map(item => ({
      id: item.id,
      name: item.name,
      category: item.category,
      current_stock: item.current_stock.toNumber(),
      min_stock: item.min_stock.toNumber(),
      unit: item.unit,
      supplier: item.supplier,
      shortage: item.min_stock.toNumber() - item.current_stock.toNumber(),
      urgency: item.current_stock.toNumber() <= 0 ? 'critical' 
        : item.current_stock.toNumber() <= item.min_stock.toNumber() * 0.5 ? 'high' 
        : 'normal'
    }))

    res.json({ 
      success: true, 
      data: formatted,
      summary: {
        total: formatted.length,
        critical: formatted.filter(i => i.urgency === 'critical').length,
        high: formatted.filter(i => i.urgency === 'high').length
      }
    })
  } catch (error: any) {
    console.error('获取库存预警失败:', error)
    res.status(500).json({ success: false, message: error.message || '服务器错误' })
  }
})

// =============================================
// GET /api/inventory/:id - 获取库存详情
// =============================================
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    
    const item = await prisma.inventory.findUnique({
      where: { id },
      include: {
        logs: {
          take: 50,
          orderBy: { updated_at: 'desc' }
        }
      }
    })

    if (!item) {
      return res.status(404).json({ success: false, message: '库存项不存在' })
    }

    res.json({ success: true, data: item })
  } catch (error) {
    console.error('获取库存详情失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/inventory - 创建库存项
// =============================================
router.post('/',
  [
    body('name').notEmpty().withMessage('名称不能为空'),
    body('unit').notEmpty().withMessage('单位不能为空'),
    body('current_stock').isNumeric().withMessage('库存数量必须是数字')
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { name, category, unit, current_stock, min_stock, costPrice, supplier } = req.body

      const item = await prisma.inventory.create({
        data: {
          name,
          category: category || 'other',
          unit,
          current_stock,
          min_stock: min_stock || 0,
          cost_price: costPrice,
          supplier
        }
      })

      // 记录入库日志
      await prisma.inventoryLog.create({
        data: {
          inventory_id: item.id,
          type: 'purchase',
          quantity: current_stock,
          before_stock: 0,
          after_stock: current_stock,
          notes: '初始库存'
        }
      })

      res.status(201).json({ success: true, data: item })
    } catch (error) {
      console.error('创建库存项失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/inventory/:id/restock - 库存入库
// =============================================
router.post('/:id/restock',
  [
    body('quantity').isNumeric().withMessage('数量必须是数字'),
    body('quantity').custom(v => v > 0).withMessage('数量必须大于0')
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const { quantity, notes, supplier } = req.body

      const item = await prisma.inventory.findUnique({ where: { id } })
      if (!item) {
        return res.status(404).json({ success: false, message: '库存项不存在' })
      }

      const beforeStock = item.current_stock.toNumber()
      const afterStock = beforeStock + quantity

      const [updatedItem, log] = await prisma.$transaction([
        prisma.inventory.update({
          where: { id },
          data: { 
            current_stock: afterStock,
            supplier: supplier || item.supplier,
            last_restock_at: new Date()
          }
        }),
        prisma.inventoryLog.create({
          data: {
            inventory_id: id,
            type: 'purchase',
            quantity,
            before_stock: beforeStock,
            after_stock: afterStock,
            notes
          }
        })
      ])

      res.json({ 
        success: true, 
        data: {
          item: updatedItem,
          log
        }
      })
    } catch (error) {
      console.error('入库失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/inventory/:id/consume - 库存消耗
// =============================================
router.post('/:id/consume',
  [
    body('quantity').isNumeric().withMessage('数量必须是数字'),
    body('orderId').optional().isUUID()
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const { quantity, orderId, notes } = req.body

      const item = await prisma.inventory.findUnique({ where: { id } })
      if (!item) {
        return res.status(404).json({ success: false, message: '库存项不存在' })
      }

      const beforeStock = item.current_stock.toNumber()
      const afterStock = beforeStock - quantity

      if (afterStock < 0) {
        return res.status(400).json({ 
          success: false, 
          message: `库存不足，当前剩余 ${beforeStock}${item.unit}` 
        })
      }

      const [updatedItem, log] = await prisma.$transaction([
        prisma.inventory.update({
          where: { id },
          data: { current_stock: afterStock }
        }),
        prisma.inventoryLog.create({
          data: {
            inventory_id: id,
            type: 'consume',
            quantity: -quantity,
            before_stock: beforeStock,
            after_stock: afterStock,
            orderId,
            notes
          }
        })
      ])

      // 检查是否触发预警
      if (afterStock <= item.min_stock.toNumber()) {
        // TODO: 发送预警通知
        console.log(`⚠️ 库存预警: ${item.name} 剩余 ${afterStock}${item.unit}`)
      }

      res.json({ 
        success: true, 
        data: {
          item: updatedItem,
          log,
          alert: afterStock <= item.min_stock.toNumber() 
            ? { triggered: true, message: `库存低于警戒线，当前剩余 ${afterStock}${item.unit}` }
            : { triggered: false }
        }
      })
    } catch (error) {
      console.error('消耗库存失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// POST /api/inventory/:id/adjust - 库存调整(盘点)
// =============================================
router.post('/:id/adjust',
  [
    body('newStock').isNumeric().withMessage('新库存必须是数字'),
    body('reason').notEmpty().withMessage('调整原因不能为空')
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const { newStock, reason } = req.body

      const item = await prisma.inventory.findUnique({ where: { id } })
      if (!item) {
        return res.status(404).json({ success: false, message: '库存项不存在' })
      }

      const beforeStock = item.current_stock.toNumber()
      const quantity = newStock - beforeStock
      const type = quantity > 0 ? 'adjust' : 'waste'
      const absQuantity = Math.abs(quantity)

      const [updatedItem, log] = await prisma.$transaction([
        prisma.inventory.update({
          where: { id },
          data: { current_stock: newStock }
        }),
        prisma.inventoryLog.create({
          data: {
            inventory_id: id,
            type,
            quantity: quantity > 0 ? absQuantity : -absQuantity,
            before_stock: beforeStock,
            after_stock: newStock,
            notes: `[盘点调整] ${reason}`
          }
        })
      ])

      res.json({ 
        success: true, 
        data: {
          item: updatedItem,
          log,
          diff: quantity
        }
      })
    } catch (error) {
      console.error('调整库存失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/inventory/logs - 库存变动日志
// =============================================
router.get('/logs/all', async (req: Request, res: Response) => {
  try {
    const { page = 1, limit = 50, type, inventoryId, startDate, endDate } = req.query
    
    const where: any = {}
    if (type) where.type = type
    if (inventoryId) where.inventory_id = inventoryId
    if (startDate || endDate) {
      where.created_at = {}
      if (startDate) where.created_at.gte = new Date(startDate as string)
      if (endDate) where.created_at.lte = new Date(endDate as string)
    }

    const [logs, total] = await Promise.all([
      prisma.inventoryLog.findMany({
        where,
        skip: (Number(page) - 1) * Number(limit),
        take: Number(limit),
        orderBy: { updated_at: 'desc' },
        include: {
          inventory: { select: { name: true, category: true, unit: true } }
        }
      }),
      prisma.inventoryLog.count({ where })
    ])

    res.json({
      success: true,
      data: {
        list: logs,
        pagination: {
          page: Number(page),
          limit: Number(limit),
          total,
          pages: Math.ceil(total / Number(limit))
        }
      }
    })
  } catch (error) {
    console.error('获取日志失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

export default router
