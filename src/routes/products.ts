// =============================================
// 三楼咖啡 API - 产品管理路由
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
// GET /api/products - 获取产品列表
// =============================================
router.get('/', async (req: Request, res: Response) => {
  try {
    const { category, subcategory, isActive, keyword, featured, sortBy = 'sort_order' } = req.query
    
    const where: any = {}
    if (category) where.category = category
    if (subcategory) where.subcategory = subcategory
    if (isActive !== undefined) where.is_active = isActive === 'true'
    if (featured !== undefined) where.is_featured = featured === 'true'
    if (keyword) {
      where.OR = [
        { name: { contains: keyword as string, mode: 'insensitive' } },
        { name_en: { contains: keyword as string, mode: 'insensitive' } },
        { description: { contains: keyword as string, mode: 'insensitive' } }
      ]
    }

    const orderBy: any = {}
    if (sortBy === 'price_asc') orderBy.price = 'asc'
    else if (sortBy === 'price_desc') orderBy.price = 'desc'
    else orderBy.sort_order = 'asc'

    const [products, total] = await Promise.all([
      prisma.products.findMany({
        where,
        orderBy,
        include: {
          product_variants: { where: { is_default: true } },
          product_addons: true,
          _count: { select: { order_items: true } }
        }
      }),
      prisma.products.count({ where })
    ])

    res.json({
      success: true,
      data: {
        list: products,
        pagination: { total }
      }
    })
  } catch (error) {
    console.error('获取产品列表失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// GET /api/products/categories - 获取产品分类
// =============================================
router.get('/categories', async (req: Request, res: Response) => {
  try {
    const categories = await prisma.products.groupBy({
      by: ['category', 'subcategory'],
      where: { is_active: true },
      _count: { category: true }
    })

    // 整理成分组结构
    const grouped: Record<string, { count: number; subcategories: string[] }> = {}
    for (const cat of categories) {
      if (!grouped[cat.category]) {
        grouped[cat.category] = { count: 0, subcategories: [] }
      }
      grouped[cat.category].count += cat._count.category
      if (cat.subcategory) {
        grouped[cat.category].subcategories.push(cat.subcategory)
      }
    }

    res.json({ success: true, data: grouped })
  } catch (error) {
    console.error('获取分类失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// GET /api/products/:id - 获取产品详情
// =============================================
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    
    const product = await prisma.products.findUnique({
      where: { id },
      include: {
        product_variants: true,
        product_addons: true
      }
    })

    if (!product) {
      return res.status(404).json({ success: false, message: '产品不存在' })
    }

    res.json({ success: true, data: product })
  } catch (error) {
    console.error('获取产品详情失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/products - 创建产品
// =============================================
router.post('/',
  [
    body('name').notEmpty().withMessage('产品名称不能为空'),
    body('category').notEmpty().withMessage('产品分类不能为空'),
    body('price').isNumeric().withMessage('价格必须是数字')
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { name, nameEn: nameEnBody, category, subcategory, price, costPrice, description, imageUrl, variants, addons } = req.body

      const product = await prisma.$transaction(async (tx) => {
        // 创建产品
        const created = await tx.product.create({
          data: {
            name,
            name_en: nameEnBody,
            category,
            subcategory,
            price,
            cost_price: costPrice,
            description,
            image_url: imageUrl,
            product_variants: variants?.length 
              ? { create: variants } 
              : undefined
          }
        })

        // 创建加料
        if (addons?.length) {
          await tx.product_addons.createMany({
            data: addons.map((a: any) => ({
              product_id: created.id,
              name: a.name,
              price: a.price,
              cost_price: a.costPrice || 0
            }))
          })
        }

        return created
      })

      res.status(201).json({ success: true, data: product })
    } catch (error) {
      console.error('创建产品失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// PUT /api/products/:id - 更新产品
// =============================================
router.put('/:id',
  [
    body('name').optional().notEmpty(),
    body('price').optional().isNumeric(),
    body('isActive').optional().isBoolean()
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const updateData = req.body

      const product = await prisma.products.update({
        where: { id },
        data: updateData
      })

      res.json({ success: true, data: product })
    } catch (error) {
      console.error('更新产品失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// PUT /api/products/:id/variants - 更新产品规格
// =============================================
router.put('/:id/variants', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const { variants } = req.body

    await prisma.$transaction(async (tx) => {
      // 删除旧的规格
      await tx.product_variants.deleteMany({ where: { product_id: id } })
      
      // 创建新的规格
      if (variants?.length) {
        await tx.product_variants.createMany({
          data: variants.map((v: any) => ({
            product_id: id,
            name: v.name,
            price_modifier: v.priceModifier || 0,
            is_default: v.isDefault || false
          }))
        })
      }
    })

    const updated = await prisma.products.findUnique({
      where: { id },
      include: { product_variants: true, product_addons: true }
    })

    res.json({ success: true, data: updated })
  } catch (error) {
    console.error('更新规格失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// DELETE /api/products/:id - 删除产品
// =============================================
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    
    // 检查是否有订单使用该产品
    const hasOrders = await prisma.order_items.findFirst({
      where: { product_id: id }
    })

    if (hasOrders) {
      // 软删除 - 设为不活跃
      await prisma.products.update({
        where: { id },
        data: { is_active: false }
      })
      return res.json({ 
        success: true, 
        message: '产品有关联订单，已设为下架状态' 
      })
    }

    await prisma.products.delete({ where: { id } })
    res.json({ success: true, message: '产品已删除' })
  } catch (error) {
    console.error('删除产品失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

export default router
