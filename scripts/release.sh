#!/usr/bin/env bash
# 一次性发布：本地校验/构建/打包 → 提交 → 移动 tag → 推送 → 等 GitHub Actions 发 Release。
#
# 用法（Git Bash）：
#   cd "/d/dsh era harness工作区/dsh-era-harness"
#   bash scripts/release.sh
#   bash scripts/release.sh --skip-tests     # 跳过 npm test，只做 typecheck + build
#   bash scripts/release.sh --dry-run        # 只跑到打包验货，不 commit/tag/push
#
# 前置：git 已能 push 到 origin；仓库已开启 GitHub Actions；package.json 版本就是要发的版本。
# 本脚本不碰 npm registry，不需要 npm 2FA；Release 由 .github/workflows/release.yml 创建。

set -euo pipefail

cd "$(dirname "$0")/.."

REPO_SLUG="1438998005/dsh-era-harness"
VERSION="$(node -p "require('./package.json').version")"
TAG="v${VERSION}"
TARBALL="dsh-era-harness-${VERSION}.tgz"
SKIP_TESTS=0
DRY_RUN=0

usage() {
  sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
}

for arg in "$@"; do
  case "$arg" in
    --skip-tests) SKIP_TESTS=1 ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数：$arg（可用：--skip-tests、--dry-run、--help）" >&2; exit 2 ;;
  esac
done

for tool in node npm git tar curl; do
  command -v "$tool" >/dev/null 2>&1 || { echo "缺少命令：$tool" >&2; exit 1; }
done

echo "==> 仓库：$(pwd)"
echo "==> 版本：${VERSION}（tag ${TAG}）"
echo
echo "==> 当前待提交改动"
git status --short
echo

echo "==> 1/6 typecheck"
npm run typecheck

if [ "$SKIP_TESTS" -eq 0 ]; then
  echo
  echo "==> 2/6 test"
  npm test
else
  echo
  echo "==> 2/6 test（已跳过：--skip-tests）"
fi

echo
echo "==> 3/6 build + pack"
npm run build
npm pack
test -f "$TARBALL" || { echo "没有生成 $TARBALL" >&2; exit 1; }
LIST="$(mktemp)"
tar -tzf "$TARBALL" > "$LIST"
grep -qx "package/lib/index.js" "$LIST"
grep -qx "package/cordis.patch.yml" "$LIST"
grep -qx "package/locale/zh.json" "$LIST"
rm -f "$LIST"
echo "tarball 校验通过：$TARBALL"

if [ "$DRY_RUN" -eq 1 ]; then
  echo
  echo "==> --dry-run：到此为止，没有 commit/tag/push。"
  exit 0
fi

echo
echo "==> 4/6 commit"
git add -A
if git diff --cached --quiet; then
  echo "没有文件改动，只更新 tag"
else
  git commit -m "chore(release): ${TAG}"
fi
git tag -f -a "$TAG" -m "dsh-era-harness ${VERSION}"

echo
echo "==> 5/6 push master + tag"
git push origin HEAD:master

if git ls-remote --exit-code --tags origin "refs/tags/${TAG}" >/dev/null 2>&1; then
  if curl -fsS -H "Accept: application/vnd.github+json" \
    "https://api.github.com/repos/${REPO_SLUG}/releases/tags/${TAG}" >/dev/null 2>&1; then
    echo "远程已有 ${TAG} 的 Release，force 更新 tag"
    git push origin "$TAG" --force
  else
    echo "远程已有 ${TAG} 但没有 Release；删除后重建，确保 Actions 触发"
    git push origin ":refs/tags/${TAG}"
    git push origin "$TAG"
  fi
else
  git push origin "$TAG"
fi

echo
echo "==> 6/6 等 GitHub Actions 发布并验货"
echo "Actions: https://github.com/${REPO_SLUG}/actions"
URL="https://github.com/${REPO_SLUG}/releases/download/${TAG}/${TARBALL}"

TMP_TGZ="$(mktemp)"
TMP_LIST="$(mktemp)"
trap 'rm -f "$TMP_TGZ" "$TMP_LIST"' EXIT

# 不用 HEAD 探测：GitHub 的 release-assets 跳转对 HEAD 不友好，会误报超时。
OK=0
for _ in $(seq 1 90); do
  if curl -fsSL "$URL" -o "$TMP_TGZ" 2>/dev/null; then
    OK=1
    break
  fi
  sleep 5
done

if [ "$OK" -ne 1 ]; then
  echo "等待超时：Release 资产还没出现。先看 Actions 日志：https://github.com/${REPO_SLUG}/actions" >&2
  exit 1
fi

tar -tzf "$TMP_TGZ" > "$TMP_LIST"
grep -qx "package/lib/index.js" "$TMP_LIST"
echo
echo "发布完成：$URL"
echo "Release 页面：https://github.com/${REPO_SLUG}/releases/tag/${TAG}"
