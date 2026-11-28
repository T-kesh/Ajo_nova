extern crate std;

use super::*;
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger},
    vec, IntoVal,
};

struct Fixture {
    env: Env,
    id: Address,
    token: Address,
    members: Vec<Address>,
}
impl Fixture {
    fn new() -> Self {
        Self::with_penalty(5)
    }
    fn with_penalty(penalty: i128) -> Self {
        let env = Env::default();
        env.mock_all_auths();
        let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
        asset
            .issuer()
            .set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
        let token = asset.address();
        let members = vec![
            &env,
            Address::generate(&env),
            Address::generate(&env),
            Address::generate(&env),
        ];
        for member in members.iter() {
            token::StellarAssetClient::new(&env, &token).mint(&member, &1_000);
        }
        let id = env.register(
            SavingsCircle,
            (&token, &members, 50_i128, 100_u64, 10_i128, penalty),
        );
        Self {
            env,
            id,
            token,
            members,
        }
    }
    fn client(&self) -> SavingsCircleClient<'_> {
        SavingsCircleClient::new(&self.env, &self.id)
    }
    fn member(&self, i: u32) -> Address {
        self.members.get(i).unwrap()
    }
    fn start(&self) {
        for member in self.members.iter() {
            self.client().join(&member);
        }
    }
    fn balance(&self, address: &Address) -> i128 {
        token::Client::new(&self.env, &self.token).balance(address)
    }
    fn expire(&self) {
        let deadline = self.client().get_circle().deadline;
        self.env.ledger().with_mut(|l| l.timestamp = deadline);
    }
    fn freeze(&self, member: &Address, frozen: bool) {
        token::StellarAssetClient::new(&self.env, &self.token).set_authorized(member, &!frozen);
    }
}

#[test]
fn three_rounds_preserve_deposits_and_conserve_all_funds() {
    let f = Fixture::new();
    f.start();
    for round in 0..3 {
        for (index, member) in f.members.iter().enumerate() {
            f.client().contribute(&member, &round);
            if index < 2 {
                assert_eq!(f.balance(&f.id), 30 + (index as i128 + 1) * 50);
            }
        }
        assert_eq!(f.balance(&f.id), 30);
        for (index, member) in f.members.iter().enumerate() {
            assert_eq!(
                f.balance(&member),
                990 - (round as i128 + 1) * 50 + if index as u32 <= round { 150 } else { 0 }
            );
        }
    }
    assert_eq!(f.client().get_circle().status, Status::Completed);
    assert_eq!(f.client().get_circle().round, 3);
    assert!(f.client().get_circle().missed.is_empty());
    for member in f.members.iter() {
        assert_eq!(f.client().get_claimable(&member), 10);
        assert_eq!(f.client().claim(&member), 10);
        assert_eq!(f.balance(&member), 1_000);
        assert_eq!(
            f.client().try_claim(&member),
            Err(Ok(Error::NothingToClaim))
        );
    }
    assert_eq!(f.balance(&f.id), 0);
    assert_eq!(
        f.client().try_contribute(&f.member(0), &3),
        Err(Ok(Error::WrongStatus))
    );
    assert_eq!(f.client().try_flag_missed(), Err(Ok(Error::WrongStatus)));
}

#[test]
fn unanimous_consent_requires_each_deposit() {
    let f = Fixture::new();
    let alice = f.member(0);
    assert_eq!(
        f.client().try_contribute(&alice, &0),
        Err(Ok(Error::WrongStatus))
    );
    f.client().join(&alice);
    assert_eq!(f.balance(&alice), 990);
    assert_eq!(f.balance(&f.id), 10);
    assert_eq!(f.client().try_join(&alice), Err(Ok(Error::AlreadyJoined)));
    assert_eq!(f.client().get_circle().status, Status::Forming);
    assert_eq!(
        f.client().try_join(&Address::generate(&f.env)),
        Err(Ok(Error::NotMember))
    );
    assert_eq!(f.client().try_flag_missed(), Err(Ok(Error::WrongStatus)));
    assert_eq!(f.client().try_cancel_expired(), Err(Ok(Error::TooEarly)));
}

#[test]
fn expired_enrollment_returns_only_deposits_actually_paid() {
    let f = Fixture::new();
    f.client().join(&f.member(0));
    f.expire();
    assert_eq!(
        f.client().try_join(&f.member(1)),
        Err(Ok(Error::RoundExpired))
    );
    f.env.set_auths(&[]);
    f.client().cancel_expired();
    assert!(f.client().get_circle().missed.is_empty());
    assert!(f.client().get_circle().slashed.is_empty());
    assert_eq!(f.client().get_claimable(&f.member(0)), 10);
    assert_eq!(f.client().get_claimable(&f.member(1)), 0);
    f.env.mock_all_auths();
    f.client().claim(&f.member(0));
    assert_eq!(f.balance(&f.id), 0);
    assert_eq!(f.balance(&f.member(0)), 1_000);
}

