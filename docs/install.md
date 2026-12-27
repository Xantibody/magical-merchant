# Install

## macOS — Nix (recommended)

```sh
# Install into your Nix profile (adds /Applications/Nix Apps/Magical Merchant.app)
nix profile install github:Xantibody/magical-merchant

# …or pin a released version
nix profile install github:Xantibody/magical-merchant/v0.1.0

# Update later
nix profile upgrade magical-merchant
```

CI publishes every `main` build of the app and the CLI (aarch64-darwin) to
`https://magical-merchant.cachix.org`. The flake does not name that cache — a
substituter declared in `nixConfig` is ignored unless your user is in
`trusted-users`, which it is not under a stock install. Add it to your own Nix
configuration instead, and nothing is built locally:

```nix
nix.settings = {
  extra-substituters = [ "https://magical-merchant.cachix.org" ];
  extra-trusted-public-keys = [
    "magical-merchant.cachix.org-1:r8cvPKg3xGAINHclAor7fWiS7YK5pZ1Bxs4XjGnyvp0="
  ];
};
```

To build from a local checkout instead:

```sh
nix build .#default
open result/Applications/Magical\ Merchant.app
```

## Linux — Nix

```sh
# Install into your Nix profile (adds magical-merchant-app and its .desktop entry)
nix profile install github:Xantibody/magical-merchant

# …or just run it
nix run github:Xantibody/magical-merchant
```

CI publishes the x86_64-linux build of the app and the CLI to the same Cachix
cache as above; add it to your Nix configuration the same way. aarch64-linux
evaluates but is not built by CI, so it builds locally.

The package is the `.deb` Tauri produces, unpacked and wrapped: the launcher
carries the GSettings schemas and the GIO TLS module WebKitGTK needs, so it
does not depend on what your desktop happens to export. The `.desktop` entry
also registers the `magical-merchant://` scheme, which your launcher and
browser see once the profile's `share/applications` is on `XDG_DATA_DIRS`
(NixOS and home-manager put it there). Connecting a bucket for
[sync](sync.md) stores its key's secret through the Secret Service, so a
keyring daemon (GNOME Keyring, KWallet, KeePassXC) must be running.

## macOS / Linux — CLI

The terminal client (`list` / `show` / `edit` / `new` / `import` /
`scrawl add|show|dates` / `sync`, and the MCP server behind `mcp`) is its
own package and needs none of the app's toolchain:

```sh
nix profile install github:Xantibody/magical-merchant#cli
magical-merchant list
magical-merchant sync
```

It reads the same data directory and `sync-config.json` the app uses, so
`magical-merchant sync` runs the sync the app's own button runs — there is no
bucket to repeat here, and both surfaces take the same `.sync.lock`, so
whichever one arrives second gives up (`busy`) instead of overwriting the
other's state.

