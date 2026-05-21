// =============================================
// 三楼咖啡 API - AI 智能推荐路由
// 版本: v0.1.0
// 日期: 2026-04-27
// =============================================

import { Router, Request, Response } from 'express'
import { PrismaClient } from '@prisma/client'
import { body, validationResult } from 'express-validator'

const router = Router()
const prisma = new PrismaClient()

// =============================================
// 配置区 - 填入你的 DeepSeek API Key
// =============================================
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || ''
const DEEPSEEK_BASE_URL = 'https://api.deepseek.com/v1'

// =============================================
// 调用 DeepSeek
// =============================================
async function callDeepSeek(systemPrompt: string, userPrompt: string): Promise<string> {
  if (!DEEPSEEK_API_KEY) {
    throw new Error('DEEPSEEK_API_KEY 未配置')
  }

  const response = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.7,
      max_tokens: 800
    })
  })

  if (!response.ok) {
    const err = await response.text()
    throw new Error(`DeepSeek API 错误: ${response.status} - ${err}`)
  }

  const data: any = await response.json()
  return data.choices?.[0]?.message?.content || ''
}

// =============================================
// POST /api/ai/recommend - AI 咖啡推荐
// =============================================
router.post('/recommend',
  [
    body('tags').optional().isArray(),
    body('description').optional().isString(),
    body('maxPrice').optional().isNumeric()
  ],
  async (req: Request, res: Response) => {
    try {
      const { tags = [], description = '', maxPrice } = req.body

      // 1. 获取产品库（只取活跃的咖啡类产品）
      const products = await prisma.productsfindMany({
        where: {
          isActive: true,
          category: { in: ['coffee', 'noncoffee'] }
        },
        include: { variants: true, addons: true }
      })

      if (products.length === 0) {
        return res.status(400).json({ success: false, message: '产品库为空' })
      }

      // 2. 构建产品信息摘要
      const productSummary = products.map(p => ({
        id: p.id,
        name: p.name,
        nameEn: p.nameEn,
        category: p.category,
        subcategory: p.subcategory,
        price: p.price,
        description: p.description,
        variants: p.variants.map(v => ({ name: v.name, priceModifier: v.priceModifier })),
        addons: p.addons.map(a => ({ name: a.name, price: a.price }))
      }))

      // 3. 构造 Prompt
      const systemPrompt = `你是三楼咖啡的资深咖啡师，精通咖啡风味学与消费者心理。
请根据用户的口味偏好，从产品库中推荐最适合的咖啡。
注意：
- 价格单位是元（人民币）
- 你的推荐必须来自产品库，不要编造产品
- 回答格式必须是合法的 JSON
- matching_score 是 0-100 的匹配度分数`

      const userPrompt = `用户偏好：
- 口味标签：${tags.length > 0 ? tags.join('、') : '未指定'}
- 自述：${description || '无'}
${maxPrice ? `- 预算上限：${maxPrice}元` : ''}

产品库：
${JSON.stringify(productSummary, null, 2)}

请以 JSON 格式返回推荐结果（只推荐1款）：
{
  "coffee": { "id": "产品id", "name": "名称", "price": 价格, "imageUrl": "图片", "description": "描述" },
  "reason": "推荐理由（30字内）",
  "taste": "口感描述（20字内）",
  "matching_score": 85-99之间的数字,
  "tips": "饮用建议（20字内）",
  "match_tags": ["匹配的口味标签"]
}`

      // 4. 调用 AI
      let aiResult: any = null
      let rawResponse = ''

      try {
        rawResponse = await callDeepSeek(systemPrompt, userPrompt)
        // 尝试解析 JSON
        const jsonMatch = rawResponse.match(/\{[\s\S]*\}/)
        if (jsonMatch) {
          aiResult = JSON.parse(jsonMatch[0])
        } else {
          throw new Error('AI 返回非 JSON 格式')
        }
      } catch (aiError: any) {
        console.error('AI 调用失败，降级为规则推荐：', aiError.message)
        // 降级：基于规则的简单推荐
        const fallbackProduct = products[Math.floor(Math.random() * products.length)]
        aiResult = {
          coffee: {
            id: fallbackProduct.id,
            name: fallbackProduct.name,
            price: fallbackProduct.price,
            imageUrl: fallbackProduct.imageUrl,
            description: fallbackProduct.description
          },
          reason: '根据您喜欢的风格推荐',
          taste: '经典风味，值得一试',
          matching_score: 75,
          tips: '趁热饮用，风味最佳',
          match_tags: tags.slice(0, 2)
        }
      }

      res.json({
        success: true,
        data: aiResult,
        _debug: {
          raw: rawResponse.slice(0, 200),
          productCount: products.length
        }
      })

    } catch (error: any) {
      console.error('AI 推荐失败:', error)
      res.status(500).json({ success: false, message: error.message || 'AI 服务暂时不可用' })
    }
  }
)

