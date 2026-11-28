'use client';

import { useEffect, useRef, useState } from 'react';
import { useWallet, type WalletSession } from '../lib/wallet/use-wallet';
import { formatToken, isPositiveAmount, scaleUnits } from '../lib/format';
import { tokenUnits } from '../lib/stellar/creation';
import type { CircleState, Submission } from '../lib/wallet/client';
import type { Method } from '../lib/stellar/transaction';

type CircleStatus = CircleState['status'];
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  LayoutDashboard,
  Plus,
  RotateCcw,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';

type Member = {
  name: string;
  initials: string;
  status: 'confirmed' | 'pending';
};

type SavingsCircleProps = {
  members: Member[];
  currentRound: number;
  currentRecipient: string;
  collectedLabel: string;
  targetLabel: string;
  progress: number;
  loading?: boolean;
  compact?: boolean;
};

const DEMO_CONTRIBUTION = 50;
const DEMO_TARGET = 150;
// Simulated landing-page circle: each round has one more member pending than the last.
const demoRounds = [
  { recipient: 'Ada', confirmed: 3 },
  { recipient: 'Tunde', confirmed: 2 },
  { recipient: 'Chioma', confirmed: 1 },
] as const;

const statusLabels: Record<CircleStatus, string> = {
  Forming: 'Forming',
  Active: 'Active',
  PayoutPending: 'Payout pending',
  Completed: 'Completed',
  Cancelled: 'Cancelled',
};

const methodLabels: Record<Submission['method'], string> = {
  join: 'Join',
  contribute: 'Contribute',
  claim: 'Claim',
  flag_missed: 'Flag missed',
  cancel_expired: 'Settle expired',
  retry_payout: 'Retry payout',
  maintain: 'Maintain',
  create: 'Create circle',
};
const receiptLabels: Record<Submission['status'], string> = { SUCCESS: 'Confirmed', FAILED: 'Failed', PENDING: 'Awaiting confirmation', NOT_SUBMITTED: 'Not submitted', EXPIRED: 'Expired', UNKNOWN: 'Needs review' };
const eventLabels: Record<string, string> = { joined: 'Member joined', paid: 'Contribution received', payout: 'Round paid out', deferred: 'Payout awaiting retry', missed: 'Missed contribution', penalty: 'Deposit penalty applied', cancel: 'Circle settled', claimed: 'Refund or deposit claimed' };

const appTabs = [
  { icon: LayoutDashboard, label: 'Overview' },
  { icon: Users, label: 'My circles' },
  { icon: RotateCcw, label: 'Activity' },
] as const;

type AppTab = typeof appTabs[number]['label'];

const short = (value: string) => `${value.slice(0, 5)}…${value.slice(-4)}`;

const demoMoney = (value: number) => `${value.toLocaleString('en-US')} USDC`;

// Include the viewer's timezone so a round deadline is never ambiguous.
const formatDeadline = (deadline: string) => new Date(Number(deadline) * 1000).toLocaleString(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
});

function Brand({ inverse = false, onNavigate }: { inverse?: boolean; onNavigate?: () => void }) {
  const content = (
    <>
      <img src="/ajonova-logo.jpeg" alt="AjoNova" width={56} height={56} />
    </>
  );
  const className = `brand brand-logo ${inverse ? 'brand-inverse' : ''}`;
  if (onNavigate) return <button type="button" className={className} onClick={onNavigate} aria-label="AjoNova home">{content}</button>;
  return <a className={className} href="#" aria-label="AjoNova home">{content}</a>;
}

