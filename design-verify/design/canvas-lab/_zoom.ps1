Add-Type -AssemblyName System.Drawing
$pairs = @(
  @{ src = 'G:\ai\DSH\dsh-workset\design-verify\design\canvas-lab\after-match.png'; out = 'G:\ai\DSH\dsh-workset\design-verify\design\canvas-lab\zoom-facts-light.png'; x = 44; y = 68; w = 200; h = 130; scale = 3 },
  @{ src = 'G:\ai\DSH\dsh-workset\design-verify\design\canvas-lab\after-dark.png'; out = 'G:\ai\DSH\dsh-workset\design-verify\design\canvas-lab\zoom-facts-dark.png'; x = 36; y = 68; w = 200; h = 130; scale = 3 }
)
foreach ($p in $pairs) {
  $img = [System.Drawing.Bitmap]::FromFile($p.src)
  $w = $p.w * $p.scale; $h = $p.h * $p.scale
  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
  $g.DrawImage($img, (New-Object System.Drawing.Rectangle(0, 0, $w, $h)), (New-Object System.Drawing.Rectangle($p.x, $p.y, $p.w, $p.h)), [System.Drawing.GraphicsUnit]::Pixel)
  $bmp.Save($p.out, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose(); $img.Dispose()
  (Get-Item $p.out).Length
}
