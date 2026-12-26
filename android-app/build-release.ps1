# Windows, JDK 21+ and Android SDK required. Keep signing key outside the repo.
$ErrorActionPreference = 'Stop'

$scriptDir = $PSScriptRoot
$repoRoot = Split-Path $scriptDir -Parent
$androidDir = Join-Path $scriptDir 'android'
$buildBase = Join-Path $env:LOCALAPPDATA 'jounetsu-map-build'
$releaseApk = Join-Path $buildBase 'app\outputs\apk\release\app-release.apk'
$destApk = Join-Path $repoRoot 'downloads\jounetsu-map.apk'
$initScript = Join-Path $env:TEMP ("jounetsu-map-redirect-build-" + [guid]::NewGuid().ToString('N') + '.gradle')

$keys = Join-Path $env:USERPROFILE '.android\jounetsu-map'
$key = Join-Path $keys 'release.p12'
$passFile = Join-Path $keys 'password.txt'
$lineageFile = Join-Path $keys 'signing-lineage'
$debugKey = Join-Path $env:USERPROFILE '.android\debug.keystore'
$debugAlias = 'androiddebugkey'
$debugPass = 'android'

# v1.1-v1.5 were signed with this machine's Android debug certificate.
# v1.6 switched to the release certificate, which Android rejects as a conflicting package.
$legacyDebugSha256 = '37c373f4daff7a1b01493757408394ab078b45451da063567bbe8aac3d5c59b8'
$releaseSha256 = '41dfdcbddd154d75fce1b809c2ed1b1c96dcb74920c399a38fc10517924581f9'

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

function Get-CertSha256([string]$verifyOutput) {
    $line = $verifyOutput | Select-String -Pattern 'certificate SHA-256 digest:\s*([0-9a-fA-F]+)' | Select-Object -First 1
    if (-not $line) { return '' }
    return $line.Matches[0].Groups[1].Value.ToLowerInvariant()
}

function Assert-KeystoreSha256([string]$keystore, [string]$alias, [string]$passEnv, [string]$expected, [string]$label, [string]$storeType) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $keytoolArgs = @('-list', '-keystore', $keystore, '-alias', $alias, '-storepass:env', $passEnv)
        if ($storeType) { $keytoolArgs += @('-storetype', $storeType) }
        $listed = & keytool @keytoolArgs 2>&1 | Out-String
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prev
    }
    if ($code -ne 0) {
        throw "Could not read $label keystore: $keystore"
    }
    $normalized = ($listed -replace '[^0-9A-Fa-f]', '').ToLowerInvariant()
    if ($normalized -notlike "*$expected*") {
        throw "$label certificate SHA-256 does not match the expected fingerprint. Refusing to sign, because a different key would block app updates."
    }
}

function Invoke-ApkSigner([string[]]$ApkArgs) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = & $apksigner @ApkArgs 2>&1 | Out-String
        return @{ Code = $LASTEXITCODE; Output = $output }
    } finally {
        $ErrorActionPreference = $prev
    }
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

    if (-not (Test-Path $passFile)) {
        throw "Release keystore password file not found: $passFile"
    }
    $env:JOUNETSUMAP_KEY_PASS = [System.IO.File]::ReadAllText($passFile).Trim()
    $env:JOUNETSUMAP_DEBUG_PASS = $debugPass
    if ([string]::IsNullOrWhiteSpace($env:JOUNETSUMAP_KEY_PASS)) {
        throw "Release keystore password is empty: $passFile"
    }

    if (-not (Test-Path $debugKey)) {
        throw @"
Legacy debug keystore not found: $debugKey
APKs through v1.5 were signed with this key. It is required so existing installs can update without uninstalling.
Restore debug.keystore from:
  OneDrive\Documents\情熱MAP開発環境\android-signing-backup\jounetsu-map\
"@
    }

    Assert-KeystoreSha256 $debugKey $debugAlias 'JOUNETSUMAP_DEBUG_PASS' $legacyDebugSha256 'Legacy debug' $null
    Assert-KeystoreSha256 $key 'jounetsumap' 'JOUNETSUMAP_KEY_PASS' $releaseSha256 'Release' 'PKCS12'

    # Sync Capacitor config into Android assets before build so insetsHandling cannot drift
    $assetsDir = Join-Path $androidDir 'app\src\main\assets'
    New-Item -ItemType Directory -Force -Path $assetsDir | Out-Null
    Copy-Item -Force (Join-Path $scriptDir 'capacitor.config.json') (Join-Path $assetsDir 'capacitor.config.json')

    # Build outside OneDrive to avoid AccessDeniedException ACL issues on app/build
    $gradleInit = @"
