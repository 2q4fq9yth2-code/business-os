import { Router, Request, Response } from 'express'
import { PrismaClient, OrderStatus, OrderType } from '@prisma/client'
import Decimal from 'decimal.js'
import { exec } from 'child_process'
import { promisify } from 'util'

const router = Router()
const prisma = new PrismaClient()
const execAsync = promisify(exec)

// =============================================
// 工具函数：计算两天之间的天数差
// =============================================

function daysBetween(date1: Date, date2: Date): number {
  const oneDay = 24 * 60 * 60 * 1000 // hours*minutes*seconds*milliseconds
  const diffDays = Math.round(Math.abs((date1.getTime() - date2.getTime()) / oneDay))
  return diffDays
}

// =============================================
// GET /
// 生成今日推送建议
// =============================================

router.get('/suggestions', async (req: Request, res: Response) => {
  try {
    const suggestions: any[] = []
    
    // 1. winback: 找3天未消费的会员
    const threeDaysAgo = new Date()
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3)
    
    const winbackMembers = await prisma.$queryRaw<
      Array<{ id: string; name: string; phone: string; lastOrderDate: Date }>
    >`
      SELECT 
        m.id, 
        m.name, 
        m.phone,
        MAX(o."created_at") as lastOrderDate
      FROM members m
      LEFT JOIN orders o ON m.id = o."member_id"
      WHERE m.id NOT IN (
        SELECT DISTINCT "member_id" 
        FROM orders 
        WHERE "created_at" >= ${threeDaysAgo} 
        AND "member_id" IS NOT NULL
      )
      AND m.id IN (
        SELECT DISTINCT "member_id" 
        FROM orders 
        WHERE "member_id" IS NOT NULL
      )
      GROUP BY m.id, m.name, m.phone
    `
    
    if (winbackMembers.length > 0) {
      suggestions.push({
        type: 'winback',
        target: 'winback',
        targetCount: winbackMembers.length,
        condition: '3天未消费',
        message: `尊敬的会员，好久不见！回来喝杯咖啡吧，凭此消息可获赠小食一份。`,
        channel: 'wechat',
        members: winbackMembers.slice(0, 10) // 只返回前10个
      })
    }
    
    // 2. upsell: 找连续点同款产品的会员
    const upsellData = await prisma.$queryRaw<
      Array<{ memberId: string; memberName: string; productName: string; orderCount: bigint }>
    >`
      SELECT 
        o."member_id",
        m.name as memberName,
        oi."product_name",
        COUNT(DISTINCT o.id) as orderCount
      FROM order_items oi
      JOIN orders o ON oi."order_id" = o.id
      JOIN members m ON o."member_id" = m.id
      WHERE o."member_id" IS NOT NULL
      AND o."created_at" >= ${threeDaysAgo}
      GROUP BY o."member_id", m.name, oi."product_name"
      HAVING COUNT(DISTINCT o.id) >= 2
      ORDER BY COUNT(DISTINCT o.id) DESC
      LIMIT 20
    `
    
    if (upsellData.length > 0) {
      const upsellMembers = upsellData.map(row => ({
        memberId: row.memberId,
        memberName: row.memberName,
        favoriteProduct: row.productName,
        orderCount: Number(row.orderCount)
      }))
      
      suggestions.push({
        type: 'upsell',
        target: 'upsell',
        targetCount: upsellMembers.length,
        condition: '连续点同款',
        message: `您常点的${upsellData[0].productName}今天有优惠，第二杯半价！`,
        channel: 'wechat',
        members: upsellMembers
      })
    }
    
    // 3. weather: 获取天气，推荐饮品
    try {
      const { stdout } = await execAsync('curl -s "wttr.in/Shanghai?format=j1"')
      const weatherData = JSON.parse(stdout)
      const currentCondition = weatherData.current_condition[0]
      const temp = parseInt(currentCondition.temp_C)
      const weatherDesc = currentCondition.weatherDesc[0].value
      
      let weatherMessage = ''
      if (temp > 30) {
        weatherMessage = '天气炎热，推荐冰饮：冰美式、冰拿铁、水果茶'
      } else if (temp < 10) {
        weatherMessage = '天气寒冷，推荐热饮：热拿铁、热巧克力、姜茶'
      } else if (weatherDesc.includes('雨')) {
        weatherMessage = '下雨天，适合来杯热咖啡暖暖身'
      } else {
        weatherMessage = '今日天气不错，推荐特调咖啡'
      }
      
      suggestions.push({
        type: 'weather',
        target: 'all',
        targetCount: await prisma.member.count(),
        condition: `天气: ${weatherDesc}, ${temp}°C`,
        message: weatherMessage,
        channel: 'wechat'
      })
    } catch (weatherError) {
      console.error('获取天气失败:', weatherError)
      // 天气获取失败时跳过此建议
    }
    
    // 4. inventory_clear: 查找库存预警物料
    const lowInventory = await prisma.inventory.findMany({
      where: {
        currentStock: {
          lte: prisma.inventory.fields.minStock
        }
      }
    })
    
    if (lowInventory.length > 0) {
      const lowItems = lowInventory.map(item => 
        `${item.name}(剩余${item.currentStock}${item.unit})`
      ).join('、')
      
      suggestions.push({
        type: 'inventory_clear',
        target: 'all',
        targetCount: await prisma.member.count(),
        condition: '库存预警',
        message: `温馨提示：本店${lowItems}库存紧张，建议尽快到店品尝。`,
        channel: 'wechat',
        lowInventory: lowInventory.map(item => ({
          name: item.name,
          currentStock: item.currentStock.toNumber(),
          minStock: item.minStock.toNumber(),
          unit: item.unit
        }))
      })
    }
    
    res.json({
      success: true,
      data: {
        suggestions,
        generatedAt: new Date().toISOString()
      }
    })
    
  } catch (error: any) {
    console.error('生成推送建议失败:', error)
    res.status(500).json({
      success: false,
      message: error.message || '生成推送建议失败'
    })
  }
})

