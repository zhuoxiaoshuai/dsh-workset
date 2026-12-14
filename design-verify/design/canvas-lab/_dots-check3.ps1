Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Bitmap]::FromFile("C:\Users\Administrator\AppData\Local\DoubaoWork\User Data\ClipboardTemp\a88537ee-1b61-42d1-a965-db05a4891ff8.png")
$regions = @(
  @{ x0 = 250; y0 = 270; w = 60; h = 60; label = 'y270-330' },
  @{ x0 = 250; y0 = 340; w = 60; h = 60; label = 'y340-400' },
  @{ x0 = 250; y0 = 470; w = 60; h = 60; label = 'y470-530' },
  @{ x0 = 60;  y0 = 160; w = 60; h = 60; label = 'y160-220 (near placeholder)' }
)
foreach ($r in $regions) {
  $hist = @{}
  for ($x = $r.x0; $x -lt ($r.x0 + $r.w); $x++) {
    for ($y = $r.y0; $y -lt ($r.y0 + $r.h); $y++) {
      $c = $img.GetPixel($x, $y)
      $k = "$($c.R),$($c.G),$($c.B)"
      $hist[$k] = ($hist[$k] + 1)
    }
  }
  "$($r.label): unique=$($hist.Count)"
  $hist.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 4 | ForEach-Object { "   $($_.Key) x$($_.Value)" }
}
$img.Dispose()