#[test]
fn rejects_duplicate_outsider_and_wrong_round_contributions() {
    let f = Fixture::new();
    f.start();
    let alice = f.member(0);
    f.client().contribute(&alice, &0);
    assert_eq!(
        f.client().try_contribute(&alice, &0),
        Err(Ok(Error::AlreadyPaid))
    );
    assert_eq!(
        f.client().try_contribute(&Address::generate(&f.env), &0),
        Err(Ok(Error::NotMember))
    );
    assert_eq!(
        f.client().try_contribute(&f.member(1), &1),
        Err(Ok(Error::WrongStatus))
    );
    assert_eq!(f.balance(&f.id), 80);
    assert_eq!(f.balance(&alice), 940);
}

#[test]
fn cancellation_refunds_and_splits_penalty_with_no_dust_after_prior_payout() {
    let f = Fixture::new();
    f.start();
    for member in f.members.iter() {
        f.client().contribute(&member, &0);
    }
    f.client().contribute(&f.member(0), &1);
    f.client().contribute(&f.member(1), &1);
    assert_eq!(f.client().try_cancel_expired(), Err(Ok(Error::TooEarly)));
    f.expire();
    assert_eq!(
        f.client().try_contribute(&f.member(2), &1),
        Err(Ok(Error::RoundExpired))
    );
    f.env.set_auths(&[]);
    f.client().cancel_expired();
    assert_eq!(f.balance(&f.id), 130);
    assert_eq!(f.client().get_circle().missed, vec![&f.env, f.member(2)]);
    assert_eq!(f.client().get_circle().slashed, vec![&f.env, f.member(2)]);
    assert_eq!(f.client().get_claimable(&f.member(0)), 63);
    assert_eq!(f.client().get_claimable(&f.member(1)), 62);
    assert_eq!(f.client().get_claimable(&f.member(2)), 5);
    assert_eq!(f.client().try_cancel_expired(), Err(Ok(Error::WrongStatus)));
    f.env.mock_all_auths();
    for i in [2, 0, 1] {
        f.client().claim(&f.member(i));
    }
    assert_eq!(f.balance(&f.id), 0);
    assert_eq!(f.balance(&f.member(0)), 1_103);
    assert_eq!(f.balance(&f.member(1)), 952);
    assert_eq!(f.balance(&f.member(2)), 945);
}

#[test]
fn flags_are_persistent_idempotent_and_permissionless() {
    let f = Fixture::new();
    f.start();
    assert_eq!(f.client().try_flag_missed(), Err(Ok(Error::TooEarly)));
    f.client().contribute(&f.member(0), &0);
    f.expire();
    f.env.set_auths(&[]);
    let expected = vec![&f.env, f.member(1), f.member(2)];
    assert_eq!(f.client().flag_missed(), expected);
    assert_eq!(f.client().flag_missed(), expected);
    assert_eq!(f.client().get_circle().missed, expected);
    f.client().cancel_expired();
    assert_eq!(f.client().flag_missed(), expected);
    assert_eq!(f.client().get_circle().missed, expected);
    assert_eq!(f.client().get_claimable(&f.member(0)), 70);
}

#[test]
fn frozen_claim_cannot_block_other_members_or_erase_entitlement() {
    let f = Fixture::new();
    f.start();
    let alice = f.member(0);
    f.client().contribute(&alice, &0);
    f.freeze(&alice, true);
    f.expire();
    f.client().flag_missed();
    f.client().cancel_expired();
    assert_eq!(f.client().get_circle().status, Status::Cancelled);
    assert!(f.client().try_claim(&alice).is_err());
    assert_eq!(f.client().get_claimable(&alice), 70);
    assert_eq!(f.client().claim(&f.member(1)), 5);
    assert_eq!(f.client().claim(&f.member(2)), 5);
    assert_eq!(f.balance(&f.id), 70);
    f.freeze(&alice, false);
    assert_eq!(f.client().claim(&alice), 70);
    assert_eq!(f.balance(&f.id), 0);
    assert_eq!(f.client().get_claimable(&alice), 0);
}

