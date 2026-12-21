# Windows, JDK 21+ and Android SDK required. Keep signing key outside the repo.
$ErrorActionPreference = 'Stop'

$scriptDir = $PSScriptRoot
$repoRoot = Split-Path $scriptDir -Parent
$androidDir = Join-Path $scriptDir 'android'
$releaseApk = Join-Path $androidDir 'app\build\outputs\apk\release\app-release.apk'
$destApk = Join-Path $repoRoot 'downloads\jounetsu-map.apk'

$keys = Join-Path $env:USERPROFILE '.android\jounetsu-map'
$key = Join-Path $keys 'release.p12'
$passFile = Join-Path $keys 'password.txt'

$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$apksigner = Get-ChildItem (Join-Path $sdk 'build-tools') -Recurse -Filter 'apksigner.bat' -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending |
    Select-Object -First 1 -ExpandProperty FullName
if (-not $apksigner) {
    throw "apksigner.bat not found under $sdk\build-tools"
}

try {
    if (-not (Test-Path $key)) {
        if ((Test-Path $passFile) -or (Test-Path $destApk)) {
            throw @"
Release signing key not found: $key
Existing APK or password.txt was detected, so generating a new key is blocked to prevent signature mismatch.
Restore both release.p12 and password.txt from:
  OneDrive\Documents\情熱MAP開発環境\android-signing-backup\jounetsu-map\
to:
  $keys
Expected certificate SHA-256:
  41:DF:DC:BD:DD:15:4D:75:FC:E1:B8:09:C2:ED:1B:1C:96:DC:B7:49:20:C3:99:A3:8F:C1:05:17:92:45:81:F9
"@
        }
        New-Item -ItemType Directory -Force -Path $keys | Out-Null
        $env:JOUNETSUMAP_KEY_PASS = [guid]::NewGuid().ToString('N')
        & keytool -genkeypair `
            -keystore $key `
            -storetype PKCS12 `
            '-storepass:env' JOUNETSUMAP_KEY_PASS `
            -alias jounetsumap `
            -keyalg RSA `
            -keysize 3072 `
            -validity 10000 `
            -dname "CN=JounetsuMAP, O=JounetsuMAP, C=JP"
        if ($LASTEXITCODE -ne 0) {
            throw "keytool failed: $LASTEXITCODE"
        }
        Set-Content -Path $passFile -Value $env:JOUNETSUMAP_KEY_PASS -Encoding ASCII -NoNewline
        Write-Host "Generated new release keystore at $key"
    }

    Push-Location $androidDir
    try {
        & .\gradlew.bat assembleRelease
        if ($LASTEXITCODE -ne 0) {
            throw "gradlew assembleRelease failed: $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }

    if (-not (Test-Path $releaseApk)) {
        throw "Expected release APK not found: $releaseApk"
    }

    Write-Host "=== Verifying release APK signature ==="
    & $apksigner verify --verbose --print-certs $releaseApk
    if ($LASTEXITCODE -ne 0) {
        throw "apksigner verify failed: $LASTEXITCODE"
    }

    New-Item -ItemType Directory -Force -Path (Split-Path $destApk -Parent) | Out-Null
    Copy-Item -Path $releaseApk -Destination $destApk -Force
    Write-Host "Copied signed release APK to $destApk"
} finally {
    $env:JOUNETSUMAP_KEY_PASS = $null
}
