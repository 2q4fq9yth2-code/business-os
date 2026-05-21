import { Router, Request, Response } from 'express'
import { PrismaClient } from '@prisma/client'

const router = Router()
const prisma = new PrismaClient()

// POST /generate - 生成候选配方
router.post('/generate', async (req: Request, res: Response) => {
  try {
    const { count = 3, category = 'coffee', constraints = { maxCost: 1500, minMargin: 70 } } = req.body
    const { maxCost = 1500, minMargin = 70 } = constraints

    const products = await prisma.productsfindMany({
      where: { category, isActive: true },
      include: { orderItems: true, bomItems: true }
    })
    const inventory = await prisma.inventory.findMany({ where: { currentStock: { gt: 0 } } })

    const names = ['特调拿铁', '焦糖玛奇朵', '抹茶拿铁', '椰香拿铁', '海盐咖啡', '香草燕麦拿铁']
    const bases = ['浓缩', '美式', '冷萃']
    const candidates = []

    for (let i = 0; i < Math.min(count, names.length, inventory.length); i++) {
      const shuffled = [...inventory].sort(() => Math.random() - 0.5)
      const used = shuffled.slice(0, Math.min(3, shuffled.length))
      const costPrice = Math.round(used.reduce((s, inv) => s + (inv.costPrice?.toNumber() || 500) * (0.15 + Math.random() * 0.2), 0))
      const sellingPrice = Math.round(costPrice / (1 - (70 + Math.random() * 20) / 100))
      const margin = ((sellingPrice - costPrice) / sellingPrice) * 100
      const score = Math.round(margin * 0.4 + (1 - costPrice / maxCost) * 30 + 30)
      const inBudget = costPrice <= maxCost
      const meetsMargin = margin >= minMargin
      const issues: string[] = []
      if (!inBudget) issues.push(`成本${(costPrice/100).toFixed(0)}元超过上限${(maxCost/100).toFixed(0)}元`)
      if (!meetsMargin) issues.push(`毛利率${margin.toFixed(1)}%低于${minMargin}%要求`)

      candidates.push({
        name: names[i], category, base: bases[i % bases.length],
        costPrice, sellingPrice, grossMargin: margin.toFixed(1) + '%',
        ingredients: used.map(inv => ({
          name: inv.name,
          quantity: Math.round((0.15 + Math.random() * 0.2) * 100) + 'g',
          unit: inv.unit
        })),
        score: Math.min(99, Math.max(60, score)),
        issues: issues.length ? issues : undefined
      })
    }

    // Save to Recipe table
    for (const c of candidates) {
      await prisma.recipe.create({
        data: {
          name: c.name, category: c.category, baseType: c.base,
          costPrice: c.costPrice, sellingPrice: c.sellingPrice,
          ingredients: JSON.stringify(c.ingredients),
          isDraft: true, tags: ''
        }
      })
    }

    res.json({ success: true, data: { candidates } })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

// GET /recipes - 获取所有配方
router.get('/recipes', async (req: Request, res: Response) => {
  try {
    const { status } = req.query
    const recipes = await prisma.recipe.findMany({
      where: status === 'draft' ? { isDraft: true } : status === 'published' ? { isDraft: false } : undefined,
      orderBy: { createdAt: 'desc' }
    })
    res.json({ success: true, data: recipes })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

// GET /recipes/:id - 获取单个配方
router.get('/recipes/:id', async (req: Request, res: Response) => {
  try {
    const recipe = await prisma.recipe.findUnique({ where: { id: req.params.id } })
    if (!recipe) return res.status(404).json({ success: false, message: '配方不存在' })
    res.json({ success: true, data: recipe })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

// PUT /recipes/:id - 更新配方
router.put('/recipes/:id', async (req: Request, res: Response) => {
  try {
    const recipe = await prisma.recipe.update({
      where: { id: req.params.id },
      data: {
        name: req.body.name, sellingPrice: req.body.sellingPrice,
        costPrice: req.body.costPrice, ingredients: req.body.ingredients ? JSON.stringify(req.body.ingredients) : undefined,
        baseType: req.body.baseType, tags: req.body.tags
      }
    })
    res.json({ success: true, data: recipe })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

// POST /recipes/:id/publish - 发布为正式产品
router.post('/recipes/:id/publish', async (req: Request, res: Response) => {
  try {
    const recipe = await prisma.recipe.findUnique({ where: { id: req.params.id } })
    if (!recipe) return res.status(404).json({ success: false, message: '配方不存在' })

    const product = await prisma.productscreate({
      data: {
        name: recipe.name, category: recipe.category as any,
        price: recipe.sellingPrice, costPrice: recipe.costPrice,
        description: `配方发布: ${recipe.name}`, isActive: true
      }
    })

    const ingredients = JSON.parse(recipe.ingredients || '[]')
    for (const ing of ingredients) {
      const inv = await prisma.inventory.findFirst({ where: { name: ing.name } })
      if (inv) {
        await prisma.productsOM.create({
          data: { productId: product.id, inventoryId: inv.id, quantity: parseFloat(ing.quantity) || 1 }
        })
      }
    }

    await prisma.recipe.update({ where: { id: recipe.id }, data: { isDraft: false } })
    res.json({ success: true, data: { product, message: '发布成功' } })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

// POST /recipes/:id/test - 模拟试销预测
router.post('/recipes/:id/test', async (req: Request, res: Response) => {
  try {
    const recipe = await prisma.recipe.findUnique({ where: { id: req.params.id } })
    if (!recipe) return res.status(404).json({ success: false, message: '配方不存在' })

    const catProducts = await prisma.productsfindMany({
      where: { category: recipe.category, isActive: true },
      include: { orderItems: true }
    })

    const avgDailySales = catProducts.length > 0
      ? catProducts.reduce((s, p) => s + p.orderItems.length, 0) / catProducts.length / 5
      : 5
    const discount = 0.6 + Math.random() * 0.2
    const predictedDaily = Math.round(avgDailySales * discount)
    const weeklyRevenue = predictedDaily * 7 * recipe.sellingPrice
    const weeklyProfit = predictedDaily * 7 * (recipe.sellingPrice - recipe.costPrice)

    res.json({
      success: true,
      data: {
        recipeId: recipe.id, recipeName: recipe.name,
        predictedDailySales: predictedDaily,
        predictedWeeklyRevenue: weeklyRevenue,
        predictedWeeklyProfit: weeklyProfit,
        confidence: Math.round(0.6 + Math.random() * 0.25),
        basedOn: `同类产品日均${avgDailySales.toFixed(1)}杯，新品预期${(discount * 100).toFixed(0)}%转化率`
      }
    })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

// GET /trends - 风味趋势
router.get('/trends', async (req: Request, res: Response) => {
  try {
    const products = await prisma.productsfindMany({
      where: { isActive: true },
      include: { orderItems: { include: { order: true } } }
    })

    const catMap: Record<string, number> = {}
    const nameCount: Record<string, number> = {}
    const hourMap: Record<number, number> = {}
    const dayMap: Record<string, number> = {}

    products.forEach(p => {
      catMap[p.category] = (catMap[p.category] || 0) + p.orderItems.length
      nameCount[p.name] = (nameCount[p.name] || 0) + p.orderItems.length
      p.orderItems.forEach(oi => {
        const h = new Date(oi.order.createdAt).getHours()
        hourMap[h] = (hourMap[h] || 0) + oi.quantity
        const day = new Date(oi.order.createdAt).toISOString().slice(0, 10)
        dayMap[day] = (dayMap[day] || 0) + oi.quantity
      })
    })

    const total = Object.values(catMap).reduce((a, b) => a + b, 0) || 1
    const topCategories = Object.entries(catMap)
      .map(([category, count]) => ({ category, count, share: Math.round(count / total * 100) + '%' }))
      .sort((a, b) => b.count - a.count)

    const topFlavors = Object.entries(nameCount)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)

    const hourlyDistribution = Object.entries(hourMap)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([hour, orders]) => ({ hour: Number(hour), orders }))

    const weeklyTrend = Object.entries(dayMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, orders]) => ({ date, orders }))

    res.json({ success: true, data: { topCategories, topFlavors, hourlyDistribution, weeklyTrend } })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

export default router
