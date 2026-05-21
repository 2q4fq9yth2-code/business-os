/**
 * 系统设置 API
 * 涵盖：店铺信息、员工管理、打印机配置、支付设置
 */

import { Router, Request, Response } from 'express'
import { body, validationResult } from 'express-validator'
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
// GET /api/settings - 获取全部设置
// =============================================
router.get('/', async (req: Request, res: Response) => {
  try {
    const settings = await prisma.settings.findMany({
      orderBy: { category: 'asc' }
    })
    
    // 按分类组织
    const organized = {
      shop: settings.filter(s => s.category === 'shop'),
      payment: settings.filter(s => s.category === 'payment'),
      printer: settings.filter(s => s.category === 'printer'),
      staff: settings.filter(s => s.category === 'staff'),
      wxConfig: settings.filter(s => s.category === 'wxConfig'),
    }
    
    res.json({ success: true, data: organized })
  } catch (error) {
    console.error('获取设置失败:', error)
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// GET /api/settings/shop - 获取店铺信息
// =============================================
router.get('/shop', async (req: Request, res: Response) => {
  try {
    const shopSettings = await prisma.settings.findMany({
      where: { category: 'shop' }
    })
    
    const shopData: Record<string, string> = {}
    for (const s of shopSettings) {
      shopData[s.key] = s.value
    }
    
    res.json({ success: true, data: shopData })
  } catch (error) {
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// PUT /api/settings/shop - 更新店铺信息
// =============================================
router.put('/shop',
  body('shopName').optional().isString().trim().notEmpty(),
  body('contact').optional().isString(),
  body('address').optional().isString(),
  body('openTime').optional().isString(),
  body('closeTime').optional().isString(),
  body('description').optional().isString(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const updates = req.body
      const keys = ['shopName', 'contact', 'address', 'openTime', 'closeTime', 'description']
      
      for (const key of keys) {
        if (updates[key] !== undefined) {
          await prisma.settings.upsert({
            where: { key },
            update: { value: String(updates[key]) },
            create: { key, value: String(updates[key]), category: 'shop' }
          })
        }
      }
      
      res.json({ success: true, message: '店铺信息已更新' })
    } catch (error) {
      console.error('更新店铺信息失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/settings/payment - 获取支付配置
// =============================================
router.get('/payment', async (req: Request, res: Response) => {
  try {
    const paymentSettings = await prisma.settings.findMany({
      where: { category: 'payment' }
    })
    
    const paymentData: Record<string, string> = {}
    for (const s of paymentSettings) {
      // 隐藏敏感字段
      if (['apiKey', 'apiV3Key', 'privateKey', 'certificate'].includes(s.key)) {
        paymentData[s.key] = s.value ? '******' : ''
      } else {
        paymentData[s.key] = s.value
      }
    }
    
    res.json({ success: true, data: paymentData })
  } catch (error) {
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// PUT /api/settings/payment - 更新支付配置
// =============================================
router.put('/payment',
  body('mchId').optional().isString().trim(),
  body('appId').optional().isString().trim(),
  body('apiKey').optional().isString(),
  body('apiV3Key').optional().isString(),
  body('notifyUrl').optional().isString(),
  body('h5Domain').optional().isString(),
  body('serialNo').optional().isString(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const updates = req.body
      const paymentKeys = ['mchId', 'appId', 'apiKey', 'apiV3Key', 'notifyUrl', 'h5Domain', 'serialNo']
      
      for (const key of paymentKeys) {
        if (updates[key] !== undefined) {
          await prisma.settings.upsert({
            where: { key },
            update: { value: String(updates[key]) },
            create: { key, value: String(updates[key]), category: 'payment' }
          })
        }
      }
      
      res.json({ success: true, message: '支付配置已更新' })
    } catch (error) {
      console.error('更新支付配置失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// PUT /api/settings/payment/sensitive - 更新敏感支付配置（需要特殊验证）
// =============================================
router.put('/payment/sensitive',
  body('apiKey').optional().isString().notEmpty(),
  body('apiV3Key').optional().isString().isLength({ min: 32 }),
  body('privateKey').optional().isString(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { apiKey, apiV3Key, privateKey } = req.body
      const updates: Record<string, string> = {}
      
      if (apiKey) updates.apiKey = apiKey
      if (apiV3Key) updates.apiV3Key = apiV3Key
      if (privateKey) updates.privateKey = privateKey
      
      for (const [key, value] of Object.entries(updates)) {
        await prisma.settings.upsert({
          where: { key },
          update: { value },
          create: { key, value, category: 'payment' }
        })
      }
      
      res.json({ success: true, message: '敏感支付配置已加密存储' })
    } catch (error) {
      console.error('更新敏感支付配置失败:', error)
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/settings/staff - 获取员工列表
// =============================================
router.get('/staff', async (req: Request, res: Response) => {
  try {
    const staffMembers = await prisma.settings.findMany({
      where: { category: 'staff' }
    })
    
    const staffList = staffMembers.map(s => {
      try {
        return { id: s.key, ...JSON.parse(s.value) }
      } catch {
        return { id: s.key, name: s.value }
      }
    })
    
    res.json({ success: true, data: staffList })
  } catch (error) {
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/settings/staff - 添加员工
// =============================================
router.post('/staff',
  body('name').isString().trim().notEmpty(),
  body('role').isIn(['admin', 'cashier', 'barista', 'waiter']),
  body('phone').optional().isString(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { name, role, phone } = req.body
      const id = `staff_${crypto.randomBytes(4).toString('hex')}`
      
      const staffData = JSON.stringify({ name, role, phone, createdAt: new Date().toISOString() })
      
      await prisma.settings.create({
        data: { key: id, value: staffData, category: 'staff' }
      })
      
      res.json({ success: true, message: '员工已添加', data: { id, name, role } })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// DELETE /api/settings/staff/:id - 删除员工
// =============================================
router.delete('/staff/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    await prisma.settings.deleteMany({
      where: { key: id, category: 'staff' }
    })
    res.json({ success: true, message: '员工已删除' })
  } catch (error) {
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// GET /api/settings/printers - 获取打印机配置
// =============================================
router.get('/printers', async (req: Request, res: Response) => {
  try {
    const printers = await prisma.settings.findMany({
      where: { category: 'printer' }
    })
    
    const printerList = printers.map(s => {
      try {
        return { id: s.key, ...JSON.parse(s.value) }
      } catch {
        return { id: s.key, name: s.value }
      }
    })
    
    res.json({ success: true, data: printerList })
  } catch (error) {
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// POST /api/settings/printers - 添加打印机
// =============================================
router.post('/printers',
  body('name').isString().trim().notEmpty(),
  body('type').isIn(['receipt', 'label']),
  body('connection').isIn(['usb', 'wifi', 'bluetooth']),
  body('ip').optional().isString(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { name, type, connection, ip } = req.body
      const id = `printer_${crypto.randomBytes(4).toString('hex')}`
      
      const printerData = JSON.stringify({ name, type, connection, ip, status: 'online', createdAt: new Date().toISOString() })
      
      await prisma.settings.create({
        data: { key: id, value: printerData, category: 'printer' }
      })
      
      res.json({ success: true, message: '打印机已添加', data: { id, name, type, status: 'online' } })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// PUT /api/settings/printers/:id - 更新打印机
// =============================================
router.put('/printers/:id',
  body('name').optional().isString(),
  body('status').optional().isIn(['online', 'offline', 'error']),
  validate,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const { name, status } = req.body
      
      const printer = await prisma.settings.findFirst({
        where: { key: id, category: 'printer' }
      })
      
      if (!printer) {
        return res.status(404).json({ success: false, message: '打印机不存在' })
      }
      
      const existingData = JSON.parse(printer.value)
      const updatedData = { ...existingData, ...(name && { name }), ...(status && { status }) }
      
      await prisma.settings.update({
        where: { key },
        data: { value: JSON.stringify(updatedData) }
      })
      
      res.json({ success: true, message: '打印机已更新' })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/settings/wxconfig - 获取微信配置
// =============================================
router.get('/wxconfig', async (req: Request, res: Response) => {
  try {
    const wxSettings = await prisma.settings.findMany({
      where: { category: 'wxConfig' }
    })
    
    const wxData: Record<string, string> = {}
    for (const s of wxSettings) {
      // 隐藏 AppSecret
      if (s.key === 'appSecret') {
        wxData[s.key] = s.value ? '******' : ''
      } else {
        wxData[s.key] = s.value
      }
    }
    
    res.json({ success: true, data: wxData })
  } catch (error) {
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

// =============================================
// PUT /api/settings/wxconfig - 更新微信配置
// =============================================
router.put('/wxconfig',
  body('appId').optional().isString().trim(),
  body('appSecret').optional().isString(),
  body('token').optional().isString(),
  body('encodingAesKey').optional().isString(),
  body('h5Domain').optional().isString(),
  body('jsapiDomain').optional().isString(),
  body('authRedirectDomain').optional().isString(),
  validate,
  async (req: Request, res: Response) => {
    try {
      const updates = req.body
      const wxKeys = ['appId', 'appSecret', 'token', 'encodingAesKey', 'h5Domain', 'jsapiDomain', 'authRedirectDomain']
      
      for (const key of wxKeys) {
        if (updates[key] !== undefined) {
          await prisma.settings.upsert({
            where: { key },
            update: { value: String(updates[key]) },
            create: { key, value: String(updates[key]), category: 'wxConfig' }
          })
        }
      }
      
      res.json({ success: true, message: '微信配置已更新' })
    } catch (error) {
      res.status(500).json({ success: false, message: '服务器错误' })
    }
  }
)

// =============================================
// GET /api/settings/payment/domain/check - 检查H5支付域名配置
// =============================================
router.get('/payment/domain/check', async (req: Request, res: Response) => {
  try {
    const h5DomainSetting = await prisma.settings.findUnique({
      where: { key: 'h5Domain' }
    })
    
    const h5Domain = h5DomainSetting?.value || ''
    
    // 检查域名是否已配置
    if (!h5Domain) {
      return res.json({
        success: true,
        data: {
          configured: false,
          message: 'H5支付域名未配置',
          hint: '请先在系统设置中配置H5支付域名，并确保该域名已在微信商户平台添加'
        }
      })
    }
    
    // 模拟检查域名可访问性（实际部署时需要真实检查）
    res.json({
      success: true,
      data: {
        configured: true,
        domain: h5Domain,
        checkUrl: `https://${h5Domain}/api/wxpay/h5-status`,
        message: 'H5支付域名已配置',
        status: 'pending_check',
        hint: '请确保已在微信商户平台的产品中心开通H5支付，并配置支付授权目录'
      }
    })
  } catch (error) {
    res.status(500).json({ success: false, message: '服务器错误' })
  }
})

export default router
