import React from 'react';
import { useStore } from './store.jsx';
import { useNav } from './nav.js';
import { Btn, Icon, Empty, useUi } from './ui.jsx';
import { money } from './util.js';
import { SITE_URL } from './config.js';
import * as F from './friends.js';

const { useState, useEffect, useCallback } = React;

/** Friends and requests, reloaded on demand. */
function useFriends() {
  const [state, setState] = useState({ status: 'loading', list: [], error: '' });
  const load = useCallback(async () => {
    try { setState({ status: 'ready', list: await F.myFriends(), error: '' }); }
    catch (e) { setState({ status: e.notReady ? 'notready' : 'error', list: [], error: e.message }); }
  }, []);
  useEffect(() => {
    load();
    // pick up new requests when you come back to MUSE, and every 30 seconds while it's open
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    const t = setInterval(onShow, 30000);
    return () => { document.removeEventListener('visibilitychange', onShow); window.removeEventListener('focus', onShow); clearInterval(t); };
  }, [load]);
  return { ...state, reload: load };
}

function NotReady() {
  return <p className="banner" role="status">Friends needs a one-time database update. Run <strong>supabase-friends.sql</strong> in the Supabase SQL Editor, then reopen MUSE.</p>;
}

function Avatar({ f, size = 'md' }) {
  const name = F.friendName(f).replace(/^@/, '');
  return <span className={`friend-av ${size}`} aria-hidden="true">{name.charAt(0).toUpperCase() || '?'}</span>;
}

export function FriendPic({ path, url, alt = '' }) {
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true; setFailed(false); setSrc(null);
    if (path) F.friendPhotoUrl(path).then((u) => live && (u ? setSrc(u) : url ? setSrc(url) : setFailed(true)));
    else if (url) setSrc(url);
    return () => { live = false; };
  }, [path, url]);
  if (!src || failed) return <div className="img-ph" aria-hidden="true"><Icon name="image" size={22} /></div>;
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />;
}

// ---------- Gifts page card ----------
export function FriendsCard() {
  const { go } = useNav();
  const { status, list } = useFriends();
  const friends = list.filter((f) => f.status === 'accepted');
  const incoming = list.filter((f) => f.status === 'pending' && f.incoming).length;
  return (
    <button type="button" className="friends-card" onClick={() => go('friends')}>
      <span className="friends-card-avs" aria-hidden="true">
        {friends.slice(0, 3).map((f) => <Avatar key={f.friend_id} f={f} size="sm" />)}
        {friends.length === 0 && <span className="friend-av sm"><Icon name="person" size={16} /></span>}
      </span>
      <span className="friends-card-text">
        <span className="eyebrow">Friends</span>
        <span className="friends-card-title">{status !== 'ready' || friends.length === 0 ? 'Share wishlists with friends' : `${friends.length} friend${friends.length === 1 ? '' : 's'}`}</span>
        <span className="muted">{incoming ? `${incoming} new request${incoming === 1 ? '' : 's'}` : 'See their wishlists and secretly check off gifts'}</span>
      </span>
      {incoming > 0 && <span className="friends-badge num" aria-label={`${incoming} new requests`}>{incoming}</span>}
      <Icon name="arrow" size={18} />
    </button>
  );
}

