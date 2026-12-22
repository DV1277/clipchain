//! Runs the compiled program inside LiteSVM. Build first: `anchor build`.

use std::process::Command;

use anchor_lang::{
    prelude::Pubkey,
    solana_program::{
        bpf_loader_upgradeable::{self, UpgradeableLoaderState},
        instruction::Instruction,
        system_instruction, system_program,
    },
    AccountDeserialize, InstructionData, ToAccountMetas,
};
use clipchain_bounty::{accounts, bounty_lamports, instruction, BountyError, BountyParams, Claim, Config};
use litesvm::LiteSVM;
use solana_account::Account;
use solana_clock::Clock;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;

const SOL: u64 = 1_000_000_000;
const NOON_DAY_20000: i64 = 20_000 * 86_400 + 43_200;

struct Env {
    svm: LiteSVM,
    admin: Keypair,
    oracle: Keypair,
    stranger: Keypair,
    config: Pubkey,
    vault: Pubkey,
}

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &clipchain_bounty::ID).0
}

fn claim_pda(hash: &[u8; 32]) -> Pubkey {
    pda(&[b"claim", hash])
}

fn programdata() -> Pubkey {
    Pubkey::find_program_address(&[clipchain_bounty::ID.as_ref()], &bpf_loader_upgradeable::ID).0
}

fn hash(n: u8) -> [u8; 32] {
    [n; 32]
}

/// Matches the defaults in backend/src/config.ts.
fn params(oracle: Pubkey) -> BountyParams {
    BountyParams {
        oracle,
        coefficient_lamports: 1_000_000,
        min_score_x10: 60,
        max_payout_lamports: 100_000_000,
        daily_cap_lamports: SOL,
    }
}

impl Env {
    /// Deployed program with `admin` as upgrade authority; config not created.
    fn deployed() -> Self {
        let mut svm = LiteSVM::new();
        let bytes = include_bytes!(concat!(
            env!("CARGO_TARGET_TMPDIR"),
            "/../deploy/clipchain_bounty.so"
        ));
        svm.add_program_with_loader(clipchain_bounty::ID, bytes, bpf_loader_upgradeable::ID)
            .unwrap();
        let mut clock = svm.get_sysvar::<Clock>();
        clock.unix_timestamp = NOON_DAY_20000;
        svm.set_sysvar(&clock);

        let env_keys = [Keypair::new(), Keypair::new(), Keypair::new()];
        for key in &env_keys {
            svm.airdrop(&key.pubkey(), 100 * SOL).unwrap();
        }
        let [admin, oracle, stranger] = env_keys;
        let mut env = Env {
            svm,
            admin,
            oracle,
            stranger,
            config: pda(&[b"config"]),
            vault: pda(&[b"vault"]),
        };
        // LiteSVM deploys programs without an upgrade authority; add one.
        env.set_upgrade_authority(Some(env.admin.pubkey()));
        env
    }

    /// Initialized with the default settings and a funded vault.
    fn ready(vault_lamports: u64) -> Self {
        let mut env = Self::deployed();
        let admin = env.admin.insecure_clone();
        env.initialize(&admin, params(env.oracle.pubkey())).unwrap();
        if vault_lamports > 0 {
            env.fund_vault(vault_lamports);
        }
        env
    }

    fn set_upgrade_authority(&mut self, authority: Option<Pubkey>) {
        let mut account = self.svm.get_account(&programdata()).unwrap();
        let state = UpgradeableLoaderState::ProgramData {
            slot: 0,
            upgrade_authority_address: authority,
        };
        let header = bincode::serialize(&state).unwrap();
        account.data[..header.len()].copy_from_slice(&header);
        self.svm.set_account(programdata(), account).unwrap();
    }

    fn send(&mut self, ix: Instruction, signer: &Keypair) -> Result<Vec<String>, String> {
        // A fresh blockhash keeps repeated instructions from being dropped as
        // duplicate transactions before they reach the program.
        self.svm.expire_blockhash();
        let message = Message::new_with_blockhash(
            &[ix],
            Some(&signer.pubkey()),
            &self.svm.latest_blockhash(),
        );
        let tx =
            VersionedTransaction::try_new(VersionedMessage::Legacy(message), &[signer]).unwrap();
        match self.svm.send_transaction(tx) {
            Ok(meta) => Ok(meta.logs),
            Err(failed) => Err(format!("{:?}\n{}", failed.err, failed.meta.logs.join("\n"))),
        }
    }

