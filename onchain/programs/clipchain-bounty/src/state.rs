use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Config {
    /// Can change settings, pause and withdraw. Set once, at initialize.
    pub admin: Pubkey,
    /// The backend key that reports scores. Signs and pays fees for payouts.
    pub oracle: Pubkey,
    pub coefficient_lamports: u64,
    pub max_payout_lamports: u64,
    pub daily_cap_lamports: u64,
    /// Days since the Unix epoch (UTC) that `paid_today_lamports` refers to.
    pub day: i64,
    pub paid_today_lamports: u64,
    pub min_score_x10: u8,
    pub paused: bool,
    pub bump: u8,
    pub vault_bump: u8,
}

/// One per clip, forever. There is no instruction that closes a claim, so a
/// clip hash can never be paid twice.
#[account]
#[derive(InitSpace)]
pub struct Claim {
    pub recipient: Pubkey,
    pub lamports: u64,
    pub paid_at: i64,
    pub score_x10: u8,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct BountyParams {
    pub oracle: Pubkey,
    pub coefficient_lamports: u64,
    pub min_score_x10: u8,
    pub max_payout_lamports: u64,
    pub daily_cap_lamports: u64,
}

#[event]
pub struct BountyPaid {
    pub clip_hash: [u8; 32],
    pub claim: Pubkey,
    pub recipient: Pubkey,
    pub score_x10: u8,
    pub lamports: u64,
    pub paid_at: i64,
    pub paid_today_lamports: u64,
}