Connecting a bucket stays in the app ([Setting up sync](sync.md#setting-up)).
The CLI reads the secret the app saved (the Keychain on macOS, the Secret
Service on Linux) and never asks for one; without it, it stops before touching
the network and sends you to the app's Settings.

## macOS — nix-darwin module

Add the flake input and enable the module in your nix-darwin configuration:

```nix
# flake.nix
{
  inputs.magical-merchant.url = "github:Xantibody/magical-merchant";

  outputs = { magical-merchant, ... }: {
    darwinConfigurations.myMac = darwin.lib.darwinSystem {
      modules = [
        magical-merchant.darwinModules.default
        {
          services.magical-merchant = {
            enable = true;
            desktop.enable = true; # the app in /Applications/Nix Apps (default)
            cli.enable = true; # `magical-merchant` on the PATH
            bucketUrl = "https://<account id>.r2.cloudflarestorage.com/<bucket>"; # the bucket to sync through
            accessKeyId = "<access key id>"; # its secret is entered once in the app
            autoSync = true; # sync after every successful save
          };
        }
      ];
    };
  };
}
```

The module installs whichever of the desktop app and the CLI are enabled
and writes a read-only `sync-config.json` from the options above. Both
read that one file, so the app hides the Settings fields it no longer owns
and the CLI needs no configuration of its own. `region` defaults to `auto`,
which is what R2 uses. There is no option for the key's secret, because the
Nix store is readable by every user of the machine: open Settings → Sync once
and paste it there. See [Setting up sync](sync.md#setting-up) for the bucket
and the key.

To enter nothing in the app, keep a
[connection code](sync.md#5-connect-the-others) in sops-nix or agenix and name
the file it is decrypted to. It takes the place of `bucketUrl` and `accessKeyId`,
so neither they nor the secret are in your configuration:

```nix
# The secret belongs to the user who runs the app
home-manager.users.alice.sops.secrets.magical-merchant.sopsFile = ./secrets/sync.yaml;

services.magical-merchant.connectionFile =
  config.home-manager.users.alice.sops.secrets.magical-merchant.path;
```

Do not add `inputs.magical-merchant.inputs.nixpkgs.follows` to that input: the
packages would then be built against your `nixpkgs`, which is not what CI built,
and the binary cache above would never hit. Let the flake keep its own lock.

## Linux — NixOS module

The same options as the nix-darwin module, plus `user`: a NixOS system has no
single console user to guess, so name the one whose data directory gets
`sync-config.json`.

```nix
# flake.nix
{
  inputs.magical-merchant.url = "github:Xantibody/magical-merchant";

  outputs = { nixpkgs, magical-merchant, ... }: {
    nixosConfigurations.myPC = nixpkgs.lib.nixosSystem {
      modules = [
        magical-merchant.nixosModules.default
        {
          services.magical-merchant = {
            enable = true;
            desktop.enable = true; # the app and its .desktop entry (default)
            cli.enable = true; # `magical-merchant` on the PATH
            user = "alice"; # required once bucketUrl or connectionFile is set
            bucketUrl = "https://<account id>.r2.cloudflarestorage.com/<bucket>";
            accessKeyId = "<access key id>";
            autoSync = true;
          };
        }
      ];
    };
  };
}
```

The settings are written to `/etc/magical-merchant/sync-config.json`, and
`~/.local/share/com.magical-merchant.app/sync-config.json` of that user is
a symlink to it, created by the user so no directory in their home ends up
owned by root. Both are read-only, so the app hides the Settings fields the
module owns. A rebuild with different options updates both at once. The
same advice about `nixpkgs.follows` applies.

## Linux / macOS — home-manager module

When the configuration is per user rather than per system, the
home-manager module takes the same options under `programs`:

```nix
{
  imports = [ magical-merchant.homeManagerModules.default ];

  programs.magical-merchant = {
    enable = true;
    cli.enable = true;
    bucketUrl = "https://<account id>.r2.cloudflarestorage.com/<bucket>";
    accessKeyId = "<access key id>";
    autoSync = true;
  };
}
```

It installs the packages into the user's profile and puts `sync-config.json`
where the app and the CLI read it — `$XDG_DATA_HOME/com.magical-merchant.app`
(by default `~/.local/share/...`) on Linux, `~/Library/Application Support/…`
on macOS — taking over any copy the app wrote when sync was set up by hand.

## macOS — manual build

```sh
# Build the .app bundle
just frontend::build

# Copy to Applications
cp -r "target/release/bundle/macos/Magical Merchant.app" /Applications/

# Remove Gatekeeper quarantine (unsigned app)
xattr -cr "/Applications/Magical Merchant.app"
```

## Android — signed APK

Every release carries one APK, for 64-bit ARM phones on Android 7 or newer. It
is not on the Play Store.

### With Obtainium (updates itself)

[Obtainium](https://github.com/ImranR98/Obtainium) installs an app from its
GitHub releases and tells you when there is a newer one.

1. Install Obtainium from
   [its releases](https://github.com/ImranR98/Obtainium/releases/latest) or
   F-Droid.
2. On the phone, open
   [Add Magical Merchant to Obtainium](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/Xantibody/magical-merchant),
   or press **Add App** in Obtainium and paste
   `https://github.com/Xantibody/magical-merchant`.
3. Press **Install**, and allow Obtainium to install apps when Android asks.

If the app is already on the phone, do the same: every release is signed with
the same key, so it installs over what is there and the notes stay. From then on
Obtainium is the one that installed it, and on Android 12 or newer it can update
the app in the background.

### By hand

Open the APK from the
[latest release](https://github.com/Xantibody/magical-merchant/releases/latest)
on the phone and allow "install from unknown sources".

### Google's developer verification

From 2027 Google is taking
[developer verification](https://developer.android.com/developer-verification)
to all countries. Where it applies, a phone refuses an app whose developer has
not registered it, updates included, unless its owner has turned on the
[advanced flow](https://developer.android.com/developer-verification/guides/faq)
once. This app is not registered yet. To check that an APK is this one, or to
register it, these are its name and the fingerprint of its key:

| What                | Value                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| Package name        | `com.magical_merchant.app`                                                                        |
| Certificate SHA-256 | `ED:1A:DA:EC:C1:A0:71:3E:CC:A7:2F:08:49:2B:28:D0:55:F3:06:F6:97:E3:A8:14:0F:6C:A0:3F:72:25:51:98` |

### Making a release

Tagging `vX.Y.Z` (matching `version` in
`backend/tauri.conf.json`) runs
`.github/workflows/release.yml`, which builds and attaches the APK. The
workflow needs these repository secrets:

| Secret                      | Value                                            |
| --------------------------- | ------------------------------------------------ |
| `ANDROID_KEYSTORE_BASE64`   | `base64 -i ~/.android-keys/magical-merchant.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password                                |
| `ANDROID_KEY_ALIAS`         | Key alias (e.g. `magical-merchant`)              |
| `ANDROID_KEY_PASSWORD`      | Key password                                     |

See
[`android/signing/README.md`](../android/signing/README.md)
for creating the keystore and for building locally.

## Android — home screen widgets

Five widgets ship with the APK. The Scrawl capture bar (4×1) opens a sheet
over the home screen and appends straight to today's Scrawl through a JNI
call into `magical_merchant_core` — the app is never started. The "new note"
bar (4×1), the recent notes list (4×2), the templates grid (4×2) and the
single-template button (2×1 / 1×1, its template chosen when it is placed)
open the app on `magical-merchant://widget/…` deep links. Sources live in
[`android/widget/`](../android/widget/README.md) and are
injected into the generated Gradle project by
`just android::setup`, which the build recipes run for you.
