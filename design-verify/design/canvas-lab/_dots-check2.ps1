Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Bitmap]::FromFile("C:\Users\Administrator\AppData\Local\DoubaoWork\User Data\ClipboardTemp\a88537ee-1b61-42d1-a965-db05a4891ff8.png")
$y0 = 300; $y1 = 480
$byX = @{}; $byY = @{}; $count = 0
for ($x = 30; $x -lt 340; $x++) {
  for ($y = $y0; $y -lt $y1; $y++) {
    $c = $img.GetPixel($x, $y)
    if ($c.R -eq 229 -and $c.G -eq 229 -and $c.B -eq 229) {
      $count++
      $byX[$x] = ($byX[$x] + 1)
      $byY[$y] = ($byY[$y] + 1)
    }
  }
}
"count=$count"
"x columns with hits: " + (($byX.Keys | Sort-Object) -join ',')
"y rows (first 10): " + (($byY.Keys | Sort-Object | Select-Object -First 10) -join ',')
$img.Dispose()
