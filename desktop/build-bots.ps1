# Build only from a clean checkout of the pinned CoreV2 + KTB patch.
$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
if (Test-Path bot-build/src) { throw 'Build in a clean checkout without bot-build/src' }
python prepare-bots.py --classic
if ($LASTEXITCODE) { throw 'Could not prepare CoreV2' }
msbuild bot-build/src/Core.sln /t:Server /m /nologo /v:minimal /p:Configuration=Release /p:Platform=x64
if ($LASTEXITCODE) { throw 'Could not compile CoreV2' }
$dest = 'desktop/local/host/bots'
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item bot-build/src/x64/Release/Core.dll $dest
Copy-Item bot-build/src/LICENSE $dest
Copy-Item bot-build/src/ThirdParty/MinHook/LICENSE.txt "$dest/MinHook.txt"
Copy-Item bot-build/src/ThirdParty/Memcury/LICENSE "$dest/Memcury.txt"
