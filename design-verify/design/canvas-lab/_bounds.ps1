Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Bitmap]::FromFile("C:\Users\Administrator\AppData\Local\DoubaoWork\User Data\ClipboardTemp\a88537ee-1b61-42d1-a965-db05a4891ff8.png")
$rowY = 300
$xHits = @()
for ($x = 0; $x -lt $img.Width; $x++) {
  $c = $img.GetPixel($x, $rowY)
  if ($c.R -lt 250) { $xHits += "$x($($c.R))" }
}
"row300 non-white x: " + ($xHits -join ' ')
$colX = 170
$yHits = @()
for ($y = 0; $y -lt $img.Height; $y++) {
  $c = $img.GetPixel($colX, $y)
  if ($c.R -lt 250) { $yHits += "$y($($c.R))" }
}
"col170 non-white y (first 40): " + (($yHits | Select-Object -First 40) -join ' ')
"col170 non-white y (last 20): " + (($yHits | Select-Object -Last 20) -join ' ')
$img.Dispose()
