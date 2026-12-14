Add-Type -AssemblyName System.Drawing
$srcBefore = "C:\Users\Administrator\AppData\Local\DoubaoWork\User Data\ClipboardTemp\a88537ee-1b61-42d1-a965-db05a4891ff8.png"
$srcAfter  = "G:\ai\DSH\dsh-workset\design-verify\design\canvas-lab\after-match.png"
$out       = "G:\ai\DSH\dsh-workset\design-verify\design\canvas-lab\compare-canvas.png"
$before = [System.Drawing.Bitmap]::FromFile($srcBefore)
$after  = [System.Drawing.Bitmap]::FromFile($srcAfter)
$cw = 306; $ch = 580
$pad = 24; $gap = 32
$W = $pad * 2 + $cw * 2 + $gap
$H = 48 + $ch + 16
$bmp = New-Object System.Drawing.Bitmap($W, $H)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::White)
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$fontH = New-Object System.Drawing.Font("Microsoft YaHei", 9.5, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
$dark = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 31, 31, 31))
$pen  = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 226, 226, 226), 1)
$rightX = $pad + $cw + $gap
$g.DrawString("改前", $fontH, $dark, $pad, 18)
$g.DrawString("改后", $fontH, $dark, $rightX, 18)
$y = 48
$srcB = New-Object System.Drawing.Rectangle(20, 3, $cw, $ch)
$g.DrawImage($before, (New-Object System.Drawing.Rectangle($pad, $y, $cw, $ch)), $srcB, [System.Drawing.GraphicsUnit]::Pixel)
$g.DrawRectangle($pen, $pad, $y, $cw, $ch)
$srcA = New-Object System.Drawing.Rectangle(24, 24, $cw, $ch)
$g.DrawImage($after, (New-Object System.Drawing.Rectangle($rightX, $y, $cw, $ch)), $srcA, [System.Drawing.GraphicsUnit]::Pixel)
$g.DrawRectangle($pen, $rightX, $y, $cw, $ch)
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose(); $before.Dispose(); $after.Dispose()
(Get-Item $out).Length