gradle.allprojects { proj ->
    def base = new File(System.getenv("LOCALAPPDATA"), "jounetsu-map-build")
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
        & .\gradlew.bat --init-script $initScript assembleRelease
        if ($LASTEXITCODE -ne 0) {
            throw "gradlew assembleRelease failed: $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }

    if (-not (Test-Path $releaseApk)) {
        throw "Expected release APK not found: $releaseApk"
    }

    New-Item -ItemType Directory -Force -Path $keys | Out-Null
    if (-not (Test-Path $lineageFile)) {
        Write-Host "=== Creating signing lineage from legacy debug key to release key ==="
        $rotated = Invoke-ApkSigner @(
            'rotate', '--out', $lineageFile,
            '--old-signer', '--ks', $debugKey, '--ks-key-alias', $debugAlias, '--ks-pass', 'env:JOUNETSUMAP_DEBUG_PASS', '--key-pass', 'env:JOUNETSUMAP_DEBUG_PASS',
            '--set-installed-data', 'true', '--set-shared-uid', 'false', '--set-permission', 'true', '--set-rollback', 'false', '--set-auth', 'true',
            '--new-signer', '--ks', $key, '--ks-key-alias', 'jounetsumap', '--ks-type', 'PKCS12', '--ks-pass', 'env:JOUNETSUMAP_KEY_PASS', '--key-pass', 'env:JOUNETSUMAP_KEY_PASS'
        )
        if ($rotated.Code -ne 0) {
            throw "apksigner rotate failed: $($rotated.Code)`n$($rotated.Output)"
        }
    }

    Write-Host "=== Signing APK with key rotation so v1.5 and earlier can update ==="
    $signedApk = Join-Path $buildBase 'app\outputs\apk\release\app-release-rotated.apk'
    if (Test-Path $signedApk) { Remove-Item $signedApk -Force }
    $signed = Invoke-ApkSigner @(
        'sign', '--in', $releaseApk, '--out', $signedApk,
        '--v1-signing-enabled', 'false', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true',
        '--min-sdk-version', '26', '--rotation-min-sdk-version', '28',
        '--lineage', $lineageFile,
        '--ks', $debugKey, '--ks-key-alias', $debugAlias, '--ks-pass', 'env:JOUNETSUMAP_DEBUG_PASS', '--key-pass', 'env:JOUNETSUMAP_DEBUG_PASS',
        '--next-signer',
        '--ks', $key, '--ks-key-alias', 'jounetsumap', '--ks-type', 'PKCS12', '--ks-pass', 'env:JOUNETSUMAP_KEY_PASS', '--key-pass', 'env:JOUNETSUMAP_KEY_PASS'
    )
    if ($signed.Code -ne 0) {
        throw "apksigner sign with lineage failed: $($signed.Code)`n$($signed.Output)"
    }
    Move-Item -Path $signedApk -Destination $releaseApk -Force

    Write-Host "=== Verifying rotated release APK ==="
    $v2Result = Invoke-ApkSigner @('verify', '--verbose', '--print-certs', '--min-sdk-version', '26', '--max-sdk-version', '27', $releaseApk)
    if ($v2Result.Code -ne 0) { throw "v2 signature verify failed:`n$($v2Result.Output)" }
    $v3Result = Invoke-ApkSigner @('verify', '--verbose', '--print-certs', '--min-sdk-version', '28', $releaseApk)
    if ($v3Result.Code -ne 0) { throw "v3 signature verify failed:`n$($v3Result.Output)" }
    $v2 = $v2Result.Output
    $v3 = $v3Result.Output
    $v2Sha = Get-CertSha256 $v2
    $v3Sha = Get-CertSha256 $v3
    if ($v2Sha -ne $legacyDebugSha256) {
        throw "Android 8 signature is $v2Sha, expected legacy debug certificate $legacyDebugSha256"
    }
    if ($v3Sha -ne $releaseSha256) {
        throw "Android 9+ signature is $v3Sha, expected release certificate $releaseSha256"
    }
    Write-Host $v3

    New-Item -ItemType Directory -Force -Path (Split-Path $destApk -Parent) | Out-Null
    Copy-Item -Path $releaseApk -Destination $destApk -Force
    Write-Host "Copied signed release APK to $destApk"

    $backupDir = Join-Path (Split-Path $repoRoot -Parent) 'android-signing-backup\jounetsu-map'
    if (Test-Path $backupDir) {
        Copy-Item -Path $debugKey -Destination (Join-Path $backupDir 'debug.keystore') -Force
        Copy-Item -Path $lineageFile -Destination (Join-Path $backupDir 'signing-lineage') -Force
        Write-Host "Updated signing backup with debug.keystore and signing-lineage"
    }
} finally {
    $env:JOUNETSUMAP_KEY_PASS = $null
    $env:JOUNETSUMAP_DEBUG_PASS = $null
    if (Test-Path $initScript) {
        Remove-Item -Force -Path $initScript -ErrorAction SilentlyContinue
    }
}
