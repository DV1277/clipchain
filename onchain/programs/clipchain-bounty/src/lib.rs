//! Pays devnet SOL bounties for scored video clips. Unaudited. Devnet only.
//!
//! The backend (the "oracle") reports a clip hash and a score. This program
//! works out the amount itself and creates one Claim account per clip hash,
//! which is what stops a clip from being paid twice.

use anchor_lang::prelude::*;
use anchor_lang::system_program::{self, Transfer};

pub mod error;
pub mod formula;
pub mod state;

pub use error::BountyError;
pub use formula::{bounty_lamports, MAX_SCORE_X10};
pub use state::*;

declare_id!("Bz9o6jYs6rkBYTSRDZdCX8znMF9ghjqXbY7mNXhDKxZR");

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";
#[constant]
pub const VAULT_SEED: &[u8] = b"vault";
#[constant]
pub const CLAIM_SEED: &[u8] = b"claim";

const SECONDS_PER_DAY: i64 = 86_400;

#[program]
pub mod clipchain_bounty {
    use super::*;

    /// Creates the config. Only the upgrade authority can call it, so nobody
    /// can make themselves admin between deployment and setup.
    pub fn initialize(ctx: Context<Initialize>, params: BountyParams) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.bump = ctx.bumps.config;
        config.vault_bump = ctx.bumps.vault;
        config.paused = false;
        config.day = unix_day(Clock::get()?.unix_timestamp);
        config.paid_today_lamports = 0;
        apply_params(config, params)
    }

    /// Pays the bounty for one clip. The caller gives a score, never an amount.
    pub fn pay_bounty(ctx: Context<PayBounty>, clip_hash: [u8; 32], score_x10: u8) -> Result<()> {
        let config = &mut ctx.accounts.config;
        require!(!config.paused, BountyError::Paused);
        require!(score_x10 <= MAX_SCORE_X10, BountyError::ScoreOutOfRange);
        require!(
            score_x10 >= config.min_score_x10,
            BountyError::ScoreBelowMinimum
        );

        let lamports = bounty_lamports(
            score_x10,
            config.coefficient_lamports,
            config.min_score_x10,
            config.max_payout_lamports,
        )
        .ok_or(BountyError::MathOverflow)?;
        require!(lamports > 0, BountyError::ZeroPayout);

        let rent_floor = Rent::get()?.minimum_balance(0);
        check_recipient(&ctx.accounts.recipient, lamports, rent_floor)?;

        // `>` rather than `!=`: a clock that steps back must not reset the cap.
        let now = Clock::get()?.unix_timestamp;
        let today = unix_day(now);
        if today > config.day {
            config.day = today;
            config.paid_today_lamports = 0;
        }
        let paid_today = config
            .paid_today_lamports
            .checked_add(lamports)
            .ok_or(BountyError::MathOverflow)?;
        require!(
            paid_today <= config.daily_cap_lamports,
            BountyError::DailyCapReached
        );
        config.paid_today_lamports = paid_today;

        // Leave the vault rent-exempt so the runtime never rejects the transfer.
        let needed = lamports
            .checked_add(rent_floor)
            .ok_or(BountyError::MathOverflow)?;
        require!(
            ctx.accounts.vault.lamports() >= needed,
            BountyError::VaultTooLow
        );

        ctx.accounts.claim.set_inner(Claim {
            recipient: ctx.accounts.recipient.key(),
            lamports,
            paid_at: now,
            score_x10,
            bump: ctx.bumps.claim,
        });

        transfer_from_vault(
            &ctx.accounts.vault,
            &ctx.accounts.recipient,
            config.vault_bump,
            lamports,
        )?;

        emit!(BountyPaid {
            clip_hash,
            claim: ctx.accounts.claim.key(),
            recipient: ctx.accounts.recipient.key(),
            score_x10,
            lamports,
            paid_at: now,
            paid_today_lamports: paid_today,
        });
        Ok(())
    }

    /// Replaces the oracle key and every payout setting.
    pub fn update_config(ctx: Context<AdminOnly>, params: BountyParams) -> Result<()> {
        apply_params(&mut ctx.accounts.config, params)
    }

    pub fn set_paused(ctx: Context<AdminOnly>, paused: bool) -> Result<()> {
        ctx.accounts.config.paused = paused;
        Ok(())
    }

    /// Returns vault SOL to the admin. Works while paused.
    pub fn withdraw(ctx: Context<Withdraw>, lamports: u64) -> Result<()> {
        let left = ctx
            .accounts
            .vault
            .lamports()
            .checked_sub(lamports)
            .ok_or(BountyError::VaultTooLow)?;
        // Either empty the vault completely or leave it rent-exempt.
        require!(
            left == 0 || left >= Rent::get()?.minimum_balance(0),
            BountyError::VaultTooLow
        );
        transfer_from_vault(
            &ctx.accounts.vault,
            &ctx.accounts.admin,
            ctx.accounts.config.vault_bump,
            lamports,
        )
    }
}

