# The NixOS module on a real boot: the apps land on the PATH and the user's
# data directory gets a read-only sync-config.json, with every directory on
# the way owned by the user rather than root. On a second one the connection
# lies in a file, as sops-nix would leave it, and the CLI reads it.
{ self }:
let
  connectionFile = "/run/secrets/magical-merchant";

  with-app = sync: {
    imports = [ self.nixosModules.default ];

    users.users.alice = {
      isNormalUser = true;
      # No ~/.local yet: the module must create it as alice
      createHome = true;
    };

    services.magical-merchant = {
      enable = true;
      cli.enable = true;
      user = "alice";
      autoSync = true;
    }
    // sync;
  };
in
{
  name = "magical-merchant-nixos-module";

  nodes.machine = with-app {
    bucketUrl = "https://r2.example/notes";
    accessKeyId = "key-id";
  };

  nodes.sealed = with-app { inherit connectionFile; };

  testScript = ''
    import base64
    import json

    machine.wait_for_unit("multi-user.target")

    machine.succeed("command -v magical-merchant-app")
    machine.succeed("command -v magical-merchant")

    path = "/home/alice/.local/share/com.magical-merchant.app/sync-config.json"
    config = json.loads(machine.succeed(f"su alice -c 'cat {path}'"))
    assert config == {
        "bucket_url": "https://r2.example/notes",
        "region": "auto",
        "key_id": "key-id",
        "auto_sync": True,
        "sync_on_start": False,
    }, config

    # Read-only is what tells the app the module owns it
    machine.fail(f"su alice -c 'test -w {path}'")

    for d in ["/home/alice/.local", "/home/alice/.local/share",
              "/home/alice/.local/share/com.magical-merchant.app"]:
        owner = machine.succeed(f"stat -c %U {d}").strip()
        assert owner == "alice", f"{d} is owned by {owner}"

    # A second activation (a rebuild) leaves it as it was
    machine.succeed("/run/current-system/activate")
    machine.succeed(f"su alice -c 'cat {path}'")

    sealed.wait_for_unit("multi-user.target")
    config = json.loads(sealed.succeed(f"su alice -c 'cat {path}'"))
    assert config == {
        "connection_file": "${connectionFile}",
        "auto_sync": True,
        "sync_on_start": False,
    }, config

    # The CLI goes by that file: its absence is what stops the sync, and once it
    # is there only the bucket is missing
    sync = "su alice -c 'magical-merchant sync' 2>&1"
    said = sealed.fail(sync)
    assert "${connectionFile}" in said, said

    lines = "https://r2.example/notes\nauto\nkey-id\nsecret\n".encode()
    code = "mm1-" + base64.urlsafe_b64encode(lines).decode().rstrip("=")
    sealed.succeed(
        "mkdir -p /run/secrets",
        f"echo {code} > ${connectionFile}",
        "chown alice ${connectionFile}",
        "chmod 400 ${connectionFile}",
    )
    said = sealed.fail(sync)
    assert "${connectionFile}" not in said, said
    assert "not set up" not in said, said
  '';
}
