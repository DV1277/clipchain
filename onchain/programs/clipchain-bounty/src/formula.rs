/// The highest score the models can give: 10.0, stored as tenths.
pub const MAX_SCORE_X10: u8 = 100;

/// Same integer formula as `bountyLamports` in backend/src/payout/formula.js:
///
///   min(floor(score_x10^2 * coefficient_lamports / 100), max_payout_lamports)
///
/// Returns 0 below the minimum score and None for a score above 100.
/// The maths is done in u128, where 100 * 100 * u64::MAX cannot overflow.
pub fn bounty_lamports(
    score_x10: u8,
    coefficient_lamports: u64,
    min_score_x10: u8,
    max_payout_lamports: u64,
) -> Option<u64> {
    if score_x10 > MAX_SCORE_X10 {
        return None;
    }
    if score_x10 < min_score_x10 {
        return Some(0);
    }
    let score = u128::from(score_x10);
    let raw = score
        .checked_mul(score)?
        .checked_mul(u128::from(coefficient_lamports))?
        .checked_div(100)?;
    u64::try_from(raw.min(u128::from(max_payout_lamports))).ok()
}
