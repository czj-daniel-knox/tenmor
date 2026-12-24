$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$root=Split-Path $PSScriptRoot -Parent
$src=Join-Path $root 'assets\app-icon.png'
if(!(Test-Path -LiteralPath $src)){throw "Missing icon source: $src"}
$ico=Join-Path $PSScriptRoot 'Desktop\app.ico'
$img=[Drawing.Image]::FromFile($src)
$frames=@()
try{
 foreach($size in 16,20,24,32,40,48,64,128,256){
  $bitmap=[Drawing.Bitmap]::new($size,$size,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g=[Drawing.Graphics]::FromImage($bitmap)
  $ms=[IO.MemoryStream]::new()
  try{
   $g.Clear([Drawing.Color]::Transparent)
   $g.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::HighQuality
   $g.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
   $g.CompositingQuality=[Drawing.Drawing2D.CompositingQuality]::HighQuality
   $g.PixelOffsetMode=[Drawing.Drawing2D.PixelOffsetMode]::HighQuality
   $g.DrawImage($img,0,0,$size,$size)
   $bitmap.Save($ms,[Drawing.Imaging.ImageFormat]::Png)
   $bytes=$ms.ToArray()
   $frames+=@([pscustomobject]@{Size=$size%256;Bytes=$bytes})
   if($size -eq 128){
     [IO.File]::WriteAllBytes((Join-Path $root 'studio\web\favicon.png'),$bytes)
     $encoded=[Convert]::ToBase64String($bytes)
     $svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><image width="128" height="128" href="data:image/png;base64,'+$encoded+'"/></svg>'
     foreach($name in 'plugin\assets\logo.svg','studio\web\favicon.svg'){
       [IO.File]::WriteAllText((Join-Path $root $name),$svg,[Text.UTF8Encoding]::new($false))
     }
   }
   if($size -eq 256){
     [IO.File]::WriteAllBytes((Join-Path $root 'plugin\assets\logo.png'),$bytes)
   }
  }finally{$g.Dispose();$bitmap.Dispose();$ms.Dispose()}
 }
 $hiBmp=[Drawing.Bitmap]::new(512,512,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
 $hiG=[Drawing.Graphics]::FromImage($hiBmp)
 $hiMs=[IO.MemoryStream]::new()
 try{
  $hiG.Clear([Drawing.Color]::Transparent)
  $hiG.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::HighQuality
  $hiG.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $hiG.CompositingQuality=[Drawing.Drawing2D.CompositingQuality]::HighQuality
  $hiG.PixelOffsetMode=[Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $hiG.DrawImage($img,0,0,512,512)
  $hiBmp.Save($hiMs,[Drawing.Imaging.ImageFormat]::Png)
  [IO.File]::WriteAllBytes((Join-Path $root 'shared\ui\brand-icon.png'),$hiMs.ToArray())
 }finally{$hiG.Dispose();$hiBmp.Dispose();$hiMs.Dispose()}
}finally{$img.Dispose()}
$dst=[IO.BinaryWriter]::new([IO.File]::Create($ico))
try{
 $dst.Write([int16]0);$dst.Write([int16]1);$dst.Write([int16]$frames.Length)
 $offset=6+16*$frames.Length
 foreach($f in $frames){
  $dst.Write([byte]$f.Size);$dst.Write([byte]$f.Size)
  $dst.Write([int16]0);$dst.Write([int16]1);$dst.Write([int16]32)
  $dst.Write([int]$f.Bytes.Length);$dst.Write([int]$offset);$offset+=$f.Bytes.Length
 }
 foreach($f in $frames){$dst.Write($f.Bytes)}
}finally{$dst.Dispose()}