// ---------- Friends page ----------
export function FriendsView() {
  const { status, list, error, reload } = useFriends();
  const { go } = useNav();
  const { toast, confirm } = useUi();
  const [me, setMe] = useState(null);
  useEffect(() => { F.loadSharing().then(setMe).catch(() => setMe({ username: '', shared: new Set(), failed: true })); }, []);
  const friends = list.filter((f) => f.status === 'accepted');
  const incoming = list.filter((f) => f.status === 'pending' && f.incoming);
  const outgoing = list.filter((f) => f.status === 'pending' && !f.incoming);

  async function act(fn, msg) { try { await fn(); if (msg) toast(msg); reload(); } catch (e) { toast(e.message); } }

  return (
    <>
      <section className="section" aria-labelledby="friends-h">
        <button type="button" className="link-btn back-link" onClick={() => go('gifts')}><Icon name="back" size={16} /> Gifts</button>
        <div className="section-head">
          <div><p className="eyebrow">Friends</p><h1 className="page-title" id="friends-h">Friends</h1>
            <p className="lede">Share the wishlists you choose. Friends can secretly check off what they’re getting you, and you’ll never see it.</p></div>
        </div>
        {status === 'notready' && <NotReady />}
        {status === 'error' && <p className="error" role="alert">{error} <button type="button" className="link-btn" onClick={reload}>Try again</button></p>}
      </section>

      {status === 'ready' && me && (
        <>
          <UsernameCard me={me} setMe={setMe} />
          {me.username && <AddFriend list={list} onSent={reload} />}

          {incoming.length > 0 && (
            <section className="section" aria-labelledby="req-h">
              <h2 className="sub-title" id="req-h">Friend requests</h2>
              <ul className="friend-list">
                {incoming.map((f) => (
                  <li key={f.friendship_id} className="friend-row">
                    <Avatar f={f} /><span className="friend-row-text"><strong>{F.friendName(f)}</strong>{f.username && <span className="muted">@{f.username}</span>}</span>
                    <span className="friend-row-actions">
                      <Btn size="sm" onClick={() => act(() => F.acceptRequest(f.friendship_id), `You and ${F.friendName(f)} are friends`)}>Accept</Btn>
                      <Btn size="sm" variant="ghost" onClick={() => act(() => F.removeFriendship(f.friendship_id))}>Decline</Btn>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="section" aria-labelledby="fl-h">
            <h2 className="sub-title" id="fl-h">Your friends <span className="count num">{friends.length}</span></h2>
            {friends.length === 0
              ? <p className="muted">No friends yet. Add someone by their MUSE username, or send them yours.</p>
              : <ul className="friend-list">{friends.map((f) => (
                <li key={f.friendship_id}>
                  <button type="button" className="friend-row tappable" onClick={() => go('f-' + f.friend_id)}>
                    <Avatar f={f} /><span className="friend-row-text"><strong>{F.friendName(f)}</strong>{f.username && <span className="muted">@{f.username}</span>}</span>
                    <span className="link-btn">Wishlist</span><Icon name="arrow" size={18} />
                  </button>
                </li>
              ))}</ul>}
            {outgoing.length > 0 && (
              <>
                <h3 className="eyebrow sent-h">Waiting for them to accept</h3>
                <ul className="friend-list">{outgoing.map((f) => (
                  <li key={f.friendship_id} className="friend-row">
                    <Avatar f={f} /><span className="friend-row-text"><strong>{F.friendName(f)}</strong>{f.username && <span className="muted">@{f.username}</span>}</span>
                    <Btn size="sm" variant="ghost" onClick={async () => { if (await confirm({ title: 'Cancel this request?', confirmLabel: 'Cancel request' })) act(() => F.removeFriendship(f.friendship_id)); }}>Cancel</Btn>
                  </li>
                ))}</ul>
              </>
            )}
          </section>

          <SharingCard me={me} setMe={setMe} />
          <MyClaims onChange={reload} />
        </>
      )}
    </>
  );
}

function UsernameCard({ me, setMe }) {
  const { toast } = useUi();
  const [editing, setEditing] = useState(!me.username);
  const [val, setVal] = useState(me.username);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try { const u = await F.setUsername(val); setMe({ ...me, username: u }); setEditing(false); toast('Username saved'); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  }
  async function share() {
    const text = `Add me as a friend on MUSE! My username is @${me.username}`;
    try {
      if (navigator.share) await navigator.share({ title: 'MUSE', text, url: SITE_URL });
      else { await navigator.clipboard.writeText(`${text} ${SITE_URL}`); toast('Copied. Paste it to a friend'); }
    } catch { /* closed the share sheet */ }
  }
  return (
    <section className="section w-card username-card" aria-labelledby="un-h">
      <h2 className="sub-title" id="un-h">{me.username && !editing ? 'Your username' : 'Pick a username'}</h2>
      {editing ? (
        <form className="place-row" onSubmit={save}>
          <span className="at-input"><span aria-hidden="true">@</span><input className="input" value={val} onChange={(e) => { setErr(''); setVal(e.target.value.toLowerCase()); }} placeholder="dani.c" aria-label="Username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={21} /></span>
          <Btn type="submit" disabled={busy || !val.trim()}>{busy ? 'Saving…' : 'Save'}</Btn>
          {me.username && <Btn variant="ghost" onClick={() => { setEditing(false); setVal(me.username); }}>Cancel</Btn>}
        </form>
      ) : (
        <div className="username-show">
          <span className="username-big">@{me.username}</span>
          <Btn size="sm" onClick={share} icon="link">Invite a friend</Btn>
          <Btn size="sm" variant="ghost" onClick={() => setEditing(true)}>Change</Btn>
        </div>
      )}
      {err ? <p className="error" role="alert">{err}</p> : <p className="hint">{me.username ? 'Friends add you with this. Your email is never shown to anyone.' : 'Friends find you by username, never by email. 3–20 letters, numbers, dots or underscores.'}</p>}
    </section>
  );
}

function AddFriend({ list, onSent }) {
  const { toast } = useUi();
  const [q, setQ] = useState('');
  const [found, setFound] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function find(e) {
    e.preventDefault(); if (!q.trim()) return;
    setBusy(true); setErr('');
    try { setFound(await F.findProfile(q)); } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  const existing = found && list.find((f) => f.friend_id === found.id);
  async function send() {
    setBusy(true);
    try { await F.sendRequest(found.id); toast(`Request sent to ${F.friendName(found)}`); setFound(undefined); setQ(''); onSent(); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  }
  return (
    <section className="section" aria-labelledby="add-h">
      <h2 className="sub-title" id="add-h">Add a friend</h2>
      <form className="place-row" onSubmit={find}>
        <span className="at-input"><span aria-hidden="true">@</span><input className="input" value={q} onChange={(e) => { setQ(e.target.value); setFound(undefined); setErr(''); }} placeholder="Their username" aria-label="Friend's username" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></span>
        <Btn type="submit" variant="secondary" disabled={busy || !q.trim()}>{busy && found === undefined ? 'Looking…' : 'Find'}</Btn>
      </form>
      {err && <p className="error" role="alert">{err}</p>}
      {found === null && <p className="muted">No one has that username. Check the spelling, it has to match exactly.</p>}
      {found && (
        <div className="friend-row found">
          <Avatar f={found} /><span className="friend-row-text"><strong>{F.friendName(found)}</strong><span className="muted">@{found.username}</span></span>
          {existing ? <span className="muted">{existing.status === 'accepted' ? 'Already friends' : existing.incoming ? 'Sent you a request. Accept it above' : 'Request sent'}</span>
            : <Btn size="sm" onClick={send} disabled={busy}>Send request</Btn>}
        </div>
      )}
    </section>
  );
}

function SharingCard({ me, setMe }) {
  const { categories } = useStore();
  const { toast } = useUi();
  const lists = [['clothing', 'Clothes wishlist'], ['makeup', 'Makeup wishlist'], ...categories.map((c) => [c.id, `${c.icon ? c.icon + ' ' : ''}${c.name}`])];
  async function toggle(list, on) {
    const next = new Set(me.shared); if (on) next.add(list); else next.delete(list);
    setMe({ ...me, shared: next });
    try { await F.setShared(list, on); }
    catch (e) { toast(e.message); setMe((m) => ({ ...m, shared: me.shared })); }
  }
  return (
    <section className="section" aria-labelledby="share-h">
      <h2 className="sub-title" id="share-h">What friends can see</h2>
      <div className="settings-list">
        {lists.map(([id, name]) => {
          const on = me.shared.has(id);
          return (
            <label key={id} className="settings-row toggle-row" htmlFor={'share-' + id}>
              <span className="settings-row-icon" aria-hidden="true"><Icon name={on ? 'person' : 'lock'} size={20} /></span>
              <span className="settings-row-text"><span className="settings-row-title">{name}</span><span className="muted">{on ? 'Shared with friends' : 'Private'}</span></span>
              <input id={'share-' + id} type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => toggle(id, e.target.checked)} />
            </label>
          );
        })}
      </div>
      <p className="hint">Friends see each item’s photo, name, brand, price, size, color and link, but never your notes. Things you’ve ordered or bought are hidden automatically. Your gift ideas, wardrobe, packages and data always stay private.</p>
    </section>
  );
}

function MyClaims({ onChange }) {
  const { go } = useNav();
  const { toast } = useUi();
  const [list, setList] = useState(null);
  const load = useCallback(() => F.myClaims().then(setList).catch(() => setList([])), []);
  useEffect(() => { load(); }, [load, onChange]);
  if (!list || list.length === 0) return null;
  return (
    <section className="section" aria-labelledby="claims-h">
      <h2 className="sub-title" id="claims-h">Gifts you’re getting <span className="count num">{list.length}</span></h2>
      <ul className="claim-list">
        {list.map((c) => (
          <li key={c.product_id} className={`claim-row ${c.still_wanted ? '' : 'gone'}`}>
            <span className="claim-pic"><FriendPic path={c.still_wanted ? c.image_path : null} url={c.image_url} /></span>
            <span className="friend-row-text">
              <strong>{c.name}</strong>
              <span className="muted">For <button type="button" className="link-btn" onClick={() => go('f-' + c.friend_id)}>{c.friend_name}</button>{c.price != null ? ` · ${money(Number(c.price))}` : ''}{c.still_wanted ? '' : ' · no longer on their list'}</span>
            </span>
            <span className="friend-row-actions">
              {c.url && /^https?:\/\//.test(c.url) && <a className="btn btn-secondary btn-sm" href={c.url} target="_blank" rel="noopener noreferrer">Shop</a>}
              <Btn size="sm" variant="ghost" onClick={async () => { try { await F.unclaim(c.product_id); toast('Unchecked'); load(); } catch (e) { toast(e.message); } }}>Undo</Btn>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- One friend's wishlists ----------
export function FriendView({ id }) {
  const { go } = useNav();
  const { toast, confirm, celebrate } = useUi();
  const { status, list } = useFriends();
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const friend = list.find((f) => f.friend_id === id && f.status === 'accepted');
  const load = useCallback(() => F.friendWishlist(id).then(setItems).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  const name = friend ? F.friendName(friend) : 'Friend';

  async function toggle(item) {
    setBusy(item.id);
    try {
      if (item.claim === 'me') { await F.unclaim(item.id); toast('Unchecked'); }
      else { await F.claim(item.id); celebrate('Checked off!', `${name} won’t see this`); }
    } catch (e) { toast(e.message); }
    await load(); setBusy('');
  }
  async function unfriend() {
    if (!friend) return;
    if (await confirm({ title: `Remove ${name} as a friend?`, danger: true, confirmLabel: 'Remove friend', body: 'You’ll stop seeing each other’s wishlists. Gifts you checked off for them are kept for if you become friends again.' })) {
      try { await F.removeFriendship(friend.friendship_id); go('friends'); } catch (e) { toast(e.message); }
    }
  }

  const groups = [];
  (items || []).forEach((it) => { let g = groups.find((x) => x.list === it.list); if (!g) groups.push(g = { list: it.list, name: it.list_name, items: [] }); g.items.push(it); });

  return (
    <section className="section" aria-labelledby="fw-h">
      <button type="button" className="link-btn back-link" onClick={() => go('friends')}><Icon name="back" size={16} /> Friends</button>
      <div className="friend-head">
        {friend && <Avatar f={friend} size="lg" />}
        <div><p className="eyebrow handle">{friend?.username ? '@' + friend.username : 'Wishlist'}</p><h1 className="page-title" id="fw-h">{name}’s wishlist</h1></div>
      </div>
      <p className="secret-note"><Icon name="lock" size={16} /> {name} can’t see what you check off. Other friends see it’s taken, so nobody doubles up.</p>
      {status === 'notready' && <NotReady />}
      {err && <p className="error" role="alert">{err}</p>}
      {items === null && !err && <p className="muted">Loading…</p>}
      {items && items.length === 0 && <Empty title="Nothing shared yet" body={`${name} hasn’t shared any wishlists with friends yet, or everything on them is already bought.`} />}
      {groups.map((g) => (
        <div key={g.list} className="fw-group">
          <h2 className="sub-title">{g.name} <span className="count num">{g.items.length}</span></h2>
          <div className="fw-grid">
            {g.items.map((it) => {
              const details = [it.brand, it.size && `Size ${it.size}`, it.shade_name || it.color].filter(Boolean).join(' · ');
              return (
                <article key={it.id} className={`fw-item ${it.claim ? 'taken' : ''} ${it.claim === 'me' ? 'mine' : ''}`}>
                  <div className="fw-pic"><FriendPic path={it.image_path} url={it.image_url} alt="" />{it.priority === 'high' && <span className="fw-top">Top pick</span>}</div>
                  <div className="fw-body">
                    <h3 className="fw-name">{it.name}</h3>
                    {details && <p className="muted fw-details">{details}</p>}
                    <p className="fw-price num">{it.price != null ? money(Number(it.price)) : ''}{it.store ? <span className="muted"> · {it.store}</span> : null}</p>
                  </div>
                  <div className="fw-actions">
                    {it.claim === 'other'
                      ? <span className="fw-taken"><Icon name="check" size={16} /> {it.claimed_by ? `${it.claimed_by} is getting this` : 'Someone’s getting this'}</span>
                      : <Btn size="sm" variant={it.claim === 'me' ? 'secondary' : 'primary'} icon={it.claim === 'me' ? 'check' : undefined} disabled={busy === it.id} onClick={() => toggle(it)}>
                          {it.claim === 'me' ? 'You’re getting this' : 'I’ll get this'}</Btn>}
                    {it.url && /^https?:\/\//.test(it.url) && <a className="link-btn" href={it.url} target="_blank" rel="noopener noreferrer">View in store</a>}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ))}
      {friend && <p className="unfriend"><button type="button" className="link-btn danger-text" onClick={unfriend}>Remove {name} as a friend</button></p>}
    </section>
  );
}
