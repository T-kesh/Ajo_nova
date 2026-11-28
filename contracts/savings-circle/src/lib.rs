#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env, Map,
    Vec,
};

const MAX_MEMBERS: u32 = 10;
const MAX_ROUND_SECONDS: u64 = 31 * 86_400;
const TTL_THRESHOLD: u32 = 604_800;
const TTL_EXTEND: u32 = 1_209_600;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Status {
    Forming,
    Active,
    PayoutPending,
    Completed,
    Cancelled,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Circle {
    pub token: Address,
    /// Immutable payout order. Each member must consent with `join`.
    pub members: Vec<Address>,
    /// Token base units, not display units.
    pub amount: i128,
    pub deposit: i128,
    pub penalty: i128,
    pub round_seconds: u64,
    /// Zero-based current round; equals member count after completion.
    pub round: u32,
    pub deadline: u64,
    pub joined: Vec<Address>,
    pub paid: Vec<Address>,
    /// Members flagged for missing the expired round. Retained after cancellation.
    pub missed: Vec<Address>,
    pub slashed: Vec<Address>,
    pub claims: Map<Address, i128>,
    pub status: Status,
}

#[contracttype]
enum Key {
    Circle,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidMembers = 1,
    InvalidAmount = 2,
    InvalidDuration = 3,
    NotMember = 4,
    WrongStatus = 5,
    AlreadyJoined = 6,
    AlreadyPaid = 7,
    RoundExpired = 8,
    TooEarly = 9,
    Overflow = 10,
    InvalidDeposit = 11,
    InvalidPenalty = 12,
    NothingToClaim = 13,
}

#[contract]
pub struct SavingsCircle;

#[contractevent(topics = ["joined"])]
pub struct Joined {
    #[topic]
    pub member: Address,
    pub count: u32,
}

#[contractevent(topics = ["paid"])]
pub struct Contribution {
    #[topic]
    pub round: u32,
    #[topic]
    pub member: Address,
    pub amount: i128,
}

#[contractevent(topics = ["payout"])]
pub struct Payout {
    #[topic]
    pub round: u32,
    #[topic]
    pub recipient: Address,
    pub amount: i128,
}

#[contractevent(topics = ["deferred"])]
pub struct PayoutDeferred {
    #[topic]
    pub round: u32,
    pub recipient: Address,
}

fn attempt_payout(env: &Env, circle: &mut Circle) -> Result<bool, Error> {
    let recipient = circle.members.get(circle.round).unwrap();
    let pot = circle
        .amount
        .checked_mul(circle.members.len() as i128)
        .ok_or(Error::Overflow)?;
    if !matches!(
        token::Client::new(env, &circle.token).try_transfer(
            &env.current_contract_address(),
            &recipient,
            &pot
        ),
        Ok(Ok(()))
    ) {
        PayoutDeferred {
            round: circle.round,
            recipient,
        }
        .publish(env);
        return Ok(false);
    }
    Payout {
        round: circle.round,
        recipient,
        amount: pot,
    }
    .publish(env);
    circle.round += 1;
    circle.paid = Vec::new(env);
    if circle.round == circle.members.len() {
        circle.status = Status::Completed;
        for member in circle.members.iter() {
            circle.claims.set(member, circle.deposit);
        }
    } else {
        circle.status = Status::Active;
        circle.deadline = env
            .ledger()
            .timestamp()
            .checked_add(circle.round_seconds)
            .ok_or(Error::Overflow)?;
    }
    Ok(true)
}

#[contractevent(topics = ["cancel"])]
pub struct Cancellation {
    #[topic]
    pub round: u32,
    pub missing: Vec<Address>,
}

#[contractevent(topics = ["missed"])]
pub struct MissedPayment {
    #[topic]
    pub round: u32,
    #[topic]
    pub member: Address,
}

#[contractevent(topics = ["penalty"])]
pub struct PenaltyApplied {
    #[topic]
    pub round: u32,
    #[topic]
    pub member: Address,
    pub amount: i128,
}

#[contractevent(topics = ["claimed"])]
pub struct Claimed {
    #[topic]
    pub member: Address,
    pub amount: i128,
}

fn identify_missed(env: &Env, circle: &mut Circle) {
    for member in circle.members.iter() {
        if !circle.paid.contains(&member) && !circle.missed.contains(&member) {
            circle.missed.push_back(member.clone());
            MissedPayment {
                round: circle.round,
                member,
            }
            .publish(env);
        }
    }
}

fn load(env: &Env) -> Circle {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
    env.storage().instance().get(&Key::Circle).unwrap()
}

fn save(env: &Env, circle: &Circle) {
    env.storage().instance().set(&Key::Circle, circle);
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

#[contractimpl]
impl SavingsCircle {
    /// Deploy one contract instance per circle. The deployer has no withdrawal power.
    pub fn __constructor(
        env: Env,
        token: Address,
        members: Vec<Address>,
        amount: i128,
        round_seconds: u64,
        deposit: i128,
        penalty: i128,
    ) -> Result<(), Error> {
        if members.len() < 2 || members.len() > MAX_MEMBERS {
            return Err(Error::InvalidMembers);
        }
        for i in 0..members.len() {
            if members.get(i).unwrap() == env.current_contract_address() {
                return Err(Error::InvalidMembers);
            }
            for j in 0..i {
                if members.get(i) == members.get(j) {
                    return Err(Error::InvalidMembers);
                }
            }
        }
        if amount <= 0 || amount.checked_mul(members.len() as i128).is_none() {
            return Err(Error::InvalidAmount);
        }
        if round_seconds == 0 || round_seconds > MAX_ROUND_SECONDS {
            return Err(Error::InvalidDuration);
        }
        if deposit <= 0 {
            return Err(Error::InvalidDeposit);
        }
        if penalty <= 0 || penalty > deposit {
            return Err(Error::InvalidPenalty);
        }
        // Bound all possible claim arithmetic by the maximum accounted custody.
        amount
            .checked_add(deposit)
            .and_then(|v| v.checked_mul(members.len() as i128))
            .ok_or(Error::Overflow)?;
        // Verify the supplied address exposes the token interface before members consent.
        token::Client::new(&env, &token).balance(&env.current_contract_address());
        let circle = Circle {
            token,
            members,
            amount,
            deposit,
            penalty,
            round_seconds,
            round: 0,
            deadline: env
                .ledger()
                .timestamp()
                .checked_add(round_seconds)
                .ok_or(Error::Overflow)?,
            joined: Vec::new(&env),
            paid: Vec::new(&env),
            missed: Vec::new(&env),
            slashed: Vec::new(&env),
            claims: Map::new(&env),
            status: Status::Forming,
        };
        save(&env, &circle);
        Ok(())
    }

    pub fn get_circle(env: Env) -> Circle {
        load(&env)
    }

    pub fn join(env: Env, member: Address) -> Result<(), Error> {
        member.require_auth();
        let mut circle = load(&env);
        if circle.status != Status::Forming {
            return Err(Error::WrongStatus);
        }
        if !circle.members.contains(&member) {
            return Err(Error::NotMember);
        }
        if circle.joined.contains(&member) {
            return Err(Error::AlreadyJoined);
        }
        if env.ledger().timestamp() >= circle.deadline {
            return Err(Error::RoundExpired);
        }
        token::Client::new(&env, &circle.token).transfer(
            &member,
            env.current_contract_address(),
            &circle.deposit,
        );
        circle.joined.push_back(member.clone());
        if circle.joined.len() == circle.members.len() {
            circle.status = Status::Active;
            circle.deadline = env
                .ledger()
                .timestamp()
                .checked_add(circle.round_seconds)
                .ok_or(Error::Overflow)?;
        }
        save(&env, &circle);
        Joined {
            member,
            count: circle.joined.len(),
        }
        .publish(&env);
        Ok(())
    }

    /// Bind the signature to a specific round so a stale contribution cannot fund the next.
    pub fn contribute(env: Env, member: Address, round: u32) -> Result<(), Error> {
        member.require_auth();
        let mut circle = load(&env);
        if circle.status != Status::Active || round != circle.round {
            return Err(Error::WrongStatus);
        }
        if !circle.members.contains(&member) {
            return Err(Error::NotMember);
        }
        if circle.paid.contains(&member) {
            return Err(Error::AlreadyPaid);
        }
        if env.ledger().timestamp() >= circle.deadline {
            return Err(Error::RoundExpired);
        }
        let token = token::Client::new(&env, &circle.token);
        token.transfer(&member, env.current_contract_address(), &circle.amount);
        circle.paid.push_back(member.clone());
        Contribution {
            round,
            member,
            amount: circle.amount,
        }
        .publish(&env);
        if circle.paid.len() == circle.members.len() {
            // A blocked recipient must never undo an honest member's contribution.
            circle.status = Status::PayoutPending;
            circle.deadline = env
                .ledger()
                .timestamp()
                .checked_add(circle.round_seconds)
                .ok_or(Error::Overflow)?;
            attempt_payout(&env, &mut circle)?;
        }
        save(&env, &circle);
        Ok(())
    }

    pub fn retry_payout(env: Env, round: u32) -> Result<bool, Error> {
        let mut circle = load(&env);
        if circle.status != Status::PayoutPending || circle.round != round {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() >= circle.deadline {
            return Err(Error::RoundExpired);
        }
        let paid = attempt_payout(&env, &mut circle)?;
        save(&env, &circle);
        Ok(paid)
    }

    pub fn maintain(env: Env) {
        load(&env);
        env.deployer()
            .extend_ttl(env.current_contract_address(), TTL_THRESHOLD, TTL_EXTEND);
    }

    /// Persist missed members independently of refunds, even if a token is frozen.
    /// Repeated calls return the same list without emitting duplicate flags.
    pub fn flag_missed(env: Env) -> Result<Vec<Address>, Error> {
        let mut circle = load(&env);
        if circle.status == Status::Cancelled {
            return Ok(circle.missed);
        }
        if circle.status != Status::Active {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() < circle.deadline {
            return Err(Error::TooEarly);
        }
        identify_missed(&env, &mut circle);
        save(&env, &circle);
        Ok(circle.missed)
    }

    /// Settle an expired enrollment or round without making external token calls.
    /// Members independently claim deposits, refunds, and any compensation.
    pub fn cancel_expired(env: Env) -> Result<(), Error> {
        let mut circle = load(&env);
        if circle.status != Status::Active
            && circle.status != Status::Forming
            && circle.status != Status::PayoutPending
        {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() < circle.deadline {
            return Err(Error::TooEarly);
        }
        let active = circle.status == Status::Active;
        if active {
            identify_missed(&env, &mut circle);
        }
        let count = circle.paid.len() as i128;
        // With no contributors, there are no compensation beneficiaries: waive penalties.
        let pool = if count > 0 {
            circle.penalty * circle.missed.len() as i128
        } else {
            0
        };
        let share = if count > 0 { pool / count } else { 0 };
        let mut remainder = if count > 0 { pool % count } else { 0 };
        for member in circle.members.iter() {
            if !circle.joined.contains(&member) {
                continue;
            }
            let mut refund = circle.deposit;
            if count > 0 && circle.missed.contains(&member) {
                refund -= circle.penalty;
                circle.slashed.push_back(member.clone());
                PenaltyApplied {
                    round: circle.round,
                    member: member.clone(),
                    amount: circle.penalty,
                }
                .publish(&env);
            }
            if circle.paid.contains(&member) {
                refund += circle.amount + share;
                if remainder > 0 {
                    refund += 1;
                    remainder -= 1;
                }
            }
            circle.claims.set(member, refund);
        }
        circle.status = Status::Cancelled;
        circle.paid = Vec::new(&env);
        save(&env, &circle);
        Cancellation {
            round: circle.round,
            missing: circle.missed,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_claimable(env: Env, member: Address) -> i128 {
        load(&env).claims.get(member).unwrap_or(0)
    }

    pub fn claim(env: Env, member: Address) -> Result<i128, Error> {
        member.require_auth();
        let mut circle = load(&env);
        if circle.status != Status::Completed && circle.status != Status::Cancelled {
            return Err(Error::WrongStatus);
        }
        let amount = circle.claims.get(member.clone()).unwrap_or(0);
        if amount == 0 {
            return Err(Error::NothingToClaim);
        }
        circle.claims.set(member.clone(), 0);
        save(&env, &circle);
        // A failed transfer atomically restores this claim; other members remain unaffected.
        token::Client::new(&env, &circle.token).transfer(
            &env.current_contract_address(),
            &member,
            &amount,
        );
        Claimed { member, amount }.publish(&env);
        Ok(amount)
    }
}

#[cfg(test)]
mod test;