    fn fund_vault(&mut self, lamports: u64) {
        // Deliberately a stranger: anyone can fund the vault.
        let from = self.stranger.insecure_clone();
        let ix = system_instruction::transfer(&from.pubkey(), &self.vault, lamports);
        self.send(ix, &from).unwrap();
    }

    fn initialize(&mut self, signer: &Keypair, params: BountyParams) -> Result<Vec<String>, String> {
        let ix = Instruction::new_with_bytes(
            clipchain_bounty::ID,
            &instruction::Initialize { params }.data(),
            accounts::Initialize {
                admin: signer.pubkey(),
                config: self.config,
                vault: self.vault,
                program: clipchain_bounty::ID,
                program_data: programdata(),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send(ix, signer)
    }

    fn pay_as(&mut self, signer: &Keypair, clip: [u8; 32], score: u8, to: Pubkey) -> Result<Vec<String>, String> {
        let ix = Instruction::new_with_bytes(
            clipchain_bounty::ID,
            &instruction::PayBounty { clip_hash: clip, score_x10: score }.data(),
            accounts::PayBounty {
                oracle: signer.pubkey(),
                config: self.config,
                vault: self.vault,
                claim: claim_pda(&clip),
                recipient: to,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send(ix, signer)
    }

    fn pay(&mut self, clip: [u8; 32], score: u8, to: Pubkey) -> Result<Vec<String>, String> {
        let oracle = self.oracle.insecure_clone();
        self.pay_as(&oracle, clip, score, to)
    }

    fn update_config(&mut self, signer: &Keypair, params: BountyParams) -> Result<Vec<String>, String> {
        let ix = Instruction::new_with_bytes(
            clipchain_bounty::ID,
            &instruction::UpdateConfig { params }.data(),
            accounts::AdminOnly { admin: signer.pubkey(), config: self.config }
                .to_account_metas(None),
        );
        self.send(ix, signer)
    }

    fn set_paused(&mut self, signer: &Keypair, paused: bool) -> Result<Vec<String>, String> {
        let ix = Instruction::new_with_bytes(
            clipchain_bounty::ID,
            &instruction::SetPaused { paused }.data(),
            accounts::AdminOnly { admin: signer.pubkey(), config: self.config }
                .to_account_metas(None),
        );
        self.send(ix, signer)
    }

    fn withdraw(&mut self, signer: &Keypair, lamports: u64) -> Result<Vec<String>, String> {
        let ix = Instruction::new_with_bytes(
            clipchain_bounty::ID,
            &instruction::Withdraw { lamports }.data(),
            accounts::Withdraw {
                admin: signer.pubkey(),
                config: self.config,
                vault: self.vault,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send(ix, signer)
    }

    fn balance(&self, key: &Pubkey) -> u64 {
        self.svm.get_balance(key).unwrap_or(0)
    }

    fn config(&self) -> Config {
        let account = self.svm.get_account(&self.config).unwrap();
        Config::try_deserialize(&mut account.data.as_slice()).unwrap()
    }

    fn set_time(&mut self, unix_timestamp: i64) {
        let mut clock = self.svm.get_sysvar::<Clock>();
        clock.unix_timestamp = unix_timestamp;
        self.svm.set_sysvar(&clock);
    }
}

#[track_caller]
fn expect_error(result: Result<Vec<String>, String>, error: BountyError) {
    let code = format!("Custom({})", u32::from(error));
    let message = result.expect_err("the transaction should have failed");
    assert!(message.contains(&code), "expected {code}, got: {message}");
}

#[test]
fn pays_the_exact_amount_and_records_the_claim() {
    let mut env = Env::ready(SOL);
    let wallet = Pubkey::new_from_array(Keypair::new().pubkey().to_bytes());
    let logs = env.pay(hash(1), 90, wallet).unwrap();

    assert_eq!(env.balance(&wallet), 81_000_000); // 9.0 -> 0.081 SOL
    assert_eq!(env.balance(&env.vault), SOL - 81_000_000);
    assert_eq!(env.config().paid_today_lamports, 81_000_000);
    assert!(logs.iter().any(|l| l.starts_with("Program data:")), "event missing");

    let account = env.svm.get_account(&claim_pda(&hash(1))).unwrap();
    let claim = Claim::try_deserialize(&mut account.data.as_slice()).unwrap();
    assert_eq!(claim.recipient, wallet);
    assert_eq!(claim.score_x10, 90);
    assert_eq!(claim.lamports, 81_000_000);
    assert_eq!(claim.paid_at, NOON_DAY_20000);
}

#[test]
fn same_clip_cannot_be_paid_twice() {
    let mut env = Env::ready(SOL);
    env.pay(hash(1), 90, Keypair::new().pubkey()).unwrap();
    let vault = env.balance(&env.vault);

    // A different wallet, score and day make no difference.
    env.set_time(NOON_DAY_20000 + 86_400);
    let error = env.pay(hash(1), 70, Keypair::new().pubkey()).unwrap_err();
    assert!(error.contains("already in use"), "{error}");
    assert_eq!(env.balance(&env.vault), vault);
}

#[test]
fn sending_sol_to_a_claim_address_does_not_block_the_claim() {
    let mut env = Env::ready(SOL);
    let stranger = env.stranger.insecure_clone();
    let ix = system_instruction::transfer(&stranger.pubkey(), &claim_pda(&hash(1)), 5_000_000);
    env.send(ix, &stranger).unwrap();
    env.pay(hash(1), 90, Keypair::new().pubkey()).unwrap();
}

#[test]
fn only_the_oracle_can_pay() {
    let mut env = Env::ready(SOL);
    for signer in [env.stranger.insecure_clone(), env.admin.insecure_clone()] {
        let result = env.pay_as(&signer, hash(1), 90, Keypair::new().pubkey());
        expect_error(result, BountyError::NotOracle);
    }
}

#[test]
fn rejects_scores_outside_the_payable_range() {
    let mut env = Env::ready(SOL);
    let wallet = Keypair::new().pubkey();
    expect_error(env.pay(hash(1), 59, wallet), BountyError::ScoreBelowMinimum);
    expect_error(env.pay(hash(1), 101, wallet), BountyError::ScoreOutOfRange);
    expect_error(env.pay(hash(1), 255, wallet), BountyError::ScoreOutOfRange);
    env.pay(hash(1), 60, wallet).unwrap();
    assert_eq!(env.balance(&wallet), 36_000_000);
}

#[test]
fn vault_must_cover_the_payout_and_stay_rent_exempt() {
    let mut env = Env::ready(0);
    let wallet = Keypair::new().pubkey();
    expect_error(env.pay(hash(1), 90, wallet), BountyError::VaultTooLow);

    let rent = env.svm.minimum_balance_for_rent_exemption(0);
    env.fund_vault(81_000_000 + rent - 1);
    expect_error(env.pay(hash(1), 90, wallet), BountyError::VaultTooLow);

    env.fund_vault(1);
    env.pay(hash(1), 90, wallet).unwrap();
    assert_eq!(env.balance(&env.vault), rent);
}

#[test]
fn pause_stops_payouts_until_resumed() {
    let mut env = Env::ready(SOL);
    let admin = env.admin.insecure_clone();
    env.set_paused(&admin, true).unwrap();
    let wallet = Keypair::new().pubkey();
    expect_error(env.pay(hash(1), 90, wallet), BountyError::Paused);
    env.set_paused(&admin, false).unwrap();
    env.pay(hash(1), 90, wallet).unwrap();
}

#[test]
fn daily_cap_blocks_payouts_and_resets_the_next_utc_day() {
    let mut env = Env::ready(10 * SOL);
    let admin = env.admin.insecure_clone();
    let mut tight = params(env.oracle.pubkey());
    tight.daily_cap_lamports = 200_000_000;
    env.update_config(&admin, tight).unwrap();

    let wallet = Keypair::new().pubkey();
    env.pay(hash(1), 100, wallet).unwrap();
    env.pay(hash(2), 100, wallet).unwrap(); // exactly at the cap
    expect_error(env.pay(hash(3), 60, wallet), BountyError::DailyCapReached);

    let midnight = 20_001 * 86_400;
    env.set_time(midnight - 1);
    expect_error(env.pay(hash(3), 60, wallet), BountyError::DailyCapReached);
    env.set_time(midnight);
    env.pay(hash(3), 60, wallet).unwrap();
    assert_eq!(env.config().day, 20_001);
    assert_eq!(env.config().paid_today_lamports, 36_000_000);

    // A clock that steps back a day must not hand out a fresh allowance.
    env.set_time(midnight - 1);
    env.pay(hash(4), 100, wallet).unwrap();
    assert_eq!(env.config().day, 20_001);
    expect_error(env.pay(hash(5), 100, wallet), BountyError::DailyCapReached);
}

#[test]
fn payout_is_capped() {
    let mut env = Env::ready(SOL);
    let admin = env.admin.insecure_clone();
    let mut capped = params(env.oracle.pubkey());
    capped.max_payout_lamports = 50_000_000;
    env.update_config(&admin, capped).unwrap();
    let wallet = Keypair::new().pubkey();
    env.pay(hash(1), 100, wallet).unwrap();
    assert_eq!(env.balance(&wallet), 50_000_000);
}

#[test]
fn strangers_cannot_initialize() {
    let mut env = Env::deployed();
    let stranger = env.stranger.insecure_clone();
    let hostile = params(stranger.pubkey());
    expect_error(env.initialize(&stranger, hostile), BountyError::NotUpgradeAuthority);

    // With no upgrade authority at all, nobody can.
    env.set_upgrade_authority(None);
    expect_error(env.initialize(&stranger, hostile), BountyError::NotUpgradeAuthority);
}

#[test]
fn config_can_only_be_created_once() {
    let mut env = Env::ready(0);
    let admin = env.admin.insecure_clone();
    let again = params(env.stranger.pubkey());
    let error = env.initialize(&admin, again).unwrap_err();
    assert!(error.contains("already in use"), "{error}");
}

#[test]
fn strangers_and_the_oracle_have_no_admin_rights() {
    let mut env = Env::ready(SOL);
    let hostile = params(env.stranger.pubkey());
    for signer in [env.stranger.insecure_clone(), env.oracle.insecure_clone()] {
        expect_error(env.update_config(&signer, hostile), BountyError::NotAdmin);
        expect_error(env.set_paused(&signer, true), BountyError::NotAdmin);
        expect_error(env.withdraw(&signer, 1), BountyError::NotAdmin);
    }
    assert_eq!(env.balance(&env.vault), SOL);
}

#[test]
fn admin_can_withdraw_everything_but_not_leave_dust() {
    let mut env = Env::ready(SOL);
    let admin = env.admin.insecure_clone();
    env.set_paused(&admin, true).unwrap();
    expect_error(env.withdraw(&admin, SOL + 1), BountyError::VaultTooLow);
    expect_error(env.withdraw(&admin, SOL - 1), BountyError::VaultTooLow);
    let before = env.balance(&admin.pubkey());
    env.withdraw(&admin, SOL).unwrap();
    assert_eq!(env.balance(&env.vault), 0);
    let gained = env.balance(&admin.pubkey()) - before;
    assert!(gained > SOL - 100_000 && gained <= SOL); // minus the fee
}

#[test]
fn rejects_invalid_config_values() {
    let mut env = Env::ready(0);
    let admin = env.admin.insecure_clone();
    let good = params(env.oracle.pubkey());
    for bad in [
        BountyParams { oracle: Pubkey::default(), ..good },
        BountyParams { coefficient_lamports: 0, ..good },
        BountyParams { min_score_x10: 101, ..good },
        BountyParams { max_payout_lamports: 0, ..good },
        BountyParams { daily_cap_lamports: good.max_payout_lamports - 1, ..good },
    ] {
        expect_error(env.update_config(&admin, bad), BountyError::InvalidConfig);
    }
    // A replaced oracle loses access at once.
    let stranger = env.stranger.pubkey();
    env.update_config(&admin, BountyParams { oracle: stranger, ..good }).unwrap();
    expect_error(env.pay(hash(1), 90, Keypair::new().pubkey()), BountyError::NotOracle);
}

#[test]
fn recipient_must_be_a_plain_wallet() {
    let mut env = Env::ready(SOL);

    // PDAs: the vault itself, and one that does not exist yet.
    for address in [env.vault, pda(&[b"nothing here"])] {
        expect_error(env.pay(hash(1), 90, address), BountyError::RecipientNotWallet);
    }
    // Account owned by a program, at an ordinary address.
    let owned = Keypair::new().pubkey();
    let account = Account { lamports: SOL, owner: clipchain_bounty::ID, ..Account::default() };
    env.svm.set_account(owned, account).unwrap();
    expect_error(env.pay(hash(1), 90, owned), BountyError::RecipientNotWallet);

    // System-owned account holding data, such as a nonce account.
    let nonce = Keypair::new().pubkey();
    let account = Account { lamports: SOL, data: vec![0; 80], ..Account::default() };
    env.svm.set_account(nonce, account).unwrap();
    expect_error(env.pay(hash(1), 90, nonce), BountyError::RecipientNotWallet);

    // A program. The runtime may refuse it before our check does.
    assert!(env.pay(hash(1), 90, clipchain_bounty::ID).is_err());
    assert_eq!(env.balance(&env.vault), SOL);
}

#[test]
fn payout_too_small_for_an_empty_wallet_is_refused() {
    let mut env = Env::ready(SOL);
    let admin = env.admin.insecure_clone();
    let tiny = BountyParams { coefficient_lamports: 10, ..params(env.oracle.pubkey()) };
    env.update_config(&admin, tiny).unwrap();
    expect_error(env.pay(hash(1), 90, Keypair::new().pubkey()), BountyError::RecipientBelowRent);
    // The same amount is fine for a wallet that already holds SOL.
    let funded = env.stranger.pubkey();
    env.pay(hash(1), 90, funded).unwrap();
}

/// Runs the real formula in shared/bounty.ts, which the backend pays with,
/// for every score from 0 to 100. Needs Node 22.18 or newer.
fn formula_js(p: &BountyParams) -> Vec<u64> {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../shared/bounty.ts"
    );
    let script = format!(
        "const {{ bountyLamports }} = require({path:?});\
         const c = {{ coefficientLamports: {}, minScoreX10: {}, maxPayoutLamports: {} }};\
         for (let s = 0; s <= 100; s++) console.log(bountyLamports(s, c));",
        p.coefficient_lamports, p.min_score_x10, p.max_payout_lamports
    );
    let out = Command::new("node")
        .args(["-e", &script])
        .output()
        .expect("this test needs `node` on PATH");
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8(out.stdout)
        .unwrap()
        .lines()
        .map(|line| line.parse().unwrap())
        .collect()
}

#[test]
fn rust_and_javascript_formulas_agree_for_every_score() {
    let base = params(Pubkey::new_unique());
    let cases = [
        base,
        BountyParams { min_score_x10: 0, ..base },
        // Awkward coefficient: exercises rounding down.
        BountyParams { coefficient_lamports: 1_234_567, min_score_x10: 0, ..base },
        BountyParams { coefficient_lamports: 1, min_score_x10: 0, ..base },
        BountyParams { coefficient_lamports: 9_007_199_254_740_991, min_score_x10: 0, ..base },
    ];
    for p in cases {
        let js = formula_js(&p);
        assert_eq!(js.len(), 101);
        for score in 0..=100u8 {
            let rust = bounty_lamports(
                score,
                p.coefficient_lamports,
                p.min_score_x10,
                p.max_payout_lamports,
            );
            assert_eq!(rust, Some(js[score as usize]), "score {score}, {p:?}");
        }
    }
}

#[test]
fn deployed_program_pays_what_formula_js_says_for_every_score() {
    let mut env = Env::ready(20 * SOL);
    let admin = env.admin.insecure_clone();
    let p = BountyParams { daily_cap_lamports: 20 * SOL, ..params(env.oracle.pubkey()) };
    env.update_config(&admin, p).unwrap();
    for (score, expected) in formula_js(&p).into_iter().enumerate() {
        let score = score as u8;
        let wallet = Keypair::new().pubkey();
        match expected {
            0 => expect_error(env.pay(hash(score), score, wallet), BountyError::ScoreBelowMinimum),
            _ => {
                env.pay(hash(score), score, wallet).unwrap();
                assert_eq!(env.balance(&wallet), expected, "score {score}");
            }
        }
    }
}

#[test]
fn huge_settings_do_not_overflow() {
    assert_eq!(bounty_lamports(100, u64::MAX, 0, u64::MAX), Some(u64::MAX));
    assert_eq!(bounty_lamports(101, 1, 0, 1), None);
}
