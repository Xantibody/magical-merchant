# The options the nix-darwin, NixOS and home-manager modules share, and the
# sync-config.json they all write. One definition, so a new sync setting
# cannot reach one platform and miss the others.
{ lib, pkgs }:
{
  options = {
    enable = lib.mkEnableOption "Magical Merchant";

    package = lib.mkPackageOption pkgs "magical-merchant" { };

    # The desktop app and the CLI install separately: a server-like machine
    # takes only the CLI, an everyday one both
    desktop.enable = lib.mkOption {
      type = lib.types.bool;
      default = true;
      description = "Install the desktop app.";
    };

    cli = {
      enable = lib.mkEnableOption "the magical-merchant CLI (list, edit, mcp)";
      package = lib.mkPackageOption pkgs "magical-merchant-cli" { };
    };

    bucketUrl = lib.mkOption {
      type = lib.types.str;
      default = "";
      example = "https://0123456789abcdef.r2.cloudflarestorage.com/notes";
      description = ''
        URL of the S3-compatible bucket to sync through, the bucket's name
        included. Cloudflare shows it as "S3 API" in an R2 bucket's settings.
      '';
    };

    region = lib.mkOption {
      type = lib.types.str;
      default = "auto";
      description = "The bucket's region. R2 has the one named auto.";
    };

    # A key's secret has no option of its own: whatever is written here ends up in
    # the Nix store, which every user of the machine can read. connectionFile
    # names a file outside of it
    accessKeyId = lib.mkOption {
      type = lib.types.str;
      default = "";
      description = ''
        ID of the access key for the bucket. Its secret is entered once in the
        app's Settings, which keep it in the keyring.
      '';
    };

    # A string and not a path: a path would be copied into the store
    connectionFile = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      example = lib.literalExpression "config.sops.secrets.magical-merchant.path";
      description = ''
        Where a file with a connection code lies, such as one sops-nix or agenix
        decrypts. The code is made in the Settings of a connected device and holds
        the bucket's URL, the region, the key's ID and its secret, so it takes the
        place of bucketUrl and accessKeyId, and nothing is entered in the app. The
        user of the app has to be able to read the file.
      '';
    };

    autoSync = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Sync automatically after each successful save.";
    };

    syncOnStart = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Sync when the app starts or comes back to the foreground.";
    };
  };

  # What the module at `path` says to a configuration written when sync still
  # went through a Worker
  withoutWorker =
    path:
    lib.mkRemovedOptionModule (path ++ [ "workersUrl" ]) ''
      Sync goes straight to an S3-compatible bucket now. Set bucketUrl and
      accessKeyId, and enter the key's secret once in the app's Settings, or
      set connectionFile to a file that holds all of it.
    '';

  # Whether the module says where to sync. It writes sync-config.json only then:
  # otherwise the file is the app's own
  connected = cfg: cfg.bucketUrl != "" || cfg.connectionFile != null;

  # Half a connection would only fail in the app, far from where it is mended
  assertions = path: cfg: [
    {
      assertion = (cfg.bucketUrl == "") == (cfg.accessKeyId == "");
      message = "${lib.concatStringsSep "." path}: bucketUrl and accessKeyId must be set together.";
    }
    {
      assertion = cfg.connectionFile == null || cfg.bucketUrl == "";
      message = "${lib.concatStringsSep "." path}: connectionFile holds the bucket's URL and the key already. Set it or bucketUrl and accessKeyId, not both.";
    }
  ];

  # sync-config.json is the one file the app and the CLI both read their sync
  # settings from, so writing it here points both at the same bucket. A
  # read-only file also tells the app to hide the Settings fields it owns
  syncConfig =
    cfg:
    builtins.toJSON (
      {
        auto_sync = cfg.autoSync;
        sync_on_start = cfg.syncOnStart;
      }
      // (
        if cfg.connectionFile != null then
          { connection_file = cfg.connectionFile; }
        else
          {
            bucket_url = cfg.bucketUrl;
            region = cfg.region;
            key_id = cfg.accessKeyId;
          }
      )
    );

  packages =
    cfg: lib.optional cfg.desktop.enable cfg.package ++ lib.optional cfg.cli.enable cfg.cli.package;
}
