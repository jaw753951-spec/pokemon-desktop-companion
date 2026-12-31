param($a, $b, $out)
Add-Type -AssemblyName System.Drawing
$ia = [System.Drawing.Image]::FromFile($a); $ib = [System.Drawing.Image]::FromFile($b)
$w = 960; $h = [int]($ia.Height * 960 / $ia.Width)
$bmp = New-Object System.Drawing.Bitmap (2 * $w + 8), $h
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.Clear([System.Drawing.Color]::Black)
$g.InterpolationMode = 'HighQualityBicubic'
$g.DrawImage($ia, 0, 0, $w, $h); $g.DrawImage($ib, $w + 8, 0, $w, $h)
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png); $ia.Dispose(); $ib.Dispose(); $g.Dispose(); $bmp.Dispose()
