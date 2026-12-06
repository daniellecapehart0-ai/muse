import React from 'react';
import { supabase } from './supabase.js';
import { useNav } from './nav.js';
import { Btn, Icon } from './ui.jsx';
import { isIOS, isInstalled } from './push.js';

const { useState, useEffect, useRef } = React;

// How someone uses MUSE, saved on their account: 'maker' (makes wishlists) or 'viewer' (mainly sees friends' lists).
// New accounts start with muse_onboarding: 'pending', so the welcome shows once, on whatever device they open first.

let current = { mode: null, pending: false, loaded: false };
const subs = new Set();
const publish = (next) => { current = { ...current, ...next, loaded: true }; subs.forEach((f) => f(current)); };

function fromUser(user) {
  const m = user?.user_metadata || {};
  let done = false;
  try { done = localStorage.getItem('muse-onboarded-' + user?.id) === '1'; } catch { /* optional */ }
  return { mode: m.muse_mode || null, pending: m.muse_onboarding === 'pending' && !done };
}

export function useMuseMode() {
  const [s, setS] = useState(current);
  useEffect(() => {
    subs.add(setS);
    if (!current.loaded) supabase.auth.getSession().then(({ data }) => publish(fromUser(data.session?.user)));
    return () => { subs.delete(setS); };
  }, []);
  return s;
}

/** Saves the choice and marks the welcome as done (on this device right away, on the account when online). */
export async function finishOnboarding(mode) {
  publish({ mode, pending: false });
  const { data } = await supabase.auth.getSession();
  try { localStorage.setItem('muse-onboarded-' + data.session?.user?.id, '1'); } catch { /* optional */ }
  await supabase.auth.updateUser({ data: { muse_mode: mode, muse_onboarding: 'done' } }).catch(() => {});
}

/** Opens the welcome again from Settings: 'choose', 'maker' (the tour) or 'viewer' (the overview). */
export const openTour = (start = 'maker') => window.dispatchEvent(new CustomEvent('muse-tour', { detail: start }));

// ---------- what's in MUSE ----------
const FEATURES = [
  { icon: 'heart', title: 'Wishlists', line: 'Save clothes and makeup you want, with photos, prices, sizes and shades.',
    tips: ['Tap the big + button, then Clothing wish or Makeup.', 'Paste a link from almost any shop and MUSE fills in the name, photo and price for you.', 'Prices you update get a “price drop” tag when they go down.', 'Press and hold an item for quick actions. Mark it bought for a little celebration.'] },
  { icon: 'folder', title: 'Collections', line: 'Make a list for anything else: home decor, books, tech, a dream trip.',
    tips: ['On Home, tap “+ Collection” next to Clothes and Makeup.', 'Give it a name and an emoji, then add items the same way.'] },
  { icon: 'grid', title: 'Future Closet & routines', line: 'Plan outfits and makeup routines from things on your wishlist.',
    tips: ['Find them under Organize.', 'Put wishlist pieces together into an outfit, or makeup into step-by-step routines.'] },
  { icon: 'hanger', title: 'Wardrobe', line: 'Your real closet, with outfit ideas that match the weather.',
    tips: ['Add the clothes you own in Wardrobe › Closet, then build outfits from them.', '“Today” suggests what to wear from your local forecast and your plans.', 'Plan the next two weeks, log what you wore, and pin outfit inspiration to your Style board.', 'Send Claude photos of your clothes and it cleans them up and fills everything in for you.'] },
  { icon: 'gift', title: 'Gifts', line: 'Gift ideas for the people you love, sorted by birthday and holiday.',
    tips: ['Make a Gift Profile for each person, with their sizes and likes.', 'Make holiday lists like Christmas and add ideas, or items from your own wishlist.', 'Lists move to Archived Lists in Settings once their date passes.'] },
  { icon: 'person', title: 'Friends', line: 'Share wishlists with friends, and secretly check off gifts for them.',
    tips: ['Pick a username in Gifts › Friends and add friends by theirs.', 'Choose which wishlists friends can see. Everything starts private.', 'On a friend’s list, tap “I’ll get this.” They never find out, and nobody doubles up.'] },
  { icon: 'box', title: 'Packages', line: 'Track what’s on its way and get a reminder before it arrives.',
    tips: ['Tap + › Package, or “Track a package” on any item.', 'Write your own reminder message for the day before or the morning of.', 'Turn on notifications in Settings. On iPhone, add MUSE to your Home Screen first.'] },
  { icon: 'list', title: 'Your Data & themes', line: 'See your spending, top brands and usual sizes, and make MUSE yours.',
    tips: ['Your Data is on Home: average price, money spent, days until the next gift event.', 'Pick from 9 color themes in Settings.', 'Back up everything to a file anytime.'] },
];

