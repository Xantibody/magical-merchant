mod rust
mod frontend
mod android
mod screens 'tests/screens'

[private]
default:
  @just --list

fmt:
  nix fmt

check: rust::check frontend::check screens::check comments

test: rust::test frontend::test screens::test

verify: fmt check test

# Source comments are English (Vale: no Japanese, the proper nouns, proselint)
# and spelled right (typos), over the whole tree. CI runs the same recipe
comments:
  typos
  vale core cli frontend/src backend/src tests/screens/src tests/screens/app/src

# 毎日叩くのはこれだけなので root に置く。他は `just frontend::…` を直接呼ぶ
dev: frontend::dev

# Rewrites pnpmDeps.hash in nix/package.nix once frontend/pnpm-lock.yaml has
# moved; CI's nix-package fails the PR until it is done. On Renovate's branches
# renovate-hash.yml runs this. nix-update comes from flake.lock's nixpkgs, not
# whatever the machine's registry points at
pnpm-hash:
  nix run --inputs-from . nixpkgs#nix-update -- --flake --version=skip default

# --- サンドボックス ---
#
# 見本のデータ(fixtures/)を写した箱で本物のアプリを動かす。自分の記録を
# 触らずに新機能を触れる場所で、同期の設定を写さないので R2 にも出ない。
# アプリが箱を向けるのは debug ビルドだけ(`app_base_dir`)。
#
# 中身は `cargo xtask` にある。端末ごとのデータの置き場もアプリの識別子も
# 既に Rust 側に答えがあり、ここで書き直すと 3 つ目の答えが増える。

# 見本のデータでアプリを起動する(箱が無ければ作る)
sandbox:
  cargo xtask sandbox ensure
  MAGICAL_MERCHANT_DATA_DIR="$(cargo xtask sandbox path)" just frontend::dev

# fixtures/ から箱を作り直す。箱に書き足したものは消える
sandbox-seed:
  cargo xtask sandbox seed

# 自分のテンプレも箱に足す。本番からは読むだけで、写し先は gitignore の中
sandbox-seed-mine:
  cargo xtask sandbox seed --mine

# 箱ごと捨てる。fixtures/ は動かない
sandbox-reset:
  cargo xtask sandbox reset
