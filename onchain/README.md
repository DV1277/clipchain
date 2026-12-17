# clipchain_bounty

A Solana program that pays a bounty in devnet SOL for a scored clip, at most once per clip.

**This program is unaudited and for devnet only.** Do not use it with real funds. The backend and the scripts here refuse to run against mainnet.

Program id: [`Bz9o6jYs6rkBYTSRDZdCX8znMF9ghjqXbY7mNXhDKxZR`](https://explorer.solana.com/address/Bz9o6jYs6rkBYTSRDZdCX8znMF9ghjqXbY7mNXhDKxZR?cluster=devnet), deployed to devnet on 16 December 2026. Run `scripts/status.js` to see its current settings, vault balance and claims.

## How it works

The backend holds an "oracle" key. For each payout it sends the clip's SHA-256 hash, its score in tenths (0 to 100) and the recipient. It never sends an amount. The program works that out from its own settings, with the same integer formula as `backend/src/payout/formula.js`:

```
lamports = min(floor(score_x10^2 * coefficient_lamports / 100), max_payout_lamports)
```

### Accounts

| Account | Seeds | Contents |
|---|---|---|
| `Config` | `["config"]` | admin, oracle, coefficient, minimum score, maximum payout, daily cap, paused flag, current UTC day and the amount paid that day |
| `Vault` | `["vault"]` | Only SOL. Anyone can fund it with a plain transfer |
| `Claim` | `["claim", clip_hash]` | recipient, score, lamports, time paid |

### Instructions

| Instruction | Signer | Effect |
|---|---|---|
| `initialize(params)` | the program's upgrade authority, who becomes admin | Creates the config, once |
| `pay_bounty(clip_hash, score_x10)` | oracle | Creates the claim, pays the recipient from the vault, emits `BountyPaid`. The oracle pays the fee and the claim's rent |
| `update_config(params)` | admin | Replaces the oracle and all payout settings |
| `set_paused(paused)` | admin | Stops or resumes payouts |
| `withdraw(lamports)` | admin | Returns vault SOL to the admin, also while paused |

## Security model

- **No double payment.** A second claim for the same hash fails because its account already exists. No instruction closes a claim.
- **No hijacked setup.** Only the upgrade authority can call `initialize`, so a stranger cannot claim the admin role after deployment.
- **Recipients must be plain wallets.** Programs, PDAs, program-owned accounts and system accounts holding data are refused. Multisig vaults are PDAs, so they are refused too.
- **The vault stays rent-exempt** after every payout. All amounts use checked arithmetic.

### If the oracle key is stolen

The thief **could**:
- invent clip hashes and pay wallets of their choice, up to the daily cap each UTC day, until the admin pauses the program or the vault is empty. Two days' caps can be spent back to back around midnight UTC;
- use up the claim for a real clip by paying its hash to another wallet first;
- spend the SOL held by the oracle wallet itself.

The thief **could not**:
- pay more than the maximum per clip or the cap per day, or pay one hash twice;
- withdraw from the vault, change any setting, unpause, or upgrade the program.

Response: `set_paused(true)`, then `update_config` with a new oracle key. Keep the vault balance small.

### What the program does not protect against

- It trusts the oracle's score and recipient. It cannot see the video.
- Re-encoding a clip changes its hash. Catching near-duplicates is the backend's job.
- The admin is a single key with no transfer instruction. With the upgrade authority it has full control, including replacing the program. If it is stolen, the vault is lost.

## Build and test

Requirements: Rust through rustup, Solana CLI 4.1.2, Anchor CLI 1.2.2 and Node 22 or later. See the [Anchor installation guide](https://www.anchor-lang.com/docs/installation). On a Mac with Homebrew's rustup, PATH needs:

```sh
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:/opt/homebrew/opt/rustup/bin:$PATH"
```

From `onchain/`:

```sh
anchor build   # target/deploy/clipchain_bounty.so and target/idl/clipchain_bounty.json
cargo test     # the compiled program in LiteSVM. Needs node for the formula check
cp target/idl/clipchain_bounty.json ../backend/src/payout/idl.json   # after any interface change
```

From `backend/`, the driver against a real local validator (skipped, with a message, if `solana-test-validator` is missing or the program is not built):

```sh
node --test test/payout-program.test.js test/payout-program.integration.test.js
```

## Deploy to devnet

The keypairs live in the git-ignored `private/keys/`: `admin.json` (deployer, upgrade authority, config admin), `oracle.json`, `treasury.json` and `program.json` (the program id). With your own keys, also change the id in `declare_id!` and `Anchor.toml`, rebuild, and copy the IDL.

The current build is 217,760 bytes. At devnet's rent on 16 December 2026, deploying costs about 0.563 SOL, nearly all of it refundable rent. If a deploy is interrupted, the SOL sits in a buffer account: recover it with `solana program close --buffers`, passing the same `-k` and `--url`.

From the repository root:

```sh
solana program deploy onchain/target/deploy/clipchain_bounty.so \
  --program-id private/keys/program.json \
  --keypair private/keys/admin.json \
  --upgrade-authority private/keys/admin.json \
  --url devnet --use-rpc

node onchain/scripts/setup-devnet.js   # config, then 0.05 SOL to the oracle and 1 SOL to the vault
node onchain/scripts/status.js         # config, balances, recent claims
```

`setup-devnet.js` takes its values from `backend/src/config.js` and is safe to run again. Run it after changing any `BOUNTY_*` setting: the backend refuses to pay when its amount differs from the program's. Options: `--vault-sol`, `--oracle-sol`, `--funder admin|treasury`, `--url`.

Then start the backend with `PAYOUT_MODE=program`, `BOUNTY_PROGRAM_ID` and `ORACLE_SECRET_KEY`.
