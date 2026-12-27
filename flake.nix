{
  description = "Magical Merchant: Rust core and Tauri app, synced through an S3-compatible bucket";

  # AIDEV-NOTE: no cachix in nixConfig. No devShell needs it, and an untrusted installing user ignores it anyway (docs/install.md)
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
    rust-overlay = {
      url = "github:oxalica/rust-overlay";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    treefmt-nix = {
      url = "github:numtide/treefmt-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      rust-overlay,
      treefmt-nix,
    }:
    let
      # No x86_64-darwin: nixpkgs 26.11 dropped it, so merely listing it makes
      # evaluation throw. Neither CI (ubuntu / macos-latest) nor distribution
      # runs there
      systems = [
        "aarch64-darwin"
        "x86_64-linux"
        "aarch64-linux"
      ];
      eachSystem =
        f:
        nixpkgs.lib.genAttrs systems (
          system:
          f (
            import nixpkgs {
              inherit system;
              overlays = [ (import rust-overlay) ];
              config.allowUnfree = true;
              config.android_sdk.accept_license = true;
            }
          )
        );
      treefmtFor = pkgs: treefmt-nix.lib.evalModule pkgs ./nix/treefmt.nix;
      # Wraps a module with this flake's packages as the defaults. nixpkgs has
      # no such package, so mkPackageOption's own default fails to evaluate
      withPackages =
        module: namespace:
        { pkgs, lib, ... }:
        let
          packages = self.packages.${pkgs.stdenv.hostPlatform.system};
        in
        {
          imports = [ module ];
          ${namespace}.magical-merchant = {
            package = lib.mkDefault packages.default;
            cli.package = lib.mkDefault packages.cli;
          };
        };
    in
    {
      packages = eachSystem (pkgs: rec {
        default = pkgs.callPackage ./nix/package.nix { };
        # Changing pnpm-lock.yaml silently rots the hash in package.nix, and only
        # nix build (the macOS distribution path) breaks, later. Exposed on its
        # own so CI can check it alone
        pnpm-deps = default.pnpmDeps;
        # One binary for listing, $EDITOR editing and the MCP server from a
        # terminal. It needs none of the app's toolchain
        cli = pkgs.callPackage ./nix/cli.nix { };
        # The entry point AI clients start with
        # `nix run github:Xantibody/magical-merchant#mcp`. A thin skin that calls
        # `magical-merchant mcp` instead of building cli again
        mcp = pkgs.writeShellScriptBin "magical-merchant-mcp" ''
          exec "${cli}/bin/magical-merchant" mcp "$@"
        '';
      });

      # `nix run github:Xantibody/magical-merchant`. On macOS the binary lives
      # inside the .app, where `nix run`'s bin/ lookup does not reach
      apps = eachSystem (
        pkgs:
        let
          app = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
        in
        {
          default = {
            type = "app";
            program =
              if pkgs.stdenv.hostPlatform.isDarwin then
                "${app}/Applications/Magical Merchant.app/Contents/MacOS/${app.meta.mainProgram}"
              else
                pkgs.lib.getExe app;
            meta.description = app.meta.description;
          };
        }
      );

      formatter = eachSystem (pkgs: (treefmtFor pkgs).config.build.wrapper);
      checks = eachSystem (
        pkgs:
        {
          formatting = (treefmtFor pkgs).config.build.check self;
        }
        // pkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          # Boots a VM, so `nix flake check` wants KVM on Linux
          nixos-module = pkgs.testers.runNixOSTest (import ./nix/nixos-test.nix { inherit self; });
        }
      );

      devShells = eachSystem (pkgs: import ./nix/devshells.nix { inherit pkgs; });

      darwinModules.default = withPackages ./nix/darwin-module.nix "services";
      nixosModules.default = withPackages ./nix/nixos-module.nix "services";
      homeManagerModules.default = withPackages ./nix/home-module.nix "programs";
    };
}
