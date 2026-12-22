# Only run on the hosted throwaway job. No access to the real app or model.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:REMI_RUNNER -ne 'github-hosted') { throw 'Hosted CI only' }
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$setup = (Resolve-Path "dist/check/win/RemiPet-Check-$version-x64-Setup.exe").Path
if ((Get-FileHash $setup -Algorithm SHA256).Hash -ne ((Get-Content "$setup.sha256") -split ' ')[0]) { throw 'Checksum mismatch' }
$dir = Join-Path $env:RUNNER_TEMP "installer-$([guid]::NewGuid())\RemiPet Check"
$links = @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('DesktopDirectory')) | ForEach-Object { Join-Path $_ 'RemiPet Check.lnk' }
function Get-CheckEntry {
    Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'RemiPet Check' }
}
function Invoke-Setup([string]$program,[string]$options) {
    $p=Start-Process -FilePath $program -ArgumentList $options -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "Setup failed $($p.ExitCode)" }
}
if ((Get-CheckEntry) -or ($links | Where-Object {Test-Path $_})) { throw 'Existing install' }
foreach ($pass in 'install','reinstall') {
    Invoke-Setup $setup "/S /currentuser /D=$dir"
    $entries = @(Get-CheckEntry)
    if ($entries.Count -ne 1 -or $entries[0].DisplayVersion -ne $version) { throw 'Uninstall registration missing' }
    $app = Join-Path $dir 'RemiPet Check.exe'
    if (!(Test-Path $app) -or (Get-Item $app).VersionInfo.ProductVersion -notlike "$version*") { throw 'Product metadata mismatch' }
    foreach ($lnk in $links) {
        if (!(Test-Path $lnk) -or (New-Object -ComObject WScript.Shell).CreateShortcut($lnk).TargetPath -ne $app) { throw "Shortcut missing $lnk" }
    }
    node scripts/smoke.cjs $app
    if ($LASTEXITCODE -ne 0) { throw 'Installed launch failed' }
    Write-Host "$pass OK with desktop and Start menu links"
}
$uninstaller = Join-Path $dir 'Uninstall RemiPet Check.exe'
if (!$entries[0].UninstallString.Contains($uninstaller)) { throw 'Unexpected uninstaller' }
Invoke-Setup $uninstaller '/S /currentuser'
for ($i=0; $i -lt 30 -and (Test-Path $app); $i++) { Start-Sleep 1 }
if ((Test-Path $app) -or (Get-CheckEntry) -or ($links | Where-Object {Test-Path $_})) { throw 'Uninstall incomplete' }
Write-Host 'Uninstall and registration cleanup OK'
