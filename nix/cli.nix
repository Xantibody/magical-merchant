# CLI と MCP サーバーだけのパッケージ。default(Tauri アプリ)から切り出すのは、
# `nix run github:Xantibody/magical-merchant#mcp` と書けるようにするためと、
# アプリ本体を建てる pnpm と Tauri のツールチェーンを、ターミナルで動く
# バイナリのために取り寄せたくないから。
{
  lib,
  rustPlatform,
  fetchurl,
}:
let
  crateApiUrl = "https://crates.io/api/v1/crates";
  crateMirrorUrl = "https://static.crates.io/crates";
  cargoToml = lib.importTOML ../cli/Cargo.toml;
  cargoFlags = [
    "-p"
    "magical-merchant-cli"
  ];
in
rustPlatform.buildRustPackage {
  pname = "magical-merchant-cli";
  inherit (cargoToml.package) version;

  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../Cargo.toml
      ../Cargo.lock
      ../core
      ../cli
      # ワークスペースの解決にだけ要る。ビルドはしない
      ../backend/Cargo.toml
      ../backend/src
      ../backend/build.rs
      ../xtask
      ../tests/bucket
      ../tests/screens/app
    ];
  };

  # package.nix と同じ理由(crates.io の api/v1 が curl 系 UA を 403 で返す)
  cargoDeps =
    (rustPlatform.importCargoLock.override {
      fetchurl =
        args:
        fetchurl (
          args
          // {
            url = lib.replaceStrings [ crateApiUrl ] [ crateMirrorUrl ] args.url;
          }
        );
    })
      {
        lockFile = ../Cargo.lock;
      };

  cargoBuildFlags = cargoFlags;
  # The CI's rust job runs these tests over the whole workspace. Here they
  # would compile the crate a second time, in release, on every build of the
  # package, including the CI's and a user's `nix run` that misses Cachix
  doCheck = false;

  meta = {
    description = "Terminal client and MCP server for a Magical Merchant journal";
    mainProgram = "magical-merchant";
  };
}
