use anchor_lang::prelude::*;

#[error_code]
pub enum BountyError {
    #[msg("Only the program's upgrade authority can initialize the config")]
    NotUpgradeAuthority,
    #[msg("Only the admin can do this")]
    NotAdmin,
    #[msg("Only the oracle can pay bounties")]
    NotOracle,
    #[msg("Config values are out of range")]
    InvalidConfig,
    #[msg("Payouts are paused")]
    Paused,
    #[msg("Score must be between 0 and 100 (tenths of a point)")]
    ScoreOutOfRange,
    #[msg("Score is below the minimum for a bounty")]
    ScoreBelowMinimum,
    #[msg("The bounty works out at zero lamports")]
    ZeroPayout,
    #[msg("The daily payout cap has been reached")]
    DailyCapReached,
    #[msg("The vault does not hold enough SOL")]
    VaultTooLow,
    #[msg("Recipient must be a plain wallet, not a program, PDA or program-owned account")]
    RecipientNotWallet,
    #[msg("The bounty is too small to open the recipient's empty account")]
    RecipientBelowRent,
    #[msg("Arithmetic overflow")]
    MathOverflow,
}
