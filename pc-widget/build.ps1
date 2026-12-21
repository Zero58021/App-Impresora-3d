$ErrorActionPreference = 'Stop'

$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path $csc)) {
  throw "No se encontro el compilador C# en $csc"
}

$outExe = Join-Path $dir 'KobraS1Widget.exe'
$src = Join-Path $dir 'KobraS1Widget.cs'
$manifest = Join-Path $dir 'app.manifest'
$wv2Core = Join-Path $dir 'Microsoft.Web.WebView2.Core.dll'
$wv2WinForms = Join-Path $dir 'Microsoft.Web.WebView2.WinForms.dll'

& $csc `
  -nologo `
  -platform:x64 `
  -target:winexe `
  -optimize+ `
  "-win32manifest:$manifest" `
  "-out:$outExe" `
  -r:System.dll `
  -r:System.Core.dll `
  -r:System.Drawing.dll `
  -r:System.Windows.Forms.dll `
  -r:System.Net.Http.dll `
  -r:System.Web.Extensions.dll `
  "-r:$wv2Core" `
  "-r:$wv2WinForms" `
  $src

if ($LASTEXITCODE -ne 0) {
  throw "Fallo la compilacion (codigo $LASTEXITCODE)"
}

Write-Output "Compilado correctamente: $outExe"
