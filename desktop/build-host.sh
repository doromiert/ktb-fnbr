#!/usr/bin/env bash
# v1.9.2 plus the upstream build table through v14.00 and experimental v14.10–14.30.
set -euo pipefail
cd "$(dirname "$0")"
commit=56f474236bd133ba3fcc19806fc8ac9fa8e3caa1
root="$PWD"
out_dir=${KTB_HOST_OUTPUT:-"$root/local/host"}
mkdir -p local "$out_dir"
out_dir=$(cd "$out_dir" && pwd -P)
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
# Avoid an enclosing checkout silently skipping paths in the exported source.
GIT_CEILING_DIRECTORIES="$root/local" git apply host/priority.patch host/remix.patch
dotnet publish host/KtbHost.csproj -c Release -r win-x64 -p:Version=1.9.2 -p:EnableWindowsTargeting=true -o out --nologo
cp LICENSE "$out_dir/LICENSE"
cp out/KtbHost.exe "$out_dir/KtbHost.exe"
if [[ -n ${KTB_HOST_OUTPUT:-} ]]; then
  # The single-file host compresses its .NET assemblies. Record the source
  # revision and exact output for the separate chapter packaging step.
  printf '%s\n' "$commit" > "$out_dir/host-build"
  (cd "$out_dir" && sha256sum KtbHost.exe) >> "$out_dir/host-build"
fi
