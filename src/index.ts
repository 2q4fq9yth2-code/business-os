// =============================================
// 三楼咖啡 API - 主入口文件
// 版本: v1.0.
// 日期: 2026-04-19
// =============================================

import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import { config } from 'dotenv'

// 加载环境变量
config()

// 路由
import membersRouter from './routes/members'
import productsRouter from './routes/products'
import ordersRouter from './routes/orders'
import inventoryRouter from './routes/inventory'
import bomRouter from './routes/bom'
import aiRouter from './routes/ai'
import couponsRouter from './routes/coupons'
import settingsRouter from './routes/settings'
import financeRouter from './routes/finance'
import marketingRouter from './routes/marketing'
import reportsRouter from './routes/reports'
import alertsRouter from './routes/alerts'
import corporateRouter from './routes/corporate'
import pushRouter from './routes/push'
import rdRouter from './routes/rd'

const app = express()
const PORT = process.env.PORT || 8293
console.log('=== DEBUG ===')
console.log('process.cwd():', process.cwd())
console.log('PORT from env:', process.env.PORT)
console.log('Using PORT:', PORT)
console.log('==================')

// =============================================
// 中间件
// =============================================

// 安全头
app.use(helmet())

// CORS
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}))

// 请求日志
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'))
}

// 请求体解析
app.use(express.json({ limit: '10mb' }))
app.use(express.urlencoded({ extended: true }))

// =============================================
// 路由
// =============================================

// 健康检查
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    service: 'FU TIAN CAFE API'
  })
})

// API 路由
app.use('/api/members', membersRouter)
app.use('/api/products', productsRouter)
app.use('/api/orders', ordersRouter)
app.use('/api/inventory', inventoryRouter)
app.use('/api/bom', bomRouter)
app.use('/api/ai', aiRouter)
app.use('/api/coupons', couponsRouter)
app.use('/api/settings', settingsRouter)
app.use('/api/finance', financeRouter)
app.use('/api/marketing', marketingRouter)
app.use('/api/reports', reportsRouter)
app.use('/api/alerts', alertsRouter)
app.use('/api/corporate', corporateRouter)
app.use('/api/push', pushRouter)
app.use('/api/rd', rdRouter)

// =============================================
// 错误处理
// =============================================

// 404
app.use((req, res) => {
  res.status(404).json({ 
    success: false, 
    message: '接口不存在' 
  })
})

// 全局错误处理
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('服务器错误:', err)
  res.status(500).json({ 
    success: false, 
    message: process.env.NODE_ENV === 'production' 
      ? '服务器内部错误' 
      : err.message 
  })
})

// =============================================
// 启动服务
// =============================================

app.listen(Number(PORT), '0.0.0.0', () => {
  console.log(`
╔═══════════════════════════════════════════════════╗
║                                                   ║
║   🏠 三楼咖啡 API 服务已启动                      ║
║                                                   ║
║   📍 地址: http://localhost:${PORT}                  ║
║   🔍 健康检查: http://localhost:${PORT}/health      ║
║                                                   ║
║   📂 数据库: ${process.env.DATABASE_URL ? '已配置' : '❌ 未配置'}                      ║
║                                                   ║
╚═══════════════════════════════════════════════════╝
  `)
})

export default app
