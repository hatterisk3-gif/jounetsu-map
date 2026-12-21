# Windows, JDK 21+ and Android SDK required. Keep signing key outside the repo.
$ErrorActionPreference = 'Stop'

$scriptDir = $PSScriptRoot
$repoRoot = Split-Path $scriptDir -Parent
$androidDir = Join-Path $scriptDir 'android'
$releaseApk = Join-Path $androidDir 'app\build\outputs\apk\sideload\release\app-sideload-release.apk'
$playAab = Join-Path $androidDir 'app\build\outputs\bundle\playRelease\app-play-release.aab'
$destApk = Join-Path $repoRoot 'downloads\jounetsu-jguide.apk'

$keys = Join-Path $env:USERPROFILE '.android\jounetsu-jguide'
$key = Join-Path $keys 'release.p12'
$passFile = Join-Path $keys 'password.txt'

if (-not $env:JAVA_HOME) {
    $jdk = 'C:\Program Files\Microsoft\jdk-21.0.13.103-hotspot'
    if (Test-Path (Join-Path $jdk 'bin\java.exe')) {
        $env:JAVA_HOME = $jdk
        $env:Path = "$env:JAVA_HOME\bin;" + $env:Path
    }
}

$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$apksigner = Get-ChildItem (Join-Path $sdk 'build-tools') -Recurse -Filter 'apksigner.bat' -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending |
    Select-Object -First 1 -ExpandProperty FullName
if (-not $apksigner) {
    throw "apksigner.bat not found under $sdk\build-tools"
}

try {
    if (-not (Test-Path $key)) {
        New-Item -ItemType Directory -Force -Path $keys | Out-Null
        $env:JOUNETSUJGUIDE_KEY_PASS = [guid]::NewGuid().ToString('N')
        & keytool -genkeypair `
            -keystore $key `
            -storetype PKCS12 `
            '-storepass:env' JOUNETSUJGUIDE_KEY_PASS `
            -alias jounetsujguide `
            -keyalg RSA `
            -keysize 3072 `
            -validity 10000 `
            -dname "CN=JounetsuJGuide, O=JounetsuMAP, C=JP"
        if ($LASTEXITCODE -ne 0) { throw "keytool failed: $LASTEXITCODE" }
        Set-Content -Path $passFile -Value $env:JOUNETSUJGUIDE_KEY_PASS -Encoding ASCII -NoNewline
        Write-Host "Generated new release keystore at $key"
    }

    if (-not (Test-Path $passFile)) {
        throw "Release keystore password file not found: $passFile"
    }
    $env:JOUNETSUJGUIDE_KEY_PASS = [System.IO.File]::ReadAllText($passFile).Trim()

    Push-Location $androidDir
    try {
        & .\gradlew.bat assembleSideloadRelease bundlePlayRelease
        if ($LASTEXITCODE -ne 0) { throw "gradlew release build failed: $LASTEXITCODE" }
    } finally {
        Pop-Location
    }

    if (-not (Test-Path $releaseApk)) {
        throw "Expected sideload APK not found: $releaseApk"
    }

    $verify = & $apksigner verify --verbose --print-certs $releaseApk 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) { throw "APK signature verify failed:`n$verify" }
    Write-Host $verify

    New-Item -ItemType Directory -Force -Path (Split-Path $destApk -Parent) | Out-Null
    Copy-Item -Path $releaseApk -Destination $destApk -Force
    Write-Host "Copied signed release APK to $destApk"
    if (Test-Path $playAab) {
        Write-Host "Play AAB ready: $playAab"
    }
} finally {
    $env:JOUNETSUJGUIDE_KEY_PASS = $null
}
