import { Router, Request, Response } from 'express'
import { body, validationResult } from 'express-validator'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

const router = Router()

// =============================================
// GET /api/bom/product/:productId - 获取产品物料清单
// =============================================
router.get('/product/:productId', async (req: Request, res: Response) => {
  try {
    const { productId } = req.params
    
    const bomItems = await prisma.productsOM.findMany({
      where: { productId },
      include: {
        inventory: {
          select: {
            id: true,
            name: true,
            category: true,
            unit: true,
            currentStock: true,
            minStock: true
          }
        }
      },
      orderBy: { createdAt: 'asc' }
    })
    
    res.json({ success: true, data: bomItems })
  } catch (error) {
    console.error('获取BOM失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/bom - 添加物料项
// =============================================
router.post('/',
  [
    body('productId').notEmpty().withMessage('产品ID必填'),
    body('inventoryId').notEmpty().withMessage('原料ID必填'),
    body('quantity').isNumeric().withMessage('数量必须是数字'),
    body('unit').notEmpty().withMessage('单位必填')
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req)
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() })
    }
    
    try {
      const { productId, inventoryId, quantity, unit, notes } = req.body
      
      // 检查是否已存在
      const existing = await prisma.productsOM.findUnique({
        where: {
          productId_inventoryId: { productId, inventoryId }
        }
      })
      
      if (existing) {
        return res.status(400).json({ 
          success: false, 
          message: '该产品已关联此原料，请使用PUT更新' 
        })
      }
      
      const bomItem = await prisma.productsOM.create({
        data: {
          productId,
          inventoryId,
          quantity: Number(quantity),
          unit,
          notes
        },
        include: {
          inventory: { select: { name: true, unit: true } }
        }
      })
      
      res.json({ success: true, data: bomItem })
    } catch (error) {
      console.error('添加BOM失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// PUT /api/bom/:id - 更新物料项
// =============================================
router.put('/:id',
  [
    body('quantity').optional().isNumeric(),
    body('unit').optional().notEmpty()
  ],
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const { quantity, unit, notes } = req.body
      
      const updated = await prisma.productsOM.update({
        where: { id },
        data: {
          ...(quantity !== undefined && { quantity: Number(quantity) }),
          ...(unit && { unit }),
          ...(notes !== undefined && { notes })
        }
      })
      
      res.json({ success: true, data: updated })
    } catch (error) {
      console.error('更新BOM失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// DELETE /api/bom/:id - 删除物料项
// =============================================
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    
    await prisma.productsOM.delete({ where: { id } })
    res.json({ success: true, message: '已删除' })
  } catch (error) {
    console.error('删除BOM失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/bom/consume - 销售出库（按产品扣减库存）
// =============================================
router.post('/consume',
  [
    body('productId').notEmpty().withMessage('产品ID必填'),
    body('quantity').isInt({ min: 1 }).withMessage('数量必须是正整数'),
    body('orderId').optional().isString()
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req)
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() })
    }
    
    try {
      const { productId, quantity, orderId, notes } = req.body
      
      // 获取产品BOM
      const bomItems = await prisma.productsOM.findMany({
        where: { productId },
        include: { inventory: true }
      })
      
      if (bomItems.length === 0) {
        return res.status(400).json({ 
          success: false, 
          message: '该产品未配置物料清单，无法自动扣减' 
        })
      }
      
      // 检查库存是否充足
      for (const item of bomItems) {
        const requiredQty = Number(item.quantity) * quantity
        if (Number(item.inventory.currentStock) < requiredQty) {
          return res.status(400).json({
            success: false,
            message: `${item.inventory.name} 库存不足，需要 ${requiredQty}${item.unit}，当前 ${item.inventory.currentStock}${item.inventory.unit}`
          })
        }
      }
      
      // 交互式事务扣减
      const results = await prisma.$transaction(async (tx) => {
        const logs = []
        for (const item of bomItems) {
          const consumeQty = Number(item.quantity) * quantity
          const beforeStock = Number(item.inventory.currentStock)
          const afterStock = beforeStock - consumeQty

          await tx.inventory.update({
            where: { id: item.inventoryId },
            data: { currentStock: afterStock }
          })

          const log = await tx.inventoryLog.create({
            data: {
              inventoryId: item.inventoryId,
              type: 'consume',
              quantity: consumeQty,
              beforeStock,
              afterStock,
              orderId: orderId || null,
              notes: notes || `销售出库 - 产品x${quantity}`
            }
          })
          logs.push({
            inventory: item.inventory.name,
            quantity: consumeQty,
            unit: item.unit,
            logId: log.id
          })
        }
        return logs
      })
      
      res.json({ 
        success: true, 
        data: {
          consumedItems: results,
          totalItems: results.length
        }
      })
    } catch (error) {
      console.error('销售出库失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/bom/inventory/:inventoryId - 查询原料关联的产品
// =============================================
router.get('/inventory/:inventoryId', async (req: Request, res: Response) => {
  try {
    const { inventoryId } = req.params
    
    const bomItems = await prisma.productsOM.findMany({
      where: { inventoryId },
      include: {
        product: {
          select: { id: true, name: true, category: true, price: true }
        }
      }
    })
    
    res.json({ success: true, data: bomItems })
  } catch (error) {
    console.error('查询原料关联产品失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

export default router