function SavingsCircle({
  members,
  currentRound,
  currentRecipient,
  collectedLabel,
  targetLabel,
  progress,
  loading = false,
  compact = false,
}: SavingsCircleProps) {
  const radius = 112;
  const circumference = 2 * Math.PI * radius;
  const percent = Number.isFinite(progress) ? Math.min(100, Math.max(0, progress)) : 0;
  const nodeRadius = members.length > 9 ? 19 : members.length > 6 ? 24 : 28;

  return (
    <div className={`savings-circle ${compact ? 'compact' : ''}`}>
      <svg viewBox="0 0 280 280" role="img" aria-label={loading ? 'Savings circle loading on-chain state' : `Savings circle, round ${currentRound}, ${collectedLabel} collected of ${targetLabel} target`}>
        <circle cx="140" cy="140" r={radius} fill="none" stroke="#292929" strokeWidth="2" />
        <circle
          cx="140"
          cy="140"
          r={radius}
          fill="none"
          stroke="#FFD000"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={`${(percent / 100) * circumference} ${circumference}`}
          transform="rotate(-90 140 140)"
        />
        {members.map((member, index) => {
          const angle = (-90 + (360 / members.length) * index) * (Math.PI / 180);
          const x = 140 + Math.cos(angle) * radius;
          const y = 140 + Math.sin(angle) * radius;
          const active = member.name === currentRecipient;
          return (
            <g key={member.name} className={active ? 'recipient-node' : ''}>
              <circle cx={x} cy={y} r={nodeRadius} fill={active ? '#FFD000' : '#1B1B1B'} stroke={member.status === 'confirmed' ? '#22C55E' : '#292929'} strokeWidth="3" />
              <text x={x} y={y + 5} textAnchor="middle" fill={active ? '#080808' : '#FFFFFF'} fontSize={nodeRadius > 24 ? 12 : 10} fontWeight="700">
                {member.initials}
              </text>
            </g>
          );
        })}
        <circle cx="140" cy="140" r="67" fill="#141414" stroke="#292929" />
        <text x="140" y="128" textAnchor="middle" fill="#A1A1AA" fontSize="10" letterSpacing="1.2">
          ROUND POT
        </text>
        <text x="140" y="153" textAnchor="middle" fill="#FFFFFF" fontSize={loading ? 18 : 24} fontWeight="700">
          {loading ? 'Reading chain…' : collectedLabel}
        </text>
        <text x="140" y="174" textAnchor="middle" fill="#A1A1AA" fontSize="10">
          {loading ? 'Please wait' : `of ${targetLabel}`}
        </text>
      </svg>
      <ul className="circle-accessible-list" aria-label="Member status">
        {members.map((member) => (
          <li key={member.name}>
            <span>{member.name}</span>
            <span className={member.status === 'confirmed' ? 'confirmed' : 'pending'}>
              {member.status === 'confirmed' ? <Check size={13} /> : <Clock3 size={13} />}
              {member.status === 'confirmed' ? 'Confirmed' : 'Pending'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Toast = { message: string; tone: 'success' | 'error' };

export default function Home() {
  const [screen, setScreen] = useState<'landing' | 'app'>('landing');
  const [round, setRound] = useState(1);
  const [modal, setModal] = useState<'wallet' | 'create' | null>(null);
  const wallet = useWallet(screen === 'app');
  const walletConnected = Boolean(wallet.address);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const demoRound = demoRounds[Math.min(Math.max(round, 1), demoRounds.length) - 1];
  const demoMembers: Member[] = ['Ada', 'Tunde', 'Chioma'].map((name, index) => ({
    name,
    initials: name.slice(0, 2).toUpperCase(),
    status: index < demoRound.confirmed ? 'confirmed' : 'pending',
  }));
  const demoCollected = demoRound.confirmed * DEMO_CONTRIBUTION;

  useEffect(() => {
    const openInvitation = () => { if (new URL(window.location.href).searchParams.has('circle')) setScreen('app'); };
    openInvitation();
    window.addEventListener('popstate', openInvitation);
    return () => window.removeEventListener('popstate', openInvitation);
  }, []);

  useEffect(() => {
    const closeModal = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !wallet.busy) setModal(null);
    };
    window.addEventListener('keydown', closeModal);
    return () => window.removeEventListener('keydown', closeModal);
  }, [wallet.busy]);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  useEffect(() => {
    if (!wallet.error) return;
    window.clearTimeout(toastTimer.current);
    setToast({ message: wallet.error, tone: 'error' });
    toastTimer.current = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(toastTimer.current);
  }, [wallet.error]);

  const notify = (message: string, tone: Toast['tone'] = 'success') => {
    window.clearTimeout(toastTimer.current);
    setToast({ message, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  };

  const connectWallet = async () => {
    if (walletConnected) { wallet.disconnect(); return; }
    const address = await wallet.connect();
    if (address) { setModal(null); notify('Varial connected on Stellar Testnet.'); }
  };

  if (screen === 'app') {
    return <AppShell
      wallet={wallet}
      onWallet={() => setModal('wallet')}
      onCreate={() => setModal('create')}
      onHome={() => setScreen('landing')}
      onNotify={notify}
    >
      {toast && (
        <div className={`toast ${toast.tone === 'error' ? 'toast-error' : ''}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
          {toast.tone === 'error' ? <AlertTriangle size={18} /> : <Check size={18} />}
          {toast.message}
        </div>
      )}
      {modal && <Modal kind={modal} wallet={wallet} onClose={() => { if (!wallet.busy) setModal(null); }} onConnect={() => void connectWallet()} />}
    </AppShell>;
  }

  const faqs = [
    ['How does a payout work?', 'Each round, members contribute a fixed amount. When a round is complete, the circle’s contract rules determine the recipient and payout. The schedule is agreed before the circle starts.'],
    ['What happens if a member misses a round?', 'The consequences depend on the circle rules and any security deposit supported by the deployed contract. AjoNova does not assume that deposits or penalties are enforced unless the contract implements them.'],
    ['Is this live on Stellar?', 'The landing-page example is simulated. Inside the app, Varial connects to the deployed Stellar testnet contract. Testnet actions require wallet approval and a funded member address.'],
  ];

  return (
    <div className="landing">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="landing-nav">
        <Brand />
        <nav aria-label="Main navigation">
          <a href="#how">How it works</a>
          <a href="#features">Features</a>
          <a href="#security">Security</a>
          <a href="#faq">FAQ</a>
        </nav>
        <div className="nav-actions">
          <span className="testnet"><span />Stellar Testnet</span>
          <button className="button-gold" onClick={() => setScreen('app')}>Launch app <ArrowUpRight size={16} /></button>
        </div>
      </header>

      <main id="main">
        <section className="landing-hero">
          <div className="hero-copy">
            <p className="eyebrow-dark"><span />ROTATING SAVINGS, REBUILT ON STELLAR</p>
            <h1>Save together.<br /><span>Grow together.</span></h1>
            <p className="hero-lead">AjoNova brings the traditional Ajo/Esusu savings circle on-chain. Contribute, take turns and receive your payout through transparent smart contract rules.</p>
            <div className="hero-actions">
              <button className="button-gold" onClick={() => { setScreen('app'); setModal('create'); }}>Start a circle <ArrowRight size={18} /></button>
              <a className="button-text" href="#how">See how it works <ArrowRight size={16} /></a>
            </div>
          </div>

          <div className="demo-panel">
            <div className="demo-heading">
              <div>
                <span>SIMULATED CIRCLE</span>
                <strong>Weekend Savers</strong>
              </div>
              <span className="demo-status">No real funds</span>
            </div>
            <SavingsCircle
              members={demoMembers}
              currentRound={round}
              currentRecipient={demoRound.recipient}
              collectedLabel={demoMoney(demoCollected)}
              targetLabel={demoMoney(DEMO_TARGET)}
              progress={(demoCollected / DEMO_TARGET) * 100}
              compact
            />
            <div className="demo-summary">
              <div><span>Current recipient</span><strong>{demoRound.recipient}</strong></div>
              <div><span>Round</span><strong>{round} / 3</strong></div>
              <div><span>Contribution</span><strong>{DEMO_CONTRIBUTION} USDC</strong></div>
            </div>
            <div className="round-switcher" role="group" aria-label="Select demo round">
              {[1, 2, 3].map((item) => (
                <button key={item} className={round === item ? 'active' : ''} onClick={() => setRound(item)} aria-pressed={round === item}>
                  Round {item}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="benefits" id="features" aria-label="Key benefits">
          {[
            [ShieldCheck, 'Smart contract custody', 'Funds follow visible, on-chain rules rather than one person holding the pot.'],
            [Check, 'Transparent contributions', 'Every member can see confirmed contributions and the actual collected amount.'],
            [RotateCcw, 'Rule-based payouts', 'Payout order and settlement remain predictable and tied to contract state.'],
          ].map(([Icon, title, copy]) => {
            const BenefitIcon = Icon as typeof ShieldCheck;
            return (
              <article key={title as string}>
                <BenefitIcon size={22} />
                <h2>{title as string}</h2>
                <p>{copy as string}</p>
              </article>
            );
          })}
        </section>

        <section className="how-section" id="how">
          <div className="section-heading-dark">
            <p>THE PROCESS</p>
            <h2>Simple by design.<br />Clear at every round.</h2>
          </div>
          <div className="steps-grid">
            {[
              ['01', 'Agree on the circle', 'Set the member count, contribution, frequency and payout order.'],
              ['02', 'Members contribute', 'Confirmed contributions are recorded against each round.'],
              ['03', 'The recipient receives', 'The completed pot is available to the designated recipient under the contract rules.'],
            ].map(([number, title, copy]) => (
              <article key={number}><span>{number}</span><h3>{title}</h3><p>{copy}</p></article>
            ))}
          </div>
        </section>

        <section className="security-section" id="security">
          <div className="security-mark"><ShieldCheck size={30} /></div>
          <div>
            <p className="eyebrow-dark"><span />SECURITY MODEL</p>
            <h2>Community trust,<br />made verifiable.</h2>
          </div>
          <div className="security-copy">
            <p>Smart contracts define custody and payout rules, but they cannot force future contributions or remove real-world member risks.</p>
            <a href="#faq">Read the risk notes <ArrowRight size={15} /></a>
          </div>
        </section>

        <section className="faq-section" id="faq">
          <div className="section-heading-dark"><p>QUESTIONS</p><h2>Good to know.</h2></div>
          <div className="faq-list">
            {faqs.map(([question, answer], index) => (
              <div className="faq-item" key={question}>
                <button aria-expanded={openFaq === index} onClick={() => setOpenFaq(openFaq === index ? null : index)}>
                  {question}<ChevronRight size={18} />
                </button>
                {openFaq === index && <p>{answer}</p>}
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <Brand />
        <p>Community savings, powered by Stellar.</p>
        <span>Interactive demo · No real funds</span>
      </footer>
    </div>
  );
}

function AppShell({ wallet, onWallet, onCreate, onHome, onNotify, children }: {
  wallet: WalletSession;
  onWallet: () => void;
  onCreate: () => void;
  onHome: () => void;
  onNotify: (message: string) => void;
  children: React.ReactNode;
}) {
  const [tab, setTab] = useState<AppTab>('Overview');
  const [invitationLink, setInvitationLink] = useState('');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(timer); }, []);
  const [greeting] = useState(() => {
    const hour = new Date().getHours();
    return hour < 12 ? 'Good morning.' : hour < 18 ? 'Good afternoon.' : 'Good evening.';
  });

  // Move keyboard focus off the removed landing page when the app opens.
  useEffect(() => { document.getElementById('app-heading')?.focus(); }, []);
  const { circle, address, token } = wallet;
  const walletConnected = Boolean(address);
  const money = (raw: string) => formatToken(raw, token.decimals, token.code);

  const members: Member[] = (circle?.members || []).map((member, index) => ({
    name: member === address ? 'You' : short(member), initials: member === address ? 'YO' : `M${index + 1}`,
    status: (circle?.status === 'Forming' ? circle.joined : circle?.paid)?.includes(member) ? 'confirmed' : 'pending',
  }));
  const recipient = circle ? circle.members[Math.min(circle.round, circle.members.length - 1)] : '';
  const recipientName = recipient === address ? 'You' : recipient ? short(recipient) : 'Loading';
  const contributed = Boolean(address && circle?.paid.includes(address));
  const joined = Boolean(address && circle?.joined.includes(address));
  const member = Boolean(address && circle?.members.includes(address));
  const expired = Boolean(circle && ['Forming', 'Active', 'PayoutPending'].includes(circle.status) && Number(circle.deadline) <= now / 1000);
  const claimable = address && circle ? circle.claims[address] || '0' : '0';
  const hasClaim = Boolean(address && circle && isPositiveAmount(claimable));
  const pending = wallet.pending;
  const amount = circle?.amount ?? '0';
  const pot = scaleUnits(amount, circle?.members.length || 0);
  const collected = scaleUnits(amount, circle?.paid.length || 0);
  const progress = circle && circle.members.length ? (circle.paid.length / circle.members.length) * 100 : 0;
  const status = circle ? statusLabels[circle.status] : 'Loading';
  const action: Method | null = !circle ? null
    : expired ? 'cancel_expired'
    : circle.status === 'Forming' ? (joined ? null : 'join')
    : circle.status === 'Active' ? (contributed ? null : 'contribute')
    : circle.status === 'PayoutPending' ? 'retry_payout'
    : hasClaim ? 'claim'
    : null;
  // Expiry settlement and payout retry are permissionless; the rest need membership.
  const permissionless = expired || action === 'retry_payout';
  const stale = !wallet.freshAt || now - wallet.freshAt > 45000;
  const blocked = walletConnected && (!circle || !action || (!member && !permissionless) || stale || Boolean(wallet.metadata?.legacy && !['claim', 'cancel_expired'].includes(action || '')));
  const actionLabel = !walletConnected ? 'Connect wallet'
    : !circle ? 'Loading circle…'
    : pending ? 'Awaiting confirmation'
    : wallet.busy ? (wallet.phase === 'confirming' ? 'Confirming on Stellar…' : wallet.phase === 'preparing' ? 'Preparing transaction…' : 'Check your wallet…')
    : expired ? 'Settle expired circle'
    : !member && !permissionless ? 'Not a circle member'
    : action === 'join' ? `Join · deposit ${money(circle!.deposit)}`
    : action === 'contribute' ? `Contribute ${money(circle!.amount)}`
    : action === 'retry_payout' ? `Retry round ${circle.round + 1} payout`
    : action === 'claim' ? `Claim ${money(claimable)}`
    : joined && circle.status === 'Forming' ? 'Waiting for members'
    : contributed ? 'Contribution confirmed'
    : status;
  const headline = !circle ? 'Loading on-chain state'
    : !walletConnected ? 'Connect your wallet'
    : !member && !permissionless ? 'Your wallet is not in this circle'
    : circle.status === 'Forming' ? 'Members are joining'
    : circle.status === 'Active' ? (contributed ? 'You are confirmed' : 'Contribution ready')
    : circle.status === 'PayoutPending' ? 'Payout needs a retry'
    : hasClaim ? 'Claim available'
    : status;

  const navigate = (next: AppTab) => { setTab(next); };
  const copyInvitation = async (id: string) => {
    const url = new URL(window.location.href); url.searchParams.set('circle', id);
    try { await navigator.clipboard.writeText(url.toString()); onNotify('Invitation link copied. Only invited wallets can join.'); }
    catch { setInvitationLink(url.toString()); }
  };
  const visibleTransactions = wallet.transactions.filter(tx => tx.source === address && (tx.contractId === wallet.selected || ['PENDING', 'UNKNOWN'].includes(tx.status) || tx.registrationPending));

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <aside className="app-sidebar">
        <Brand onNavigate={onHome} />
        <nav aria-label="Application navigation">
          {appTabs.map(({ icon: NavIcon, label }) => (
            <button key={label} className={tab === label ? 'active' : ''} aria-current={tab === label ? 'page' : undefined} onClick={() => navigate(label)}>
              <NavIcon size={18} />{label}
            </button>
          ))}
        </nav>
        <button className="sidebar-help" onClick={onHome}><CircleHelp size={18} />Back to website</button>
        <div className="app-profile"><span>YO</span><div><strong>Your workspace</strong><small>{address ? short(address) : 'Wallet not connected'}</small></div></div>
      </aside>
      <main className="app-main" id="main">
        <header className="app-header">
          <div><span>Workspace</span><ChevronRight size={14} /><strong>{tab}</strong></div>
          <div>
            <span className="app-network"><span />Stellar Testnet</span>
            <button className="app-wallet" onClick={onWallet}><Wallet size={16} />{address ? short(address) : 'Connect wallet'}</button>
          </div>
        </header>
        <div className="app-content">
          {(stale || wallet.readError) && <div className="app-notice" role="status"><span>{wallet.readError || 'Refreshing circle data. Payments need a recent on-chain reading.'}</span><button disabled={wallet.refreshing} onClick={() => void wallet.refresh()}>{wallet.refreshing ? 'Refreshing…' : 'Try again'}</button></div>}
          {pending && <p className="app-notice">A transaction needs confirmation. Open Activity to check its status before starting another.</p>}
          {wallet.metadata?.legacy && <p>This earlier demo uses the old contract. Create a new circle to use the corrected savings flow.</p>}
          <div className="app-page-heading">
            <div><p>AJO NOVA / {tab.toUpperCase()}</p><h1 id="app-heading" tabIndex={-1}>{tab === 'Overview' ? greeting : tab === 'My circles' ? 'Your circles.' : 'Circle activity.'}</h1><span className="page-description">{tab === 'Overview' ? 'Your people. Your progress. One shared goal.' : tab === 'My circles' ? 'A place for every group you save with.' : 'Follow your circle, one confirmed payment at a time.'}</span></div>
            <button className="button-gold" onClick={onCreate}><Plus size={17} />Create circle</button>
          </div>

          {tab === 'Overview' && (
            <div className="workspace-view overview-view">
              <section className="app-stat-grid">
                <article><span><Check size={15} />Confirmed contributions</span><strong>{money(collected)}</strong><small>{circle ? `${circle.paid.length} of ${circle.members.length} members paid this round` : 'Loading on-chain state'}</small></article>
                <article><span><Users size={15} />Circle status</span><strong className="stat-status" data-status={circle?.status}>{status}</strong><small>Selected circle · on-chain</small></article>
                <article><span><Wallet size={15} />Round pot</span><strong>{money(pot)}</strong><small>Next recipient · {recipientName}</small></article>
              </section>
              <section className="app-circle-section">
                <div className="app-section-title"><div><h2>{wallet.metadata?.name || 'Savings circle'}</h2><p><Users size={12} />{members.length} members<span className="detail-dot">·</span>Stellar testnet</p></div><span className="active-label" data-status={circle?.status}>{status}</span></div>
                <div className="app-circle-layout">
                  <SavingsCircle
                    members={members}
                    currentRound={Math.min((circle?.round || 0) + 1, members.length || 1)}
                    currentRecipient={recipientName}
                    collectedLabel={money(collected)}
                    targetLabel={money(pot)}
                    progress={progress}
                    loading={!circle}
                  />
                  <div className="app-circle-details">
                    <p>ROUND {Math.min((circle?.round || 0) + 1, members.length || 1)}</p>
                    <h3>{headline}</h3>
                    <dl>
                      <div><dt>Target pot</dt><dd>{money(pot)}</dd></div>
                      <div><dt>Current recipient</dt><dd>{recipientName}</dd></div>
                      <div><dt>Security deposit</dt><dd>{money(circle?.deposit || '0')}</dd></div>
                      <div><dt>Missed-round penalty</dt><dd>{money(circle?.penalty || '0')}</dd></div>
                      <div><dt>Deadline</dt><dd>{circle && ['Forming', 'Active', 'PayoutPending'].includes(circle.status) ? formatDeadline(circle.deadline) : '—'}</dd></div>
                    </dl>
                    <button
                      className="button-gold full-width"
                      disabled={wallet.busy || pending || blocked}
                      onClick={() => {
                        if (!walletConnected) { onWallet(); return; }
                        if (!action || !circle) return;
                        onNotify('Review the Stellar Testnet transaction in Varial.');
                        void wallet.act(action, action === 'contribute' || action === 'retry_payout' ? circle.round : undefined);
                      }}
                    >
                      {actionLabel}<ArrowUpRight size={17} />
                    </button>
                    <p className="transaction-assurance"><ShieldCheck size={13} />Every payment is approved in your wallet.</p>
                  </div>
                </div>
              </section>
            </div>
          )}

          {tab === 'My circles' && (
            <section className="app-circle-section workspace-view circles-view">
              <div className="app-section-title"><div><h2>Registered circles</h2><p>Invitations use the wallet addresses agreed at creation.</p></div></div>
              {invitationLink && <label className="invitation-share">Copy this invitation link<input readOnly value={invitationLink} onFocus={event => event.currentTarget.select()} /><button onClick={() => setInvitationLink('')}>Done</button></label>}
              {wallet.listError && <p role="alert">{wallet.listError} <button onClick={() => void wallet.refresh()}>Retry circle list</button></p>}
              {!wallet.listError && wallet.circles.filter(item => !address || item.members.includes(address)).length === 0 && <div className="app-empty"><span className="empty-icon"><Users size={25} /></span><h3>{wallet.refreshing ? 'Finding your circles' : 'Your next circle starts here'}</h3><p>{wallet.refreshing ? 'Loading your circles…' : 'This wallet has no circles yet. Create one or open an invitation link.'}</p><button className="button-gold" onClick={onCreate}><Plus size={16} />Create circle</button></div>}
              {wallet.circles.filter(item => !address || item.members.includes(address)).map(item => <div className="circle-list-card" key={item.id}><span className="circle-list-icon"><Users size={22} /></span><div><h3>{item.name}</h3><p>{money(item.terms.amount)} per round · {item.members.length} members</p></div><button onClick={() => { wallet.selectCircle(item.id); setTab('Overview'); }}>View <ChevronRight size={15} /></button><button onClick={() => void copyInvitation(item.id)}>Copy invitation</button></div>)}
            </section>
          )}

          {tab === 'Activity' && (
            <section className="activity-table workspace-view activity-view">
              <div className="app-section-title"><div><h2>Payment history</h2><p>Wallet requests and confirmed circle events</p></div><span className="activity-count">{wallet.activity.length + visibleTransactions.length} records</span></div>
              {wallet.activity.map(event => <div className="activity-row" key={event.id}><span className="activity-kind"><Check size={16} /></span><div><strong>{eventLabels[event.kind] || event.kind}</strong><small><a href={`https://stellar.expert/explorer/testnet/tx/${event.transactionHash}`} target="_blank" rel="noreferrer">View transaction <ArrowUpRight size={11} /></a><span>Ledger {event.ledger}</span></small></div></div>)}
              {visibleTransactions.length === 0 && wallet.activity.length === 0 && <div className="app-empty"><span className="empty-icon"><Clock3 size={25} /></span><h3>A fresh start</h3><p>No recorded activity yet. Confirmed events appear after the indexer runs.</p></div>}
              {visibleTransactions.map(transaction => <div className="activity-row" key={transaction.hash}><span className="activity-kind" data-status={transaction.status}>{transaction.status === 'SUCCESS' ? <Check size={16} /> : transaction.status === 'FAILED' ? <AlertTriangle size={16} /> : <Clock3 size={16} />}</span><div><strong>{methodLabels[transaction.method] || transaction.method}<span className="receipt-status" data-status={transaction.status}>{receiptLabels[transaction.status]}</span></strong><small><a href={`https://stellar.expert/explorer/testnet/tx/${transaction.hash}`} target="_blank" rel="noreferrer">{short(transaction.hash)}<ArrowUpRight size={11} /></a>{transaction.registrationPending && <span>Registering circle</span>}</small></div>{(['PENDING', 'UNKNOWN'].includes(transaction.status) || transaction.registrationPending) && <button disabled={wallet.busy} onClick={() => void wallet.recheck(transaction)}>Check status</button>}</div>)}
            </section>
          )}
        </div>
      </main>
      <nav className="app-mobile-nav" aria-label="Application navigation">
        {appTabs.map(({ icon: NavIcon, label }) => (
          <button key={label} className={tab === label ? 'active' : ''} aria-current={tab === label ? 'page' : undefined} onClick={() => navigate(label)}>
            <NavIcon size={18} /><span>{label}</span>
          </button>
        ))}
        <button onClick={onHome}><ArrowUpRight size={18} /><span>Website</span></button>
      </nav>
      {children}
    </div>
  );
}

function Modal({ kind, wallet, onClose, onConnect }: { kind: 'wallet' | 'create'; wallet: WalletSession; onClose: () => void; onConnect: () => void }) {
  const walletConnected = Boolean(wallet.address);
  const dialogRef = useRef<HTMLElement>(null);
  const [name, setName] = useState('');
  const [memberAddresses, setMemberAddresses] = useState(wallet.address || '');
  const [deposit, setDeposit] = useState('0.5');
  const [penalty, setPenalty] = useState('0.25');
  const [roundSeconds, setRoundSeconds] = useState(86400);
  const [formError, setFormError] = useState('');
  const [contribution, setContribution] = useState('50');
  const members = memberAddresses.split(/[\s,]+/).filter(Boolean);
  useEffect(() => { if (wallet.address) setMemberAddresses(value => value.trim() ? value : wallet.address!); }, [wallet.address]);
  let estimate = '0';
  try { estimate = scaleUnits(tokenUnits(contribution), members.length); } catch { /* Validation explains incomplete values on submit. */ }

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = dialogRef.current;
    const focusable = () => Array.from(node?.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, summary, [tabindex]',
    ) ?? []).filter(item => !item.matches(':disabled') && item.tabIndex >= 0 && item.getClientRects().length > 0);
    (focusable()[0] ?? node)?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !node) return;
      const items = focusable();
      if (items.length === 0) { event.preventDefault(); node.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    };
    document.addEventListener('keydown', trap);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', trap); document.body.style.overflow = previousOverflow; previous?.focus(); };
  }, [kind]);

  if (kind === 'wallet') {
    return (
      <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
        <section ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" aria-describedby="modal-description" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}>
          <button className="modal-close" aria-label="Close dialog" onClick={onClose}><X size={20} /></button>
          <span className="modal-icon"><Wallet size={24} /></span>
          <h2 id="modal-title">{walletConnected ? 'Varial connected' : 'Connect your wallet'}</h2>
          <p id="modal-description">{wallet.error || (walletConnected ? `${wallet.address} · Stellar Testnet. Each transaction requires your approval in Varial.` : 'Connect the Varial browser extension on Stellar Testnet. Your private keys stay in your wallet.')}</p>
          <button className="button-gold full-width" disabled={wallet.busy} onClick={onConnect}>{wallet.busy ? 'Waiting for wallet…' : walletConnected ? 'Disconnect from this app' : 'Connect Varial'}<ArrowRight size={17} /></button>
        </section>
      </div>
    );
  }
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section ref={dialogRef} className="modal create-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" aria-describedby="modal-description" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}>
        <button className="modal-close" aria-label="Close dialog" disabled={wallet.busy} onClick={onClose}><X size={20} /></button>
        <div className="create-heading"><span className="modal-icon"><Users size={22} /></span><div><span className="create-eyebrow">STELLAR TESTNET</span><h2 id="modal-title">Create your circle</h2></div></div>
        <p id="modal-description">Bring your people together. Set the terms, then invite everyone to join.</p>
        <form aria-busy={wallet.busy} onSubmit={async event => {
          event.preventDefault(); setFormError('');
          try {
            const { parseCreateInput } = await import('../lib/stellar/creation');
            const form = { name, members, amount: contribution, deposit, penalty, roundSeconds };
            parseCreateInput({ ...form, source: wallet.address });
            if (await wallet.create(form)) onClose();
          } catch (error) { setFormError(error instanceof Error ? error.message : 'Check the circle details.'); }
        }}>
          <fieldset disabled={wallet.busy}>
          <label>Circle name<input required minLength={3} maxLength={64} value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Weekend Savers" /></label>
          <label>Members <span className="field-optional">{members.length} / 10</span><textarea required rows={3} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-describedby="members-help" placeholder="G… wallet address, one per line" value={memberAddresses} onChange={event => setMemberAddresses(event.target.value)} /></label>
          <small id="members-help" className="field-help">Add 2–10 wallet addresses, including yours. Their order sets the payout order.</small>
          {wallet.address && !members.includes(wallet.address) && <p className="create-error" role="status">Include your currently connected wallet ({short(wallet.address)}) in the payout order.</p>}
          <div className="form-grid create-amounts">
            <label>Contribution ({wallet.token.code})<input required inputMode="decimal" value={contribution} onChange={(event) => setContribution(event.target.value)} /></label>
            <label>Deposit ({wallet.token.code})<input required inputMode="decimal" value={deposit} onChange={event => setDeposit(event.target.value)} /></label>
            <label>Missed-round penalty ({wallet.token.code})<input required inputMode="decimal" value={penalty} onChange={event => setPenalty(event.target.value)} /></label>
          </div>
          <label>Contribution frequency<select value={roundSeconds} onChange={event => setRoundSeconds(Number(event.target.value))}><option value={300}>Every 5 minutes · demo</option><option value={86400}>Daily</option><option value={604800}>Weekly</option><option value={2592000}>Every 30 days</option></select></label>
          <small className="field-help">The same period applies to enrollment. Terms are fixed once created.</small>
          <div className="review-box"><span>Round pot · {members.length} members</span><strong>{formatToken(estimate, wallet.token.decimals, wallet.token.code)}</strong></div>
          <details className="create-disclosure"><summary>Fees &amp; member agreement</summary><p>Creation includes storage rent, capped at 50 test XLM. Review the actual fee in your wallet. Each member signs to join and pays their deposit. Deposits offer limited compensation and do not guarantee future contributions.</p></details>
          </fieldset>
          {wallet.pending && <p className="create-error" role="status">Your previous transaction is awaiting confirmation. Check its status before creating another circle.</p>}
          {(formError || wallet.error) && <p className="create-error" role="alert">{formError || wallet.error}</p>}
          {wallet.token.creationAvailable === false && <p className="create-error" role="status">This deployment is currently read-only. You can view existing circles; circle creation will be available once setup is complete.</p>}
          <div className="create-footer"><button type="button" className="create-cancel" disabled={wallet.busy} onClick={onClose}>Cancel</button>{wallet.token.creationAvailable === false ? <button className="button-gold" type="button" disabled>Circle creation unavailable</button> : !walletConnected
            ? <button className="button-gold" type="button" disabled={wallet.busy} onClick={() => void wallet.connect()}>{wallet.busy ? 'Connecting…' : 'Connect wallet first'}<Wallet size={16} /></button>
            : wallet.pending && !wallet.busy
              ? <button className="button-gold" type="button" onClick={() => { const tx = wallet.transactions.find(tx => tx.source === wallet.address && (['PENDING', 'UNKNOWN'].includes(tx.status) || tx.registrationPending)); if (tx) void wallet.recheck(tx); }}>Check pending transaction</button>
              : <button className="button-gold" type="submit" disabled={wallet.busy}>{wallet.busy ? wallet.phase === 'preparing' ? 'Preparing circle…' : wallet.phase === 'confirming' ? 'Confirming on Stellar…' : wallet.phase === 'checking' ? 'Checking transaction…' : 'Confirm in Varial…' : 'Create circle'}<ArrowRight size={16} /></button>}</div>
        </form>
      </section>
    </div>
  );
}
