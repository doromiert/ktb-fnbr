{ lib, stdenvNoCC, nodejs_24, electron, makeWrapper, python3, curl, bubblewrap, _7zz, clamav
, ktbRoot ? ../..
, ktbHost ? if builtins.pathExists (ktbRoot + "/session-host") then ktbRoot + "/session-host" else null
, localArt ? null
}:
let
  # The release archive carries its host. A source build can supply an external
  # directory explicitly. Never copy a complete user installation into the store.
  runtime = if ktbHost == null then null else builtins.path {
    path = ktbHost;
    name = "ktb-session-host";
    filter = path: type:
      let rel = lib.removePrefix (toString ktbHost + "/") path;
      in if type == "directory" then rel == "bots"
        else type == "regular" && builtins.elem rel [
          "KtbHost.exe" "LICENSE" "KtbRemix.dll" "KtbRemix.NOTICES.txt"
          "bots/Core.dll" "bots/LICENSE" "bots/MinHook.txt" "bots/Memcury.txt"
        ];
  };
  artwork = if localArt == null then null else builtins.path {
    path = localArt;
    name = "ktb-local-art";
    filter = path: type: type == "regular"
      && builtins.match "([0-9]|[1-3][0-9]|4[0-4]|athena)[.]jpg|BurbankBigCondensed-Black[.]otf" (baseNameOf path) != null;
  };
in stdenvNoCC.mkDerivation {
  pname = "ktb-desktop";
  version = (lib.importJSON (ktbRoot + "/desktop/package.json")).version;
  src = builtins.path {
    name = "ktb-launcher-source";
    path = ktbRoot;
    filter = path: type:
      let rel = lib.removePrefix (toString ktbRoot + "/") path;
      in if type == "directory" then builtins.elem rel [ "desktop" "desktop/assets" "desktop/packaging" ]
        else type == "regular" && (
          builtins.elem rel [
            "catalog.json" "download-sources.json" "launch-in-steam" "manager.py" "parallel.py" "graphics.py"
            "desktop/start-linux" "desktop/install.py" "desktop/art.json"
            "desktop/index.html" "desktop/package.json"
            "desktop/packaging/icon.cjs" "desktop/packaging/stage.cjs" "desktop/packaging/ktb.desktop"
          ]
          || (builtins.match "desktop/[a-zA-Z0-9_-]+[.](cjs|js|css)" rel != null && rel != "desktop/smoke.cjs")
          || builtins.match "desktop/assets/(Anton|SourceSans)([.]ttf|-OFL[.]txt)" rel != null
          || rel == "desktop/assets/mesh.svg");
  };
  nativeBuildInputs = [ nodejs_24 makeWrapper ];
  dontConfigure = true;
  buildPhase = ''
    runHook preBuild
    node desktop/packaging/stage.cjs linux ${lib.optionalString (runtime != null) (toString runtime)}
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p "$out/share/ktb" "$out/bin"
    cp -R desktop/dist/app/. "$out/share/ktb/"
    ${lib.optionalString (artwork != null) ''
      mkdir -p "$out/share/ktb/desktop/local"
      cp -R ${artwork}/. "$out/share/ktb/desktop/local/"
    ''}
    install -Dm644 desktop/dist/resources/icon.png "$out/share/icons/hicolor/512x512/apps/ktb.png"
    install -Dm644 desktop/dist/resources/ktb.svg "$out/share/icons/hicolor/scalable/apps/ktb.svg"
    install -Dm644 desktop/packaging/ktb.desktop "$out/share/applications/ktb.desktop"
    substituteInPlace "$out/share/applications/ktb.desktop" --replace-fail 'Exec=ktb' "Exec=$out/bin/ktb"
    makeWrapper ${electron}/bin/electron "$out/bin/ktb" \
      --set KTB_MANAGED 1 \
      --add-flags "--class=ktb $out/share/ktb" \
      --prefix PATH : ${lib.makeBinPath [ python3 curl bubblewrap _7zz nodejs_24 clamav ]}
    runHook postInstall
  '';
  meta = {
    description = "KTB Fortnite launcher and local server manager";
    mainProgram = "ktb";
    platforms = [ "x86_64-linux" ];
  };
}
