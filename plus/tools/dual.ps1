param($out)
Add-Type -AssemblyName System.Drawing
$b = New-Object System.Drawing.Bitmap 1920, 540
$g = [System.Drawing.Graphics]::FromImage($b)
$g.CopyFromScreen(0, 0, 0, 0, $b.Size)
$b.Save($out)