// =============================================
// GET /api/ai/special-of-day - 今日特调
// =============================================
router.get('/special-of-day', async (req: Request, res: Response) => {
  try {
    // 1. 获取当前日期信息
    const now = new Date()
    const dateStr = now.toLocaleDateString('zh-CN', {
      year: 'numeric', month: 'long', day: 'numeric',
      weekday: 'long'
    })

    const month = now.getMonth() + 1
    const day = now.getDate()

    // 判断季节
    const seasons: Record<string, string> = {
      'spring': '春意盎然',
      'summer': '清凉夏日',
      'autumn': '秋日温暖',
      'winter': '暖冬时节'
    }
    let season = 'spring'
    if (month >= 3 && month <= 5) season = 'spring'
    else if (month >= 6 && month <= 8) season = 'summer'
    else if (month >= 9 && month <= 11) season = 'autumn'
    else season = 'winter'

    // 节日判断
    const holidays: Record<string, string> = {
      '01-01': '元旦',
      '02-14': '情人节',
      '05-01': '劳动节',
      '10-01': '国庆节',
      '12-25': '圣诞节'
    }
    const dateKey = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const holiday = holidays[dateKey]

    // 天气（模拟，实际可接天气 API）
    const weatherOptions = ['晴朗明媚', '细雨绵绵', '微风徐徐', '阴天微凉']
    const weather = weatherOptions[day % weatherOptions.length]

    // 2. 获取基础产品（用于特调组合）
    const products = await prisma.productsfindMany({
      where: { isActive: true },
      include: { addons: true }
    })
    const coffeeProducts = products.filter(p => p.category === 'coffee')

    // 3. 构造 Prompt
    const systemPrompt = `你是三楼咖啡的创意饮品研发师，专门设计季节特调。
你设计的饮品要有故事感、文化感和情绪价值。
回答必须是合法 JSON，不要 markdown 代码块。`

    const userPrompt = `请为今天设计一款创意咖啡特调。

今日信息：
- 日期：${dateStr}
- 季节：${seasons[season]}
- 天气：${weather}
${holiday ? `- 节日：今天是${holiday}` : ''}

产品库（仅供组合参考，可标注使用哪些原料）：
${coffeeProducts.map(p => `- ${p.name}(${p.price}元): ${p.description}`).join('\n')}

请以 JSON 格式返回：
{
  "name": "特调名称（有诗意）",
  "name_en": "英文名",
  "base": "基底咖啡",
  "flavor": "风味描述",
  "garnish": "装饰",
  "story": "背后的故事（80字内）",
  "mood": "适合的心情",
  "season_tags": ["季节标签"],
  "price": 创意定价数字,
  "recipe_tips": "调配小贴士",
  "is_limited": true
}`

    let aiResult: any = null
    let rawResponse = ''

    try {
      rawResponse = await callDeepSeek(systemPrompt, userPrompt)
      const jsonMatch = rawResponse.match(/\{[\s\S]*\}/)
      if (jsonMatch) {
        aiResult = JSON.parse(jsonMatch[0])
      } else {
        throw new Error('非 JSON')
      }
    } catch (aiError: any) {
      console.error('AI 特调失败，降级：', aiError.message)
      // 降级：固定特调
      const base = coffeeProducts[0] || { name: '美式', price: 22 }
      aiResult = {
        name: `${seasons[season]}美式`,
        name_en: `${season} Americano`,
        base: base.name,
        flavor: '清冽回甘，${weather}的完美搭配',
        garnish: '橙皮或迷迭香',
        story: `今天的${weather}，最适合来一杯清爽的咖啡，迎接美好一天。`,
        mood: '工作间隙的能量补给',
        season_tags: [season, weather],
        price: base.price + 8,
        recipe_tips: '建议先闻香，再小口品尝',
        is_limited: true
      }
    }

    res.json({
      success: true,
      data: {
        ...aiResult,
        date: dateStr,
        season: seasons[season],
        weather,
        holiday: holiday || null
      }
    })

    } catch (error: any) {
    console.error('今日特调失败:', error)
    res.status(500).json({ success: false, message: error.message || '服务暂时不可用' })
  }
})

// =============================================
// POST /api/ai/chat - AI 小助手对话
// =============================================
router.post('/chat',
  [
    body('message').notEmpty().withMessage('消息内容不能为空')
  ],
  async (req: Request, res: Response) => {
    try {
      const { message, context = {} } = req.body

      if (!DEEPSEEK_API_KEY) {
        return res.json({
          success: true,
          data: {
            reply: '☕ AI 助手暂时离线，请稍后再试。或者直接告诉我您想要的咖啡口味，我来帮您推荐！',
            type: 'text'
          }
        })
      }

      const systemPrompt = `你是三楼咖啡的 AI 助手，名叫小咖。
你的职责：
- 帮顾客推荐咖啡
- 回答关于咖啡的问题
- 分享咖啡知识
- 语气友好、温暖、像朋友聊天
- 可以用 emoji 增加趣味性
- 回答简洁，不超过100字`

      const rawReply = await callDeepSeek(systemPrompt, message)

      res.json({
        success: true,
        data: {
          reply: rawReply.trim(),
          type: 'text'
        }
      })

    } catch (error: any) {
      console.error('AI 对话失败:', error)
      res.json({
        success: true,
        data: {
          reply: '☕ 网络有点小状况，请直接告诉我您想要的口味~',
          type: 'text'
        }
      })
    }
  }
)

export default router
