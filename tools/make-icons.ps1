# Generates icons/icon{16,32,48,128}.png: a black rounded square with a bold white bookmark
# and a "save" arrow cut into it. Monochrome and readable down to 16 px.
Add-Type -AssemblyName System.Drawing
$out = Join-Path $PSScriptRoot "..\icons"
New-Item -ItemType Directory -Force $out | Out-Null

function New-RoundedRect([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}
function P([float]$x, [float]$y) { New-Object System.Drawing.PointF $x, $y }

$black = [System.Drawing.Color]::FromArgb(255, 17, 17, 17)
foreach ($size in 16, 32, 48, 128) {
  $s = $size / 128.0
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"
  $g.Clear([System.Drawing.Color]::Transparent)

  # white rim (keeps the icon visible on dark toolbars), then the black squircle
  $rim = New-RoundedRect (2 * $s) (2 * $s) (124 * $s) (124 * $s) (32 * $s)
  $g.FillPath([System.Drawing.Brushes]::White, $rim)
  $inset = [Math]::Max(1, 9 * $s)
  $tile = New-RoundedRect $inset $inset ($size - 2 * $inset) ($size - 2 * $inset) (26 * $s)
  $g.FillPath((New-Object System.Drawing.SolidBrush $black), $tile)

  # bold white bookmark with slightly rounded top
  $bm = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = 8 * $s
  $bm.AddArc((36 * $s), (24 * $s), (2 * $r), (2 * $r), 180, 90)
  $bm.AddArc((92 * $s) - 2 * $r, (24 * $s), (2 * $r), (2 * $r), 270, 90)
  $bm.AddLines([System.Drawing.PointF[]]@((P (92*$s) (104*$s)), (P (64*$s) (84*$s)), (P (36*$s) (104*$s))))
  $bm.CloseFigure()
  $g.FillPath([System.Drawing.Brushes]::White, $bm)

  # "save" arrow cut out of the bookmark
  $w = [Math]::Max(1.6, 9 * $s)
  $pen = New-Object System.Drawing.Pen $black, $w
  $pen.StartCap = "Round"; $pen.EndCap = "Round"; $pen.LineJoin = "Round"
  $g.DrawLine($pen, (P (64*$s) (38*$s)), (P (64*$s) (64*$s)))
  $g.DrawLines($pen, [System.Drawing.PointF[]]@((P (52*$s) (54*$s)), (P (64*$s) (66*$s)), (P (76*$s) (54*$s))))

  $bmp.Save((Join-Path $out "icon$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
Write-Output "Icons written to $out"