// =============================================
// GET /members
// 返回对应分群会员列表
// =============================================

router.get('/members', async (req: Request, res: Response) => {
  try {
    const { segment = 'all' } = req.query
    
    let members
    
    switch (segment) {
      case 'winback': {
        // 3天未消费的会员
        const threeDaysAgo = new Date()
        threeDaysAgo.setDate(threeDaysAgo.getDate() - 3)
        
        const winbackMembers = await prisma.$queryRaw<Array<{ id: string }>>`
          SELECT m.id
          FROM members m
          WHERE m.id NOT IN (
            SELECT DISTINCT "member_id" 
            FROM orders 
            WHERE "created_at" >= ${threeDaysAgo} 
            AND "member_id" IS NOT NULL
          )
          AND m.id IN (
            SELECT DISTINCT "member_id" 
            FROM orders 
            WHERE "member_id" IS NOT NULL
          )
        `
        
        const memberIds = winbackMembers.map(m => m.id)
        members = await prisma.member.findMany({
          where: {
            id: { in: memberIds }
          },
          include: {
            orders: {
              orderBy: { createdAt: 'desc' },
              take: 1
            }
          }
        })
        break
      }
      
      case 'upsell': {
        // 连续点同款产品的会员
        const threeDaysAgo = new Date()
        threeDaysAgo.setDate(threeDaysAgo.getDate() - 7)
        
        const upsellData = await prisma.$queryRaw<
          Array<{ memberId: string }>
        >`
          SELECT DISTINCT o."member_id"
          FROM order_items oi
          JOIN orders o ON oi."order_id" = o.id
          WHERE o."member_id" IS NOT NULL
          AND o."created_at" >= ${threeDaysAgo}
          GROUP BY o."member_id", oi."product_name"
          HAVING COUNT(DISTINCT o.id) >= 2
        `
        
        const memberIds = upsellData.map(m => m.memberId)
        members = await prisma.member.findMany({
          where: {
            id: { in: memberIds }
          },
          include: {
            orders: {
              include: {
                items: true
              },
              orderBy: { createdAt: 'desc' },
              take: 3
            }
          }
        })
        break
      }
      
      case 'new': {
        // 新会员（30天内注册）
        const thirtyDaysAgo = new Date()
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
        
        members = await prisma.member.findMany({
          where: {
            createdAt: {
              gte: thirtyDaysAgo
            }
          },
          orderBy: {
            createdAt: 'desc'
          }
        })
        break
      }
      
      case 'all':
      default: {
        members = await prisma.member.findMany({
          orderBy: {
            createdAt: 'desc'
          }
        })
        break
      }
    }
    
    res.json({
      success: true,
      data: {
        segment,
        members: members.map(m => ({
          id: m.id,
          name: m.name,
          phone: m.phone,
          level: m.level,
          points: m.points,
          balance: m.balance.toNumber(),
          createdAt: m.createdAt,
          lastOrder: m.orders?.[0]?.createdAt || null
        })),
        total: members.length
      }
    })
    
  } catch (error: any) {
    console.error('查询会员分群失败:', error)
    res.status(500).json({
      success: false,
      message: error.message || '查询失败'
    })
  }
})