#[test]
fn everyone_missing_waives_compensation_but_retains_flags() {
    let f = Fixture::new();
    f.start();
    f.expire();
    f.client().cancel_expired();
    assert_eq!(f.client().get_circle().missed, f.members);
    assert!(f.client().get_circle().slashed.is_empty());
    for member in f.members.iter() {
        assert_eq!(f.client().claim(&member), 10);
    }
    assert_eq!(f.balance(&f.id), 0);
}

#[test]
fn penalty_can_equal_deposit_without_creating_negative_claims() {
    let f = Fixture::with_penalty(10);
    f.start();
    f.client().contribute(&f.member(0), &0);
    f.expire();
    f.client().cancel_expired();
    assert_eq!(f.client().claim(&f.member(0)), 80);
    assert_eq!(f.client().get_claimable(&f.member(1)), 0);
    assert_eq!(
        f.client().try_claim(&f.member(1)),
        Err(Ok(Error::NothingToClaim))
    );
    assert_eq!(f.balance(&f.id), 0);
}

#[test]
fn new_round_has_new_deadline_and_rejects_stale_signature_arguments() {
    let f = Fixture::new();
    f.start();
    f.env.ledger().with_mut(|l| l.timestamp = 75);
    for member in f.members.iter() {
        f.client().contribute(&member, &0);
    }
    assert_eq!(f.client().get_circle().deadline, 175);
    assert_eq!(
        f.client().try_contribute(&f.member(0), &0),
        Err(Ok(Error::WrongStatus))
    );
    assert_eq!(
        f.client().try_claim(&f.member(0)),
        Err(Ok(Error::WrongStatus))
    );
}

#[test]
fn failed_payout_preserves_final_contribution_and_can_retry() {
    let f = Fixture::new();
    f.start();
    let alice = f.member(0);
    f.client().contribute(&alice, &0);
    f.client().contribute(&f.member(1), &0);
    f.freeze(&alice, true);
    f.client().contribute(&f.member(2), &0);
    assert_eq!(f.balance(&f.member(2)), 940);
    assert_eq!(f.balance(&f.id), 180);
    assert_eq!(f.client().get_circle().round, 0);
    assert_eq!(f.client().get_circle().paid.len(), 3);
    assert_eq!(f.client().get_circle().status, Status::PayoutPending);
    assert!(!f.client().retry_payout(&0));
    f.freeze(&alice, false);
    assert!(f.client().retry_payout(&0));
    assert_eq!(f.balance(&f.id), 30);
    assert_eq!(f.balance(&alice), 1_090);
}

#[test]
fn blocked_payout_timeout_refunds_everyone_without_misses_or_penalties() {
    let f = Fixture::new();
    f.start();
    f.client().contribute(&f.member(0), &0);
    f.client().contribute(&f.member(1), &0);
    f.freeze(&f.member(0), true);
    f.client().contribute(&f.member(2), &0);
    assert_eq!(f.client().get_circle().status, Status::PayoutPending);
    f.expire();
    assert_eq!(
        f.client().try_retry_payout(&0),
        Err(Ok(Error::RoundExpired))
    );
    f.client().cancel_expired();
    assert!(f.client().get_circle().missed.is_empty());
    assert!(f.client().get_circle().slashed.is_empty());
    for member in f.members.iter() {
        assert_eq!(f.client().get_claimable(&member), 60);
    }
    f.client().claim(&f.member(2));
    assert_eq!(f.balance(&f.member(2)), 1_000);
}

#[test]
fn join_and_contribution_and_claim_require_member_signatures() {
    let f = Fixture::new();
    f.env.set_auths(&[]);
    assert!(f.client().try_join(&f.member(0)).is_err());
    assert!(f.client().get_circle().joined.is_empty());
    f.env.mock_all_auths();
    f.start();
    f.env.set_auths(&[]);
    assert!(f.client().try_contribute(&f.member(0), &0).is_err());
    assert_eq!(f.balance(&f.id), 30);
    f.expire();
    f.client().cancel_expired();
    assert!(f.client().try_claim(&f.member(0)).is_err());
    assert_eq!(f.client().get_claimable(&f.member(0)), 10);
}

#[test]
fn insufficient_balance_rolls_back_join_and_contribution() {
    let f = Fixture::new();
    let alice = f.member(0);
    let sink = Address::generate(&f.env);
    token::Client::new(&f.env, &f.token).transfer(&alice, &sink, &1_000);
    assert!(f.client().try_join(&alice).is_err());
    assert!(f.client().get_circle().joined.is_empty());
    token::StellarAssetClient::new(&f.env, &f.token).mint(&alice, &10);
    f.start();
    assert!(f.client().try_contribute(&alice, &0).is_err());
    assert!(f.client().get_circle().paid.is_empty());
    assert_eq!(f.balance(&f.id), 30);
}

