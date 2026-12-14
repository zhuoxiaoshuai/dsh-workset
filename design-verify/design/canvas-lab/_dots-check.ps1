Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Bitmap]::FromFile("C:\Users\Administrator\AppData\Local\DoubaoWork\User Data\ClipboardTemp\a88537ee-1b61-42d1-a965-db05a4891ff8.png")
$regions = @(
  @{ y0 = 120; h = 200; label = 'top' },
  @{ y0 = 300; h = 200; label = 'mid' },
  @{ y0 = 500; h = 100; label = 'bottom' }
)
foreach ($r in $regions) {
  $colors = @{}
  for ($x = 40; $x -lt 330; $x += 2) {
    for ($y = $r.y0; $y -lt ($r.y0 + $r.h); $y += 2) {
      $c = $img.GetPixel($x, $y)
      $colors["$($c.R),$($c.G),$($c.B)"] = 1
    }
  }
  "$($r.label): unique=$($colors.Count)"
  $colors.Keys | Sort-Object | Select-Object -First 6 | ForEach-Object { "  $_" }
}
$img.Dispose()
