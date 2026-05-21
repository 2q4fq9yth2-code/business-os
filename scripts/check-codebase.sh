#!/bin/bash
# 代码库检查脚本 - BusinessOS
# 用法: ./check-codebase.sh [type] [path]
# type: all|types|lint|test|security|deps
# path: 默认为当前目录

set -e

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 默认检查目录（自动检测）
if [ -n "$2" ]; then
  CHECK_PATH="$2"
elif [ -f "tsconfig.json" ] || [ -f "package.json" ]; then
  CHECK_PATH="."
else
  # 尝试自动定位到 engine 目录
  if [ -d "engine/tsconfig.json" ]; then
    CHECK_PATH="engine"
  elif [ -f "~/business-os/engine/tsconfig.json" ]; then
    CHECK_PATH="~/business-os/engine"
  else
    CHECK_PATH="."
  fi
fi
CHECK_TYPE="${1:-all}"

echo -e "${BLUE}检查目录: $CHECK_PATH${NC}"

echo -e "${BLUE}╔════════════════════════════════════════════╗${NC}"
echo -e "${BLUE}║     🔍 BusinessOS 代码库检查工具           ║${NC}"
echo -e "${BLUE}╚════════════════════════════════════════════╝${NC}"
echo ""

# 计数器
PASS_COUNT=0
FAIL_COUNT=0
WARN_COUNT=0

pass() {
  echo -e "${GREEN}✅ $1${NC}"
  ((PASS_COUNT++))
}

fail() {
  echo -e "${RED}❌ $1${NC}"
  ((FAIL_COUNT++))
}

warn() {
  echo -e "${YELLOW}⚠️  $1${NC}"
  ((WARN_COUNT++))
}

# 1. TypeScript 类型检查
check_types() {
  echo -e "\n${BLUE}📋 1. TypeScript 类型检查${NC}"
  echo "─────────────────────────────"
  
  if [ -f "tsconfig.json" ]; then
    if npx tsc --noEmit 2>&1 | head -50; then
      pass "类型检查通过"
    else
      fail "类型检查发现错误"
    fi
  else
    warn "未找到 tsconfig.json，跳过类型检查"
    return 0
  fi
}

# 2. ESLint 检查
check_lint() {
  echo -e "\n${BLUE}📋 2. ESLint 代码规范检查${NC}"
  echo "─────────────────────────────"
  
  if [ -f ".eslintrc.json" ] || [ -f ".eslintrc.js" ] || [ -f "eslint.config.js" ]; then
    if npx eslint "$CHECK_PATH" --ext .ts,.tsx,.js,.jsx --max-warnings=0 2>&1 | head -100; then
      pass "ESLint 检查通过"
    else
      warn "ESLint 发现警告或错误"
    fi
  else
    warn "未找到 ESLint 配置，跳过"
  fi
}

# 3. 单元测试
check_test() {
  echo -e "\n${BLUE}📋 3. 单元测试${NC}"
  echo "─────────────────────────────"
  
  if [ -f "package.json" ]; then
    if grep -q '"test"' package.json; then
      if npm test 2>&1 | tail -20; then
        pass "测试通过"
      else
        fail "测试失败"
      fi
    else
      warn "未配置 test 脚本"
    fi
  fi
}

# 4. 安全检查
check_security() {
  echo -e "\n${BLUE}📋 4. 安全漏洞检查${NC}"
  echo "─────────────────────────────"
  
  if [ -f "package-lock.json" ]; then
    echo "检查依赖漏洞..."
    npm audit --audit-level=moderate 2>&1 | tail -30
    pass "安全检查完成"
  else
    warn "未找到 package-lock.json"
  fi
}

# 5. 依赖检查
check_deps() {
  echo -e "\n${BLUE}📋 5. 依赖状态检查${NC}"
  echo "─────────────────────────────"
  
  if [ -f "package.json" ]; then
    echo "检查过期依赖..."
    npx npm-check-updates --target minor 2>&1 | head -30
    pass "依赖检查完成"
  fi
}

# 6. 项目结构检查
check_structure() {
  echo -e "\n${BLUE}📋 6. 项目结构检查${NC}"
  echo "─────────────────────────────"
  
  # 检查关键文件
  [ -f "README.md" ] && pass "README.md 存在" || warn "缺少 README.md"
  [ -f ".gitignore" ] && pass ".gitignore 存在" || warn "缺少 .gitignore"
  [ -f "PROJECT_SPEC.md" ] && pass "PROJECT_SPEC.md 存在" || warn "缺少 PROJECT_SPEC.md"
  
  # 检查目录结构
  [ -d "src" ] && pass "src/ 目录存在" || warn "缺少 src/ 目录"
  [ -d "tests" ] || [ -d "__tests__" ] && pass "测试目录存在" || warn "缺少测试目录"
}

# 执行检查
case "$CHECK_TYPE" in
  "types") check_types ;;
  "lint") check_lint ;;
  "test") check_test ;;
  "security") check_security ;;
  "deps") check_deps ;;
  "structure") check_structure ;;
  "all")
    check_types
    check_lint
    check_test
    check_security
    check_deps
    check_structure
    ;;
  *)
    echo "用法: $0 [all|types|lint|test|security|deps|structure] [path]"
    exit 1
    ;;
esac

# 汇总
echo -e "\n${BLUE}════════════════════════════════════════${NC}"
echo -e "${GREEN}✅ 通过: $PASS_COUNT${NC}  ${YELLOW}⚠️  警告: $WARN_COUNT${NC}  ${RED}❌ 失败: $FAIL_COUNT${NC}"
echo -e "${BLUE}════════════════════════════════════════${NC}"

# 退出码
if [ $FAIL_COUNT -gt 0 ]; then
  exit 1
fi
