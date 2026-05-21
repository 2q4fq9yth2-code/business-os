// =============================================
// 库存预警路由
// =============================================
import { Router, Request, Response } from 'express'
import { PrismaClient } from '@prisma/client'

const router = Router()
const prisma = new PrismaClient()

// GET /api/alerts/inventory
router.get('/inventory', async (req: Request, res: Response) => {
  try {
    const allInventory = await prisma.inventory.findMany()

    // 查最近7天订单的消耗量
    const sevenDaysAgo = new Date()
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)

    const recentOrders = await prisma.ordersfindMany({
      where: {
        createdAt: { gte: sevenDaysAgo },
        status: { in: ['completed', 'preparing', 'ready'] }
      },
      include: {
        items: { include: { product: { include: { bomItems: true } } } }
      }
    })

    // 计算每个物料的7天消耗量
    const consumptionMap = new Map<string, number>()
    for (const order of recentOrders) {
      for (const item of order.items) {
        for (const bom of (item.product as any)?.bomItems || []) {
          const qty = Number(bom.quantity) * item.quantity
          consumptionMap.set(bom.inventoryId, (consumptionMap.get(bom.inventoryId) || 0) + qty)
        }
      }
    }

    // 计算日均消耗和可支撑天数
    const daysInPeriod = 7

    const alerts = allInventory
      .map(inv => {
        const consumption = consumptionMap.get(inv.id) || 0
        const dailyConsumption = consumption / daysInPeriod
        const daysLeft = dailyConsumption > 0 ? Number((Number(inv.currentStock) / dailyConsumption).toFixed(1)) : 999
        const isLow = Number(inv.currentStock) <= Number(inv.minStock)
        const shortage = isLow ? Math.max(0, Number(inv.minStock) - Number(inv.currentStock)) : 0

        return {
          id: inv.id,
          name: inv.name,
          category: inv.category,
          currentStock: Number(inv.currentStock),
          minStock: Number(inv.minStock),
          unit: inv.unit,
          supplier: inv.supplier,
          dailyConsumption: Math.round(dailyConsumption * 1000) / 1000,
          daysLeft,
          isLow,
          suggestedOrderQty: isLow ? Math.ceil(shortage * 1.5 + Number(inv.minStock)) : 0,
          status: daysLeft <= 1 ? 'critical' : isLow ? 'warning' : 'normal',
        }
      })
      .filter(a => a.isLow)
      .sort((a, b) => a.daysLeft - b.daysLeft)

    // 汇总
    const summary = {
      total: allInventory.length,
      normal: allInventory.length - alerts.length,
      warning: alerts.filter(a => a.status === 'warning').length,
      critical: alerts.filter(a => a.status === 'critical').length,
    }

    res.json({ success: true, data: { summary, alerts } })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

// POST /api/alerts/inventory/auto-check
router.post('/inventory/auto-check', async (req: Request, res: Response) => {
  try {
    const allInventory = await prisma.inventory.findMany()

    const sevenDaysAgo = new Date()
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)

    const recentOrders = await prisma.ordersfindMany({
      where: {
        createdAt: { gte: sevenDaysAgo },
        status: { in: ['completed', 'preparing', 'ready'] }
      },
      include: {
        items: { include: { product: { include: { bomItems: true } } } }
      }
    })

    const consumptionMap = new Map<string, number>()
    for (const order of recentOrders) {
      for (const item of order.items) {
        for (const bom of (item.product as any)?.bomItems || []) {
          const qty = Number(bom.quantity) * item.quantity
          consumptionMap.set(bom.inventoryId, (consumptionMap.get(bom.inventoryId) || 0) + qty)
        }
      }
    }

    // 生成采购建议
    const purchaseOrders = allInventory
      .filter(inv => Number(inv.currentStock) <= Number(inv.minStock))
      .map(inv => {
        const consumption = consumptionMap.get(inv.id) || 0
        const dailyConsumption = consumption / 7
        const shortage = Number(inv.minStock) - Number(inv.currentStock)
        const suggestedQty = Math.ceil(shortage * 1.5 + Number(inv.minStock))

        return {
          inventoryId: inv.id,
          name: inv.name,
          currentStock: Number(inv.currentStock),
          minStock: Number(inv.minStock),
          shortage,
          suggestedQty,
          unit: inv.unit,
          supplier: inv.supplier,
          dailyConsumption: Math.round(dailyConsumption * 1000) / 1000,
          estimatedDays: dailyConsumption > 0
            ? Math.round((Number(inv.currentStock) + suggestedQty) / dailyConsumption)
            : 999,
          urgency: Number(inv.currentStock) === 0 ? 'urgent' : 'normal',
        }
      })
      .sort((a, b) => (a.urgency === 'urgent' ? 0 : 1) - (b.urgency === 'urgent' ? 0 : 1))

    const checkResult = {
      checkedAt: new Date().toISOString(),
      totalItems: allInventory.length,
      lowStockCount: purchaseOrders.length,
      purchaseOrders,
    }

    res.json({ success: true, data: checkResult, message: `检查完成：${purchaseOrders.length}项需要补货` })
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message })
  }
})

export default router