// ---------- the welcome ----------
export function Onboarding() {
  const { pending } = useMuseMode();
  const [view, setView] = useState(null); // 'choose' | 'maker' | 'viewer'
  useEffect(() => { if (pending) setView((v) => v || 'choose'); }, [pending]);
  useEffect(() => {
    const h = (e) => setView(e.detail || 'maker');
    window.addEventListener('muse-tour', h);
    return () => window.removeEventListener('muse-tour', h);
  }, []);
  useEffect(() => {
    if (!view) return;
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [view]);
  if (!view) return null;
  const close = () => setView(null);
  return (
    <div className="onb" role="dialog" aria-modal="true" aria-label="Welcome to MUSE">
      {view === 'choose' && <Choose onPick={(m) => setView(m)} />}
      {view === 'maker' && <MakerTour onDone={close} onBack={pending ? () => setView('choose') : null} />}
      {view === 'viewer' && <ViewerOverview onDone={close} onMaker={() => setView('maker')} />}
    </div>
  );
}

function name() { try { return (localStorage.getItem('muse-name') || '').trim(); } catch { return ''; } }

function Choose({ onPick }) {
  const first = useRef(null);
  useEffect(() => { first.current?.focus(); }, []);
  return (
    <div className="onb-card onb-choose">
      <p className="eyebrow">Welcome to MUSE{name() ? `, ${name()}` : ''}</p>
      <h1 className="onb-title">How will you use MUSE?</h1>
      <p className="lede">You can change this anytime in Settings.</p>
      <div className="onb-options">
        <button ref={first} type="button" className="onb-option" onClick={() => onPick('maker')}>
          <span className="onb-option-icon" aria-hidden="true"><Icon name="heart" size={26} /></span>
          <span className="onb-option-text"><strong>I’m making wishlists</strong><span>Save things I want, plan outfits, track gifts and more.</span></span>
          <Icon name="arrow" size={18} />
        </button>
        <button type="button" className="onb-option" onClick={() => onPick('viewer')}>
          <span className="onb-option-icon" aria-hidden="true"><Icon name="gift" size={26} /></span>
          <span className="onb-option-text"><strong>I’m here to see a friend’s wishlist</strong><span>Find what they want and secretly check off gifts.</span></span>
          <Icon name="arrow" size={18} />
        </button>
      </div>
    </div>
  );
}

function MakerTour({ onDone, onBack }) {
  const { go, open } = useNav();
  const [i, setI] = useState(0);
  const steps = FEATURES.length + 2; // welcome + features + finish
  const at = i === 0 ? 'start' : i === steps - 1 ? 'end' : 'feature';
  const f = FEATURES[i - 1];
  const head = useRef(null);
  useEffect(() => { head.current?.focus(); }, [i]);
  async function finish(next) { await finishOnboarding('maker'); onDone(); next && next(); }
  const showHomeTip = isIOS() && !isInstalled();
  return (
    <div className="onb-card">
      <div className="onb-top">
        <span className="onb-count num" aria-live="polite">{i + 1} of {steps}</span>
        <button type="button" className="link-btn" onClick={() => finish()}>Skip tour</button>
      </div>
      <div className="onb-body" key={i}>
        {at === 'start' && (
          <>
            <span className="onb-hero" aria-hidden="true"><Icon name="heart" size={40} /></span>
            <h1 className="onb-title" tabIndex={-1} ref={head}>Let’s get you set up{name() ? `, ${name()}` : ''}</h1>
            <p className="lede">Here’s everything MUSE can do, one thing at a time. It takes about a minute.</p>
            <ul className="onb-mini">{FEATURES.map((x) => <li key={x.title}><Icon name={x.icon} size={18} /> {x.title}</li>)}</ul>
          </>
        )}
        {at === 'feature' && (
          <>
            <span className="onb-hero" aria-hidden="true"><Icon name={f.icon} size={40} /></span>
            <h1 className="onb-title" tabIndex={-1} ref={head}>{f.title}</h1>
            <p className="lede">{f.line}</p>
            <ol className="onb-tips">{f.tips.map((t) => <li key={t}>{t}</li>)}</ol>
          </>
        )}
        {at === 'end' && (
          <>
            <span className="onb-hero" aria-hidden="true"><Icon name="check" size={40} /></span>
            <h1 className="onb-title" tabIndex={-1} ref={head}>You’re all set</h1>
            <p className="lede">Start with whatever you’re most excited about. You can replay this tour anytime in Settings.</p>
            {showHomeTip && <p className="onb-tip-box"><strong>Tip:</strong> in Safari, tap Share › Add to Home Screen. MUSE opens full-screen like an app and can send package reminders.</p>}
            <div className="onb-actions-col">
              <Btn icon="plus" onClick={() => finish(() => open({ type: 'product-edit', kind: 'clothing' }))}>Add my first wish</Btn>
              <Btn variant="secondary" onClick={() => finish(() => go('friends'))}>Pick my username &amp; add friends</Btn>
              <Btn variant="secondary" onClick={() => finish(() => go('wardrobe'))}>Set up my Wardrobe</Btn>
              <Btn variant="ghost" onClick={() => finish(() => go('home'))}>Explore on my own</Btn>
            </div>
          </>
        )}
      </div>
      {at !== 'end' && (
        <div className="onb-nav">
          <div className="onb-dots" aria-hidden="true">{Array.from({ length: steps }, (_, k) => <span key={k} className={k === i ? 'on' : ''} />)}</div>
          <div className="onb-buttons">
            {(i > 0 || onBack) && <Btn variant="ghost" onClick={() => (i > 0 ? setI(i - 1) : onBack())}>Back</Btn>}
            <Btn onClick={() => setI(i + 1)}>{i === 0 ? 'Show me' : 'Next'}</Btn>
          </div>
        </div>
      )}
    </div>
  );
}

function ViewerOverview({ onDone, onMaker }) {
  const { go } = useNav();
  const head = useRef(null);
  useEffect(() => { head.current?.focus(); }, []);
  async function friends() { await finishOnboarding('viewer'); onDone(); go('friends'); }
  return (
    <div className="onb-card onb-viewer">
      <div className="onb-body">
        <span className="onb-hero" aria-hidden="true"><Icon name="gift" size={40} /></span>
        <h1 className="onb-title" tabIndex={-1} ref={head}>Perfect for gift shopping</h1>
        <p className="lede">Add your friend by their username to see the wishlists they share. Tap “I’ll get this” on anything you plan to buy. They’ll never see it, and their other friends will know it’s taken.</p>
        <Btn onClick={friends}>Find my friend</Btn>

        <h2 className="sub-title onb-missing">Here’s what you’re missing out on</h2>
        <p className="muted">All free, whenever you want to make your own wishlists.</p>
        <ul className="onb-features">
          {FEATURES.map((f) => (
            <li key={f.title}><span className="onb-f-icon" aria-hidden="true"><Icon name={f.icon} size={20} /></span><span><strong>{f.title}</strong><span className="muted">{f.line}</span></span></li>
          ))}
        </ul>
        <div className="onb-actions-col">
          <Btn variant="secondary" onClick={onMaker}>I want to make wishlists too</Btn>
          <Btn variant="ghost" onClick={friends}>Just friends’ wishlists for now</Btn>
        </div>
      </div>
    </div>
  );
}

/** Home banner for people who mostly view friends' lists. */
export function ViewerHome() {
  const { mode } = useMuseMode();
  const { go } = useNav();
  if (mode !== 'viewer') return null;
  return (
    <div className="viewer-home">
      <p className="eyebrow">Gift shopping</p>
      <p className="viewer-home-title">See what your friends are wishing for</p>
      <div className="row-actions">
        <Btn onClick={() => go('friends')} icon="person">Friends’ wishlists</Btn>
        <Btn variant="ghost" onClick={() => openTour('viewer')}>What else can MUSE do?</Btn>
      </div>
    </div>
  );
}
