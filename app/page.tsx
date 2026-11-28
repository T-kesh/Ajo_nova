'use client';

import { useEffect, useState } from 'react';
import { useWallet, type WalletSession } from '../lib/wallet/use-wallet';
import {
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
  collected: number;
  target: number;
  compact?: boolean;
};

const formatMoney = (amount: number) =>
  amount.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

function Brand({ inverse = false }: { inverse?: boolean }) {
  return (
    <a className={`brand ${inverse ? 'brand-inverse' : ''}`} href="#" aria-label="AjoNova home">
      <span className="brand-symbol" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span>AjoNova</span>
    </a>
  );
}

function SavingsCircle({
  members,
  currentRound,
  currentRecipient,
  collected,
  target,
  compact = false,
}: SavingsCircleProps) {
  const radius = 112;
  const progress = Math.min(100, (collected / target) * 100);

  return (
    <div className={`savings-circle ${compact ? 'compact' : ''}`}>
      <svg viewBox="0 0 280 280" role="img" aria-label={`Savings circle, round ${currentRound}, ${formatMoney(collected)} collected of ${formatMoney(target)} target`}>
        <circle cx="140" cy="140" r={radius} fill="none" stroke="#292929" strokeWidth="2" />
        <circle
          cx="140"
          cy="140"
          r={radius}
          fill="none"
          stroke="#FFD000"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={`${progress * 7.035} 703.5`}
          transform="rotate(-90 140 140)"
        />
        {members.map((member, index) => {
          const angle = (-90 + (360 / members.length) * index) * (Math.PI / 180);
          const x = 140 + Math.cos(angle) * radius;
          const y = 140 + Math.sin(angle) * radius;
          const active = member.name === currentRecipient;
          return (
            <g key={member.name} className={active ? 'recipient-node' : ''}>
              <circle cx={x} cy={y} r="28" fill={active ? '#FFD000' : '#1B1B1B'} stroke={member.status === 'confirmed' ? '#22C55E' : '#292929'} strokeWidth="3" />
              <text x={x} y={y + 5} textAnchor="middle" fill={active ? '#080808' : '#FFFFFF'} fontSize="12" fontWeight="700">
                {member.initials}
              </text>
            </g>
          );
        })}
        <circle cx="140" cy="140" r="67" fill="#141414" stroke="#292929" />
        <text x="140" y="128" textAnchor="middle" fill="#A1A1AA" fontSize="10" letterSpacing="1.2">
          ROUND POT
        </text>
        <text x="140" y="153" textAnchor="middle" fill="#FFFFFF" fontSize="24" fontWeight="700">
          {formatMoney(collected)}
        </text>
        <text x="140" y="174" textAnchor="middle" fill="#A1A1AA" fontSize="10">
          of {formatMoney(target)}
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

export default function Home() {
  const [screen, setScreen] = useState<'landing' | 'app'>('landing');
  const [round, setRound] = useState(1);
  const [modal, setModal] = useState<'wallet' | 'create' | null>(null);
  const wallet = useWallet(screen === 'app');
  const walletConnected = Boolean(wallet.address);
  const [toast, setToast] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const demoMembers: Member[] = [
    { name: 'Ada', initials: 'AD', status: round === 1 ? 'confirmed' : round > 1 ? 'confirmed' : 'pending' },
    { name: 'Tunde', initials: 'TU', status: round >= 1 ? 'confirmed' : 'pending' },
    { name: 'Chioma', initials: 'CH', status: round === 3 ? 'confirmed' : 'pending' },
  ];
  const recipient = ['Ada', 'Tunde', 'Chioma'][round - 1];
  const collected = round === 1 ? 100 : round === 2 ? 150 : 50;

  useEffect(() => {
    const closeModal = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModal(null);
    };
    window.addEventListener('keydown', closeModal);
    return () => window.removeEventListener('keydown', closeModal);
  }, []);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3500);
  };

  useEffect(() => { if (wallet.error) { setToast(wallet.error); const timer = window.setTimeout(() => setToast(''), 6000); return () => clearTimeout(timer); } }, [wallet.error]);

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
      {toast && <div className="toast" role="status"><Check size={18} />{toast}</div>}
      {modal && <Modal kind={modal} wallet={wallet} onClose={() => setModal(null)} onConnect={() => void connectWallet()} onReview={() => notify('Circle creation is not connected yet. This deployed circle has fixed members.')} />}
    </AppShell>;
  }

  const faqs = [
    ['How does a payout work?', 'Each round, members contribute a fixed amount. When a round is complete, the circle’s contract rules determine the recipient and payout. The schedule is agreed before the circle starts.'],
    ['What happens if a member misses a round?', 'The consequences depend on the circle rules and any security deposit supported by the deployed contract. AjoNova does not assume that deposits or penalties are enforced unless the contract implements them.'],
    ['Is this live on Stellar?', 'The landing-page example is simulated. Inside the app, Varial connects to the deployed Stellar testnet contract. Testnet actions require wallet approval and a funded member address.'],
  ];

  return (
    <div className="landing">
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

      <main>
        <section className="landing-hero">
          <div className="hero-copy">
            <p className="eyebrow-dark"><span />ROTATING SAVINGS, REBUILT ON STELLAR</p>
            <h1>Save together.<br /><span>Grow together.</span></h1>
            <p className="hero-lead">AjoNova brings the traditional Ajo/Esusu savings circle on-chain. Contribute, take turns and receive your payout through transparent smart contract rules.</p>
            <div className="hero-actions">
              <button className="button-gold" onClick={() => setScreen('app')}>Start a circle <ArrowRight size={18} /></button>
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
              currentRecipient={recipient}
              collected={collected}
              target={150}
              compact
            />
            <div className="demo-summary">
              <div><span>Current recipient</span><strong>{recipient}</strong></div>
              <div><span>Round</span><strong>{round} / 3</strong></div>
              <div><span>Contribution</span><strong>50 USDC</strong></div>
            </div>
            <div className="round-switcher" aria-label="Select demo round">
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
  const [tab, setTab] = useState('Overview');
  const { circle, address } = wallet;
  const walletConnected = Boolean(address);
  const short = (value: string) => `${value.slice(0, 5)}…${value.slice(-4)}`;
  // Number conversion is only for the existing graph/display, never transaction amounts.
  const units = (value: string) => Number(value) / 10_000_000;
  const members: Member[] = (circle?.members || []).map((member, index) => ({
    name: member === address ? 'You' : short(member), initials: member === address ? 'YO' : `M${index + 1}`,
    status: (circle?.status === 'Forming' ? circle.joined : circle?.paid)?.includes(member) ? 'confirmed' : 'pending',
  }));
  const recipient = circle ? circle.members[Math.min(circle.round, circle.members.length - 1)] : '';
  const recipientName = recipient === address ? 'You' : recipient ? short(recipient) : 'Loading';
  const contributed = Boolean(address && circle?.paid.includes(address));
  const joined = Boolean(address && circle?.joined.includes(address));
  const member = Boolean(address && circle?.members.includes(address));
  const expired = Boolean(circle && ['Forming', 'Active'].includes(circle.status) && Number(circle.deadline) <= Date.now() / 1000);
  const claimable = address && circle ? circle.claims[address] || '0' : '0';
  const pending = wallet.transactions.some(transaction => transaction.status === 'PENDING');
  const amount = circle ? units(circle.amount) : 0;
  const pot = amount * (circle?.members.length || 0);
  const collected = amount * (circle?.paid.length || 0);
  const action = !circle ? null : expired ? 'cancel_expired' : circle.status === 'Forming' ? joined ? null : 'join' : circle.status === 'Active' ? contributed ? null : 'contribute' : BigInt(claimable) > BigInt(0) ? 'claim' : null;
  const actionLabel = !walletConnected ? 'Connect wallet' : !circle ? 'Loading circle…' : pending ? 'Awaiting confirmation' : wallet.busy ? 'Check your wallet…' : expired ? 'Settle expired circle' : !member ? 'Not a circle member' : action === 'join' ? `Join · deposit ${units(circle.deposit)} USDC` : action === 'contribute' ? `Contribute ${amount} USDC` : action === 'claim' ? `Claim ${units(claimable)} USDC` : joined && circle.status === 'Forming' ? 'Waiting for members' : contributed ? 'Contribution confirmed' : circle.status;

  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <Brand />
        <nav aria-label="Application navigation">
          {[
            [LayoutDashboard, 'Overview'],
            [Users, 'My circles'],
            [RotateCcw, 'Activity'],
          ].map(([Icon, title]) => {
            const NavIcon = Icon as typeof LayoutDashboard;
            return (
              <button key={title as string} className={tab === title ? 'active' : ''} onClick={() => setTab(title as string)}>
                <NavIcon size={18} />{title as string}
              </button>
            );
          })}
        </nav>
        <button className="sidebar-help" onClick={onHome}><CircleHelp size={18} />Back to website</button>
        <div className="app-profile"><span>YO</span><div><strong>Your workspace</strong><small>{address ? short(address) : 'Wallet not connected'}</small></div></div>
      </aside>
      <main className="app-main">
        <header className="app-header">
          <div><span>Workspace</span><ChevronRight size={14} /><strong>{tab}</strong></div>
          <div>
            <span className="app-network"><span />Stellar Testnet</span>
            <button className="app-wallet" onClick={onWallet}><Wallet size={16} />{address ? short(address) : 'Connect wallet'}</button>
          </div>
        </header>
        <div className="app-content">
          <div className="app-page-heading">
            <div><p>AJO NOVA / {tab.toUpperCase()}</p><h1>{tab === 'Overview' ? 'Good evening.' : tab === 'My circles' ? 'Your circles.' : 'Circle activity.'}</h1></div>
            <button className="button-gold" onClick={onCreate}><Plus size={17} />Create circle</button>
          </div>

          {tab === 'Overview' && (
            <>
              <section className="app-stat-grid">
                <article><span>Confirmed contributions</span><strong>{formatMoney(collected)}</strong><small>Current round, on-chain</small></article>
                <article><span>Active circles</span><strong>{circle?.status === 'Active' ? '01' : '00'}</strong><small>{circle?.status || 'Loading'}</small></article>
                <article><span>Round pot</span><strong>{formatMoney(pot)}</strong><small>{recipientName}</small></article>
              </section>
              <section className="app-circle-section">
                <div className="app-section-title"><div><h2>The Lagos Collective</h2><p>Stellar testnet · {members.length} members</p></div><span className="active-label">{circle?.status || 'Loading'}</span></div>
                <div className="app-circle-layout">
                  <SavingsCircle members={members} currentRound={Math.min((circle?.round || 0) + 1, members.length || 1)} currentRecipient={recipientName} collected={collected} target={pot || 1} />
                  <div className="app-circle-details">
                    <p>ROUND {Math.min((circle?.round || 0) + 1, members.length || 1)}</p>
                    <h3>{!circle ? 'Loading on-chain state' : walletConnected && !member ? 'Your wallet is not in this circle' : circle.status === 'Forming' ? 'Members are joining' : contributed ? 'You are confirmed' : circle.status === 'Active' ? 'Contribution ready' : circle.status}</h3>
                    <dl>
                      <div><dt>Target pot</dt><dd>{pot} USDC</dd></div>
                      <div><dt>Current recipient</dt><dd>{recipientName}</dd></div>
                      <div><dt>Deadline</dt><dd>{circle ? new Date(Number(circle.deadline) * 1000).toLocaleString() : 'Loading'}</dd></div>
                    </dl>
                    <button
                      className="button-gold full-width"
                      disabled={wallet.busy || pending || (walletConnected && (!circle || !action || (!member && !expired)))}
                      onClick={() => {
                        if (!walletConnected) onWallet();
                        else if (action) { onNotify('Review the Stellar Testnet transaction in Varial.'); void wallet.act(action, action === 'contribute' ? circle!.round : undefined); }
                      }}
                    >
                      {actionLabel}<ArrowUpRight size={17} />
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}

          {tab === 'My circles' && (
            <section className="app-circle-section">
              <div className="app-section-title"><div><h2>Deployed circle</h2><p>One circle in your workspace</p></div></div>
              <div className="circle-list-card"><span className="circle-list-icon"><Users size={22} /></span><div><h3>The Lagos Collective</h3><p>{amount} USDC per round · {members.length} members</p></div><strong>Round {Math.min((circle?.round || 0) + 1, members.length || 1)} / {members.length || 3}</strong><button onClick={() => setTab('Overview')}>View <ChevronRight size={15} /></button></div>
            </section>
          )}

          {tab === 'Activity' && (
            <section className="activity-table">
              {wallet.transactions.length === 0 && <div className="activity-row"><span className="activity-kind"><Clock3 size={16} /></span><div><strong>No wallet transactions in this session</strong><small>Wallet transaction attempts will appear here.</small></div></div>}
              {wallet.transactions.map(transaction => <div className="activity-row" key={transaction.hash}><span className="activity-kind">{transaction.status === 'SUCCESS' ? <Check size={16} /> : <Clock3 size={16} />}</span><div><strong>{transaction.method} · {transaction.status}</strong><small><a href={`https://stellar.expert/explorer/testnet/tx/${transaction.hash}`} target="_blank" rel="noreferrer">{short(transaction.hash)}</a></small></div>{transaction.status === 'PENDING' && <button disabled={wallet.busy} onClick={() => void wallet.recheck(transaction)}>Check status</button>}</div>)}
            </section>
          )}
        </div>
      </main>
      {children}
    </div>
  );
}