// =============================================
// POST /send
// 模拟发送推送
// =============================================

router.post('/send', async (req: Request, res: Response) => {
  try {
    const { type, memberIds, message, channel } = req.body
    
    if (!type || !memberIds || !message || !channel) {
      return res.status(400).json({
        success: false,
        message: '缺少必填字段: type, memberIds, message, channel'
      })
    }
    
    // 记录推送
    const pushRecord = await prisma.pushRecord.create({
      data: {
        type,
        targetCount: memberIds.length,
        sentCount: memberIds.length,
        channel,
        message,
        result: JSON.stringify({
          status: 'simulated',
          sentTo: memberIds,
          sentAt: new Date().toISOString()
        })
      }
    })
    
    // 模拟发送结果
    const result = {
      success: true,
      pushRecordId: pushRecord.id,
      sentCount: memberIds.length,
      failedCount: 0,
      channel,
      message: '推送已模拟发送（实际发送需接入对应平台API）',
      details: {
        type,
        memberCount: memberIds.length,
        messagePreview: message.substring(0, 50) + (message.length > 50 ? '...' : ''),
        simulatedAt: new Date().toISOString()
      }
    }
    
    res.json({
      success: true,
      data: result
    })
    
  } catch (error: any) {
    console.error('发送推送失败:', error)
    res.status(500).json({
      success: false,
      message: error.message || '发送失败'
    })
  }
})

// =============================================
// GET /history
// 查询推送历史
// =============================================

router.get('/history', async (req: Request, res: Response) => {
  try {
    const { page = '1', limit = '20', type, channel } = req.query
    
    const where: any = {}
    if (type) where.type = type
    if (channel) where.channel = channel
    
    const pageNum = parseInt(page as string)
    const limitNum = parseInt(limit as string)
    const skip = (pageNum - 1) * limitNum
    
    const [records, total] = await Promise.all([
      prisma.pushRecord.findMany({
        where,
        orderBy: {
          createdAt: 'desc'
        },
        skip,
        take: limitNum
      }),
      prisma.pushRecord.count({ where })
    ])
    
    res.json({
      success: true,
      data: {
        records: records.map(record => ({
          id: record.id,
          type: record.type,
          targetCount: record.targetCount,
          sentCount: record.sentCount,
          channel: record.channel,
          message: record.message,
          createdAt: record.createdAt,
          result: record.result ? JSON.parse(record.result) : null
        })),
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum)
        }
      }
    })
    
  } catch (error: any) {
    console.error('查询推送历史失败:', error)
    res.status(500).json({
      success: false,
      message: error.message || '查询失败'
    })
  }
})

export default router
