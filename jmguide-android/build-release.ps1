# Windows, JDK 21+ and Android SDK required. Keep signing key outside the repo.
$ErrorActionPreference = 'Stop'

$scriptDir = $PSScriptRoot
$repoRoot = Split-Path $scriptDir -Parent
$androidDir = Join-Path $scriptDir 'android'
$buildBase = Join-Path $env:LOCALAPPDATA 'jounetsu-jmguide-build'
$releaseApk = Join-Path $buildBase 'app\outputs\apk\sideload\release\app-sideload-release.apk'
$playAab = Join-Path $buildBase 'app\outputs\bundle\playRelease\app-play-release.aab'
$destApk = Join-Path $repoRoot 'downloads\jounetsu-jmguide.apk'
$initScript = Join-Path $env:TEMP ("jmguide-redirect-build-" + [guid]::NewGuid().ToString('N') + '.gradle')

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
    # Sync Capacitor config & offline HTML into Android assets before build
    $assetsDir = Join-Path $androidDir 'app\src\main\assets'
    $assetsPublicDir = Join-Path $assetsDir 'public'
    New-Item -ItemType Directory -Force -Path $assetsPublicDir | Out-Null
    Copy-Item -Force (Join-Path $scriptDir 'capacitor.config.json') (Join-Path $assetsDir 'capacitor.config.json')
    Copy-Item -Force (Join-Path $scriptDir 'www\index.html') (Join-Path $assetsPublicDir 'index.html')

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

    # Build outside OneDrive to avoid AccessDeniedException ACL issues on app/build
    $gradleInit = @"
gradle.allprojects { proj ->
    def base = new File(System.getenv("LOCALAPPDATA"), "jounetsu-jmguide-build")
    if (proj.name == "android") {
        proj.layout.buildDirectory.set(new File(base, "root"))
    } else {
        proj.layout.buildDirectory.set(new File(base, proj.name))
    }
}
"@
    Set-Content -Path $initScript -Value $gradleInit -Encoding ASCII

    Push-Location $androidDir
    try {
        & .\gradlew.bat --init-script $initScript assembleSideloadRelease bundlePlayRelease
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
    if (Test-Path $initScript) {
        Remove-Item -Force -Path $initScript -ErrorAction SilentlyContinue
    }
}
