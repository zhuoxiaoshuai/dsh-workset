Add-Type -AssemblyName System.Drawing
$srcBefore = "C:\Users\Administrator\AppData\Local\DoubaoWork\User Data\ClipboardTemp\a88537ee-1b61-42d1-a965-db05a4891ff8.png"
$srcAfter  = "G:\ai\DSH\dsh-workset\design-verify\design\canvas-lab\after-narrow611.png"
$out       = "G:\ai\DSH\dsh-workset\design-verify\design\canvas-lab\compare-narrow.png"
$before = [System.Drawing.Bitmap]::FromFile($srcBefore)
$after  = [System.Drawing.Bitmap]::FromFile($srcAfter)
$W = 754; $H = 692; $gap = 32; $pad = 24
$bmp = New-Object System.Drawing.Bitmap($W, $H)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::White)
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$fontH = New-Object System.Drawing.Font("Microsoft YaHei", 10, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
$fontN = New-Object System.Drawing.Font("Microsoft YaHei", 8.5, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point)
$gray = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 107, 107, 107))
$dark = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 31, 31, 31))
$pen  = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 226, 226, 226), 1)
$g.DrawString("改前", $fontH, $dark, $pad, 16)
$g.DrawString("用户截图 · 349 宽 · 方块居中、占位块贴左", $fontN, $gray, ($pad + 34), 18)
$g.DrawString("改后", $fontH, $dark, ($pad + 349 + $gap), 16)
$g.DrawString("同一条件 · 方块与占位块同列、点阵铺满", $fontN, $gray, ($pad + 349 + $gap + 34), 18)
$y = 52
$g.DrawImage($before, (New-Object System.Drawing.Rectangle($pad, $y, 349, 611)))
$g.DrawRectangle($pen, $pad, $y, 349, 611)
$rectAfter = New-Object System.Drawing.Rectangle(($pad + 349 + $gap), $y, 349, 611)
$srcRect = New-Object System.Drawing.Rectangle(24, 49, 349, 611)
$g.DrawImage($after, $rectAfter, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
$g.DrawRectangle($pen, ($pad + 349 + $gap), $y, 349, 611)
$g.DrawString("① 方块与占位块同列   ② 标题带 + 目标/工具两行   ③ × 与标题同轴   ④ 点阵铺满可见区域、缩放条归左", $fontN, $gray, $pad, 674)
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose(); $before.Dispose(); $after.Dispose()
(Get-Item $out).Length