#[test]
fn contribution_auth_binds_round_and_transfer() {
    use soroban_sdk::testutils::{AuthorizedFunction, AuthorizedInvocation};
    let f = Fixture::new();
    f.start();
    let alice = f.member(0);
    f.client().contribute(&alice, &0);
    assert_eq!(
        f.env.auths(),
        std::vec![(
            alice.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    f.id.clone(),
                    soroban_sdk::Symbol::new(&f.env, "contribute"),
                    (alice.clone(), 0_u32).into_val(&f.env)
                )),
                sub_invocations: std::vec![AuthorizedInvocation {
                    function: AuthorizedFunction::Contract((
                        f.token.clone(),
                        symbol_short!("transfer"),
                        (alice, f.id.clone(), 50_i128).into_val(&f.env)
                    )),
                    sub_invocations: std::vec![],
                }],
            }
        )]
    );
}

macro_rules! invalid_terms {
    ($name:ident, $amount:expr, $duration:expr, $deposit:expr, $penalty:expr, $error:literal) => {
        #[test]
        #[should_panic(expected = $error)]
        fn $name() {
            let f = Fixture::new();
            f.env.register(
                SavingsCircle,
                (&f.token, &f.members, $amount, $duration, $deposit, $penalty),
            );
        }
    };
}

#[test]
fn join_and_payment_order_do_not_change_compensation_rounding() {
    let f = Fixture::new();
    for i in [2, 1, 0] {
        f.client().join(&f.member(i));
    }
    f.client().contribute(&f.member(1), &0);
    f.client().contribute(&f.member(0), &0);
    f.expire();
    f.client().cancel_expired();
    assert_eq!(f.client().get_claimable(&f.member(0)), 63);
    assert_eq!(f.client().get_claimable(&f.member(1)), 62);
    assert_eq!(f.client().get_claimable(&f.member(2)), 5);
    assert_eq!(f.balance(&f.id), 130);
}
invalid_terms!(
    rejects_zero_amount,
    0_i128,
    100_u64,
    10_i128,
    5_i128,
    "Error(Contract, #2)"
);
invalid_terms!(
    rejects_negative_amount,
    -1_i128,
    100_u64,
    10_i128,
    5_i128,
    "Error(Contract, #2)"
);
invalid_terms!(
    rejects_overflowing_pot,
    i128::MAX,
    100_u64,
    10_i128,
    5_i128,
    "Error(Contract, #2)"
);
invalid_terms!(
    rejects_zero_duration,
    50_i128,
    0_u64,
    10_i128,
    5_i128,
    "Error(Contract, #3)"
);
invalid_terms!(
    rejects_excessive_duration,
    50_i128,
    2_678_401_u64,
    10_i128,
    5_i128,
    "Error(Contract, #3)"
);
invalid_terms!(
    rejects_zero_deposit,
    50_i128,
    100_u64,
    0_i128,
    5_i128,
    "Error(Contract, #11)"
);
invalid_terms!(
    rejects_negative_deposit,
    50_i128,
    100_u64,
    -1_i128,
    5_i128,
    "Error(Contract, #11)"
);
invalid_terms!(
    rejects_zero_penalty,
    50_i128,
    100_u64,
    10_i128,
    0_i128,
    "Error(Contract, #12)"
);
invalid_terms!(
    rejects_excessive_penalty,
    50_i128,
    100_u64,
    10_i128,
    11_i128,
    "Error(Contract, #12)"
);
invalid_terms!(
    rejects_overflowing_custody,
    50_i128,
    100_u64,
    i128::MAX,
    5_i128,
    "Error(Contract, #10)"
);

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn rejects_duplicate_members() {
    let f = Fixture::new();
    let members = vec![&f.env, f.member(0), f.member(0)];
    f.env.register(
        SavingsCircle,
        (&f.token, &members, 50_i128, 100_u64, 10_i128, 5_i128),
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn rejects_single_member() {
    let f = Fixture::new();
    let members = vec![&f.env, f.member(0)];
    f.env.register(
        SavingsCircle,
        (&f.token, &members, 50_i128, 100_u64, 10_i128, 5_i128),
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn rejects_too_many_members() {
    let f = Fixture::new();
    let mut members = Vec::new(&f.env);
    for _ in 0..11 {
        members.push_back(Address::generate(&f.env));
    }
    f.env.register(
        SavingsCircle,
        (&f.token, &members, 50_i128, 100_u64, 10_i128, 5_i128),
    );
}