function Modal({ kind, wallet, onClose, onConnect, onReview }: { kind: 'wallet' | 'create'; wallet: WalletSession; onClose: () => void; onConnect: () => void; onReview: () => void }) {
  const walletConnected = Boolean(wallet.address);
  if (kind === 'wallet') {
    return (
      <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
        <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" onMouseDown={(event) => event.stopPropagation()}>
          <button className="modal-close" aria-label="Close dialog" onClick={onClose}><X size={20} /></button>
          <span className="modal-icon"><Wallet size={24} /></span>
          <h2 id="modal-title">{walletConnected ? 'Varial connected' : 'Connect your wallet'}</h2>
          <p>{wallet.error || (walletConnected ? `${wallet.address} · Stellar Testnet. Each transaction requires your approval in Varial.` : 'Connect the Varial browser extension on Stellar Testnet. Your private keys stay in your wallet.')}</p>
          <button className="button-gold full-width" disabled={wallet.busy} onClick={onConnect}>{wallet.busy ? 'Waiting for wallet…' : walletConnected ? 'Disconnect from this app' : 'Connect Varial'}<ArrowRight size={17} /></button>
        </section>
      </div>
    );
  }
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" onMouseDown={(event) => event.stopPropagation()}>
        <button className="modal-close" aria-label="Close dialog" onClick={onClose}><X size={20} /></button>
        <span className="modal-icon"><Users size={24} /></span>
        <h2 id="modal-title">Create a savings circle</h2>
        <form onSubmit={(event) => { event.preventDefault(); onReview(); onClose(); }}>
          <label>Circle name<input required placeholder="e.g. Weekend Savers" /></label>
          <div className="form-grid"><label>Members<input required type="number" min="2" max="12" defaultValue="3" /></label><label>Contribution (USDC)<input required type="number" min="1" step="0.01" defaultValue="50" /></label></div>
          <label>Frequency<select defaultValue="Monthly"><option>Weekly</option><option>Monthly</option></select></label>
          <div className="review-box"><span>Estimated round pot</span><strong>150 USDC</strong></div>
          <button className="button-gold full-width" type="submit">Review circle <ArrowRight size={17} /></button>
        </form>
      </section>
    </div>
  );
}
