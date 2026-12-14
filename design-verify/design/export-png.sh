#!/usr/bin/env bash
# 导出全部设计稿截图（浅色 + 深色）。每次渲染都重新加载宿主 CSS，不缓存任何 token 值。
set -u
CHROME="/c/Program Files/Google/Chrome/Application/chrome.exe"
DIR="G:/ai/DSH/workset-design-verify/design"
OUT="G:\\ai\\DSH\\workset-design-verify\\design"

# 视图名|宽|高
VIEWS="preset-desktop|1280|900
preset-mobile|390|844
record-flow-desktop|1280|900
record-timeline-desktop|1280|900
record-mobile|390|844
states-matrix|1280|2749"

fail=0
for row in $VIEWS; do
  name=$(echo "$row" | cut -d'|' -f1)
  w=$(echo "$row" | cut -d'|' -f2)
  h=$(echo "$row" | cut -d'|' -f3)
  for theme in light dark; do
    png="${name}-${theme}.png"
    "$CHROME" --headless=new --disable-gpu --virtual-time-budget=6000 \
      --hide-scrollbars --window-size="${w},${h}" \
      "--screenshot=${OUT}\\${png}" \
      "file:///G:/ai/DSH/workset-design-verify/design/${name}.html?theme=${theme}" 2>/dev/null
    if [ -s "$DIR/$png" ]; then
      size=$(stat -c%s "$DIR/$png")
      printf "OK   %-34s %sx%-5s %8s bytes\n" "$png" "$w" "$h" "$size"
    else
      printf "FAIL %-34s (missing or empty)\n" "$png"
      fail=1
    fi
  done
done
exit $fail
