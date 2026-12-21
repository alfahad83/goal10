# Builds Football-Scores\goal10.apk from the site files in ..\ . Raise versionCode in AndroidManifest.xml for each update.
# keys\ holds the signing key: without it, phones refuse an update over the installed app.
param([string]$Tools = 'D:\android-tools')
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot; $site = Split-Path $here; $out = "$here\build"
$jdk = (Get-ChildItem "$Tools\jdk" -Directory)[0].FullName
$bt = "$Tools\bt\android-14"; $jar = "$Tools\pf\android-34\android.jar"
$env:JAVA_HOME = $jdk; $env:PATH = "$jdk\bin;$env:PATH"
function Invoke-Step([scriptblock]$b) { & $b; if ($LASTEXITCODE) { throw "failed ($LASTEXITCODE): $b" } }

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force "$out\assets\www", "$out\classes", "$out\dex", "$here\keys" | Out-Null
Get-ChildItem $site -File | Where-Object { $_.Extension -in '.html', '.js', '.css', '.svg', '.png', '.webmanifest' } | Copy-Item -Destination "$out\assets\www"
Copy-Item "$site\logos" "$out\assets\www\logos" -Recurse

Invoke-Step { & "$bt\aapt2.exe" compile --dir "$here\res" -o "$out\res.zip" }
Invoke-Step { & "$bt\aapt2.exe" link -o "$out\a.apk" -I $jar --manifest "$here\AndroidManifest.xml" "$out\res.zip" }
# aapt2 on Windows stores asset paths with backslashes, so the site files are added one by one with forward slashes
Push-Location $out
try {
    $files = Get-ChildItem "assets" -Recurse -File | ForEach-Object { $_.FullName.Substring($out.Length + 1).Replace('\', '/') }
    Invoke-Step { & "$bt\aapt.exe" add "$out\a.apk" $files | Out-Null }
} finally { Pop-Location }
Invoke-Step { & "$jdk\bin\javac.exe" -nowarn -encoding UTF-8 -source 8 -target 8 -bootclasspath $jar -d "$out\classes" "$here\src\com\goal10\app\MainActivity.java" }
$cls = Get-ChildItem "$out\classes" -Recurse -Filter *.class | ForEach-Object FullName
Invoke-Step { & "$jdk\bin\java.exe" -cp "$bt\lib\d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib $jar --output "$out\dex" $cls }
Push-Location "$out\dex"; try { Invoke-Step { & "$bt\aapt.exe" add "$out\a.apk" classes.dex } } finally { Pop-Location }
Invoke-Step { & "$bt\zipalign.exe" -f 4 "$out\a.apk" "$out\b.apk" }

$utf8 = New-Object Text.UTF8Encoding $false
$ks = "$here\keys\release.jks"; $pf = "$here\keys\pass.txt"
if (-not (Test-Path $ks)) {
    [IO.File]::WriteAllText($pf, [guid]::NewGuid().ToString('N'), $utf8)
    Invoke-Step { & "$jdk\bin\keytool.exe" -genkeypair -keystore $ks -storepass:file $pf -alias goal10 -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Goal10' }
}
$apk = "$site\goal10.apk"
Invoke-Step { & "$jdk\bin\java.exe" -jar "$bt\lib\apksigner.jar" sign --ks $ks --ks-pass "file:$pf" --v4-signing-enabled false --out $apk "$out\b.apk" }
Invoke-Step { & "$jdk\bin\java.exe" -jar "$bt\lib\apksigner.jar" verify --verbose $apk }
Remove-Item $out -Recurse -Force
Get-Item $apk | Select-Object Name, Length