fn unix_day(timestamp: i64) -> i64 {
    timestamp.div_euclid(SECONDS_PER_DAY)
}

fn apply_params(config: &mut Config, params: BountyParams) -> Result<()> {
    require!(
        params.oracle != Pubkey::default()
            && params.coefficient_lamports > 0
            && params.min_score_x10 <= MAX_SCORE_X10
            && params.max_payout_lamports > 0
            && params.max_payout_lamports <= params.daily_cap_lamports,
        BountyError::InvalidConfig
    );
    config.oracle = params.oracle;
    config.coefficient_lamports = params.coefficient_lamports;
    config.min_score_x10 = params.min_score_x10;
    config.max_payout_lamports = params.max_payout_lamports;
    config.daily_cap_lamports = params.daily_cap_lamports;
    Ok(())
}

/// Accepts only an ordinary wallet: an address with a private key, owned by
/// the system program and holding no data. SOL sent to a PDA or a
/// program-owned account could be stuck, or would fail at runtime. The vault
/// itself is a PDA, so this also stops the vault "paying" itself.
fn check_recipient(recipient: &AccountInfo, lamports: u64, rent_floor: u64) -> Result<()> {
    require!(
        !recipient.executable
            && *recipient.owner == system_program::ID
            && recipient.data_is_empty()
            && recipient.key.is_on_curve(),
        BountyError::RecipientNotWallet
    );
    let after = recipient
        .lamports()
        .checked_add(lamports)
        .ok_or(BountyError::MathOverflow)?;
    require!(after >= rent_floor, BountyError::RecipientBelowRent);
    Ok(())
}

fn transfer_from_vault<'info>(
    vault: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    vault_bump: u8,
    lamports: u64,
) -> Result<()> {
    system_program::transfer(
        CpiContext::new_with_signer(
            system_program::ID,
            Transfer {
                from: vault.to_account_info(),
                to: to.to_account_info(),
            },
            &[&[VAULT_SEED, &[vault_bump]]],
        ),
        lamports,
    )
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = Config::DISCRIMINATOR.len() + Config::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, Config>,
    /// Recorded only for its bump. Fund it with a plain SOL transfer.
    #[account(seeds = [VAULT_SEED], bump)]
    pub vault: SystemAccount<'info>,
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key())
            @ BountyError::NotUpgradeAuthority
    )]
    pub program: Program<'info, crate::program::ClipchainBounty>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(admin.key())
            @ BountyError::NotUpgradeAuthority
    )]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(clip_hash: [u8; 32])]
pub struct PayBounty<'info> {
    /// Pays the transaction fee and the claim account's rent.
    #[account(mut)]
    pub oracle: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = oracle @ BountyError::NotOracle
    )]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [VAULT_SEED], bump = config.vault_bump)]
    pub vault: SystemAccount<'info>,
    /// `init` fails if this account exists: that is the double-payment guard.
    #[account(
        init,
        payer = oracle,
        space = Claim::DISCRIMINATOR.len() + Claim::INIT_SPACE,
        seeds = [CLAIM_SEED, clip_hash.as_ref()],
        bump
    )]
    pub claim: Account<'info, Claim>,
    /// CHECK: validated by `check_recipient`, which gives clearer errors.
    #[account(mut)]
    pub recipient: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ BountyError::NotAdmin
    )]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ BountyError::NotAdmin
    )]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [VAULT_SEED], bump = config.vault_bump)]
    pub vault: SystemAccount<'info>,
    pub system_program: Program<'info, System>,
}
