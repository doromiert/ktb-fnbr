#!/usr/bin/env bash
# Build the Windows session host from the same Core hosting library as v1.8.9.
set -euo pipefail
cd "$(dirname "$0")"
commit=812c663b64b726ea4022c229d2423ea824476712
root="$PWD"
mkdir -p local/host
work=$(mktemp -d "$root/local/host-build.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
source_dir=${KTB_LAUNCHER_SRC:-}
if [[ -z "$source_dir" ]]; then
  source_dir="$work/upstream"
  git init -q "$source_dir"
  git -C "$source_dir" fetch -q --depth=1 https://github.com/PongooDev/Core-Launcher.git "$commit"
fi
git -C "$source_dir" archive "$commit" Directory.Build.props LICENSE src/Core.Launcher.Hosting | tar -xf - -C "$work"
cp -R host "$work/host"
cd "$work"
git apply host/priority.patch
dotnet publish host/KtbHost.csproj -c Release -r win-x64 -p:Version=1.8.9 -p:EnableWindowsTargeting=true -o out --nologo
cp LICENSE "$root/local/host/LICENSE"
cp out/KtbHost.exe "$root/local/host/KtbHost.exe"
