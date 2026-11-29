import React from 'react';
import { useStore } from './store.jsx';
import { useNav } from './nav.js';
import { Btn, IconBtn, Icon, Field, Img, ImageInput, Modal, Empty, useUi, useDirty, useGuardedClose } from './ui.jsx';
import { CLOSET_CATEGORIES, WARDROBE_SEASONS, WARMTH } from './model.js';
import { matches, todayKey, fmtDate } from './util.js';
import { getPlace, setPlace, searchPlaces, getForecast, describe, weatherNote } from './weather.js';
import { rankLooks, addDays, lookRange, daysBetween } from './wardrobe-match.js';
import { needsUpdate } from './db.js';

const { useState, useEffect, useMemo } = React;

export const OCCASIONS = ['casual', 'work', 'school', 'date night', 'going out', 'dressy', 'church', 'workout', 'travel', 'lounging'];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const catLabel = (c) => (CLOSET_CATEGORIES.find((x) => x[0] === c) || [c, 'Other'])[1];
const splitTags = (s) => s.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
const s = (n) => (n === 1 ? '' : 's');

/** "Today", "Tomorrow", "Wed, Dec 2" */
export function dayName(key) {
  const diff = daysBetween(todayKey(), key);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return new Date(key + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

// ---------- weather ----------
export function useForecast() {
  const [place, setP] = useState(getPlace);
  const [days, setDays] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const h = () => setP(getPlace());
    window.addEventListener('muse-weather-place', h);
    return () => window.removeEventListener('muse-weather-place', h);
  }, []);
  useEffect(() => {
    let live = true; setErr('');
    if (!place) { setDays(null); return; }
    getForecast(place).then((d) => live && setDays(d)).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [place]);
  return { place, days, err };
}

export function WeatherChip({ w, compact }) {
  if (!w) return null;
  const d = describe(w);
  return <span className="wx-chip num" title={d.text}><span aria-hidden="true">{d.icon}</span> {w.hi}°{compact ? '' : <span className="wx-lo"> / {w.lo}°</span>}{!compact && <span className="wx-text"> · {d.text}</span>}</span>;
}

export function PlacePicker({ onDone, inline }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function find(e) {
    e.preventDefault(); if (!q.trim()) return;
    setBusy(true); setErr('');
    try { const r = await searchPlaces(q); setList(r); if (!r.length) setErr('No places found. Try just the city name.'); } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  return (
    <div className={inline ? 'place-picker inline' : 'place-picker'}>
      <form className="place-row" onSubmit={find}>
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Your city, e.g. Seattle" aria-label="City for weather" />
        <Btn type="submit" variant="secondary" disabled={busy}>{busy ? 'Looking…' : 'Find'}</Btn>
      </form>
      {err && <p className="error" role="alert">{err}</p>}
      {list?.length > 0 && (
        <ul className="place-list">
          {list.map((p) => <li key={`${p.lat},${p.lon}`}><button type="button" className="place-opt" onClick={() => { setPlace(p); onDone && onDone(); }}><strong>{p.name}</strong>{p.region && <span className="muted"> · {p.region}</span>}</button></li>)}
        </ul>
      )}
    </div>
  );
}

// ---------- pictures ----------
export function PieceImg({ item }) {
  return <div className="piece-pic"><Img imageId={item?.imageId} alt="" fallback={<Icon name="shirt" size={24} />} /></div>;
}

/** An outfit shown as a little flat lay of its pieces (or the photo of you wearing it). */
export function LookBoard({ look, size = 'md', preferPhoto = true }) {
  const { closetById } = useStore();
  if (preferPhoto && look.coverImageId) return <div className={`look-board photo ${size}`}><Img imageId={look.coverImageId} alt="" /></div>;
  const pieces = look.itemIds.map((id) => closetById[id]).filter(Boolean).slice(0, 4);
  if (!pieces.length) return <div className={`look-board ${size} n0`}><Icon name="shirt" size={26} /></div>;
  return <div className={`look-board ${size} n${pieces.length}`}>{pieces.map((p) => <Img key={p.id} imageId={p.imageId} alt="" fallback={<Icon name="shirt" size={20} />} />)}</div>;
}

function TagPicker({ options, value, onChange, label }) {
  const all = [...new Set([...options, ...value])];
  return (
    <div className="tag-picker" role="group" aria-label={label}>
      {all.map((o) => { const on = value.includes(o); return (
        <button key={o} type="button" className={`pill sm ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}>{cap(o)}</button>
      ); })}
    </div>
  );
}

function UpdateNeeded() {
  return <p className="banner" role="status">The Wardrobe needs a one-time database update. Run <strong>supabase-wardrobe.sql</strong> in the Supabase SQL Editor, then reopen MUSE.</p>;
}

// ---------- the section ----------
const TABS = [['wardrobe', 'Today'], ['w-closet', 'Closet'], ['w-looks', 'Outfits'], ['w-plan', 'Planner'], ['w-style', 'Style board']];
export const isWardrobe = (r) => r === 'wardrobe' || r.startsWith('w-');

export function WardrobeView({ route }) {
  const { go } = useNav();
  return (
    <>
      <nav className="subnav" aria-label="Wardrobe views">
        {TABS.map(([r, l]) => <button key={r} type="button" className={route === r ? 'on' : ''} aria-current={route === r ? 'page' : undefined} onClick={() => go(r)}>{l}</button>)}
      </nav>
      {needsUpdate('closetItems') && <UpdateNeeded />}
      {route === 'wardrobe' && <TodayView />}
      {route === 'w-closet' && <ClosetView />}
      {route === 'w-looks' && <LooksView />}
      {route === 'w-plan' && <PlannerView />}
      {route === 'w-style' && <StyleBoard />}
    </>
  );
}

// ---------- Today ----------
function LookPick({ r, date, weather, occasion, compact }) {
  const { actions, wear } = useStore();
  const { open } = useNav();
  const { toast, celebrate } = useUi();
  const w = wear.looks[r.look.id];
  async function wore() {
    if (await actions.wearLook(r.look.id, date, { weather: weatherNote(weather), occasion })) celebrate('Outfit logged!', `${r.look.name} · ${dayName(date)}`);
  }
  async function plan() { if (await actions.saveWardrobeDay({ date, lookId: r.look.id, status: 'planned', occasion, weather: weatherNote(weather) })) toast(`Planned for ${dayName(date).toLowerCase()}`); }
  return (
    <article className={`look-pick ${compact ? 'compact' : ''}`}>
      <button type="button" className="look-pick-hit" onClick={() => open({ type: 'look-edit', look: r.look })} aria-label={`Open ${r.look.name}`}>
        <LookBoard look={r.look} />
        <span className="look-pick-name">{r.look.name}{r.look.source === 'claude' && <span className="badge-claude">✨ Claude</span>}</span>
        <span className="look-pick-why">{[...r.reasons.slice(0, 2), w ? `Worn ${w.count}×` : 'Never worn yet'].join(' · ')}</span>
      </button>
      <div className="look-pick-actions">
        <Btn size="sm" onClick={wore}>{daysBetween(todayKey(), date) === 0 ? 'Wearing this' : 'Wore this'}</Btn>
        {daysBetween(todayKey(), date) > 0 && <Btn size="sm" variant="secondary" onClick={plan}>Plan it</Btn>}
      </div>
    </article>
  );
}

function TodayView() {
  const { closetItems, looks, wardrobeDays, closetById, wear } = useStore();
  const { go, open } = useNav();
  const { place, days, err } = useForecast();
  const [occasion, setOccasion] = useState('');
  const [changing, setChanging] = useState(false);
  const today = todayKey();
  const w = days?.[today];
  const planned = wardrobeDays.filter((d) => d.date === today && d.lookId && looks.some((l) => l.id === d.lookId));
  const ranked = useMemo(() => rankLooks(looks, { closetById, wear, date: today, weather: w, occasion }), [looks, closetById, wear, today, w, occasion]);
  const occs = [...new Set([...looks.flatMap((l) => l.occasions)])].sort();
  const recent = [...wardrobeDays].filter((d) => d.status === 'worn' && d.lookId).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  const byLook = Object.fromEntries(looks.map((l) => [l.id, l]));

  if (!closetItems.length && !looks.length) {
    return (
      <section className="section" aria-labelledby="w-h">
        <div className="section-head"><div><p className="eyebrow">Wardrobe</p><h1 className="page-title" id="w-h">Your digital closet</h1>
          <p className="lede">Everything you own, the outfits you love, and what to wear for the weather and the plans you have.</p></div></div>
        <ol className="w-steps">
          <li><strong>Add your clothes.</strong> Snap each piece and add it in Closet, or send Claude a batch of photos. Claude removes the backgrounds and fills in the details for you.</li>
          <li><strong>Save outfits you've worn.</strong> Build them in Outfits and tap “Wore this” whenever you wear one.</li>
          <li><strong>Pin your inspiration.</strong> Add Pinterest saves to your Style board. Claude uses them to put together new outfits from your closet.</li>
        </ol>
        <div className="row-actions">
          <Btn icon="plus" onClick={() => open({ type: 'closet-edit' })}>Add a piece</Btn>
          <Btn variant="secondary" onClick={() => open({ type: 'backup' })}>Import from Claude</Btn>
        </div>
        {!place && <div className="w-card"><h2 className="sub-title">Where are you?</h2><p className="hint">MUSE uses your local forecast to pick outfits.</p><PlacePicker /></div>}
      </section>
    );
  }

  return (
    <section className="section" aria-labelledby="w-h">
      <div className="today-head">
        <div>
          <p className="eyebrow">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1 className="page-title" id="w-h">What to wear today</h1>
        </div>
        {place && !changing && (
          <button type="button" className="wx-today" onClick={() => setChanging(true)} aria-label={`Weather for ${place.name}. Change place`}>
            {w ? <><span className="wx-big" aria-hidden="true">{describe(w).icon}</span><span><span className="wx-temp num">{w.hi}°<span className="wx-lo"> / {w.lo}°</span></span><span className="wx-sub">{describe(w).text} · {place.name}</span></span></>
              : <span className="wx-sub">{err || 'Loading weather…'}</span>}
          </button>
        )}
      </div>
      {(!place || changing) && <div className="w-card"><h2 className="sub-title">{place ? 'Change weather place' : 'Add your city for weather-smart outfits'}</h2><PlacePicker onDone={() => setChanging(false)} />{changing && <Btn variant="ghost" size="sm" onClick={() => setChanging(false)}>Cancel</Btn>}</div>}

      {planned.length > 0 && (
        <div className="w-card planned-today">
          <h2 className="sub-title">Planned for today</h2>
          <div className="pick-row">{planned.map((d) => <LookPick key={d.id} r={{ look: byLook[d.lookId], reasons: d.occasion ? [cap(d.occasion)] : [] }} date={today} weather={w} occasion={d.occasion} />)}</div>
        </div>
      )}

      <div className="pick-head">
        <h2 className="sub-title">{planned.length ? 'Or try' : 'Ideas for today'}</h2>
        {occs.length > 0 && (
          <div className="occ-row" role="group" aria-label="Occasion">
            <button type="button" className={`pill sm ${!occasion ? 'on' : ''}`} onClick={() => setOccasion('')}>Anything</button>
            {occs.map((o) => <button key={o} type="button" className={`pill sm ${occasion === o ? 'on' : ''}`} aria-pressed={occasion === o} onClick={() => setOccasion(occasion === o ? '' : o)}>{cap(o)}</button>)}
          </div>
        )}
      </div>
      {ranked.length === 0
        ? <Empty title="No outfits yet" body="Put pieces from your closet together in Outfits, or ask Claude to style some for you." action={<Btn variant="secondary" icon="plus" onClick={() => open({ type: 'look-edit' })}>New outfit</Btn>} />
        : <div className="pick-row">{ranked.slice(0, 3).map((r) => <LookPick key={r.look.id} r={r} date={today} weather={w} occasion={occasion} />)}</div>}

      <WeekStrip days={days} />

      {recent.length > 0 && (
        <>
          <div className="pick-head"><h2 className="sub-title">Recently worn</h2><button type="button" className="link-btn" onClick={() => go('w-plan')}>See all</button></div>
          <div className="recent-row">
            {recent.map((d) => <button key={d.id} type="button" className="recent" onClick={() => open({ type: 'day-edit', day: d })}><LookBoard look={byLook[d.lookId]} size="sm" /><span className="recent-date">{dayName(d.date)}</span></button>)}
          </div>
        </>
      )}
    </section>
  );
}

function WeekStrip({ days }) {
  const { wardrobeDays, looks } = useStore();
  const { open, go } = useNav();
  if (!days) return null;
  const keys = Array.from({ length: 7 }, (_, i) => addDays(todayKey(), i + 1));
  return (
    <>
      <div className="pick-head"><h2 className="sub-title">This week</h2><button type="button" className="link-btn" onClick={() => go('w-plan')}>Planner</button></div>
      <div className="week-strip">
        {keys.map((k) => {
          const plan = wardrobeDays.find((d) => d.date === k && d.lookId);
          const look = plan && looks.find((l) => l.id === plan.lookId);
          return (
            <button key={k} type="button" className={`week-day ${look ? 'has' : ''}`} onClick={() => open({ type: 'day-edit', date: k, day: plan })}>
              <span className="week-name">{new Date(k + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })}</span>
              <WeatherChip w={days[k]} compact />
              {look ? <LookBoard look={look} size="xs" /> : <span className="week-plan"><Icon name="plus" size={16} />Plan</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}

// ---------- Closet ----------
function ClosetView() {
  const { closetItems, wear } = useStore();
  const { open } = useNav();
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('new');
  const counts = Object.fromEntries(CLOSET_CATEGORIES.map(([c]) => [c, closetItems.filter((i) => i.category === c).length]));
  const list = useMemo(() => {
    const l = closetItems.filter((i) => (cat === 'all' || (cat === 'fav' ? i.favorite : i.category === cat)) && matches(q, i.name, i.itemType, i.color, i.brand, i.size, i.notes, i.styleTags, i.occasions));
    const worn = (i) => wear.items[i.id]?.count || 0;
    return l.sort(sort === 'worn' ? (a, b) => worn(b) - worn(a) : sort === 'least' ? (a, b) => worn(a) - worn(b) || a.createdAt - b.createdAt : sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.createdAt - a.createdAt);
  }, [closetItems, cat, q, sort, wear]);
  const add = () => open({ type: 'closet-edit', category: cat !== 'all' && cat !== 'fav' ? cat : undefined });
  return (
    <section className="section" aria-labelledby="closet-own-h">
      <div className="section-head">
        <div><p className="eyebrow">Wardrobe</p><h1 className="page-title" id="closet-own-h">My Closet</h1>
          <p className="lede num">{closetItems.length} piece{s(closetItems.length)} you own.</p></div>
        <Btn icon="plus" onClick={add}>Add piece</Btn>
      </div>
      {closetItems.length > 0 && (
        <>
          <div className="cat-pills" role="tablist" aria-label="Closet categories">
            <button type="button" role="tab" aria-selected={cat === 'all'} className={`pill ${cat === 'all' ? 'on' : ''}`} onClick={() => setCat('all')}>All <span className="pill-count num">{closetItems.length}</span></button>
            <button type="button" role="tab" aria-selected={cat === 'fav'} className={`pill ${cat === 'fav' ? 'on' : ''}`} onClick={() => setCat('fav')}><Icon name="heart" size={14} filled={cat === 'fav'} />Favorites</button>
            {CLOSET_CATEGORIES.filter(([c]) => counts[c]).map(([c, l]) => <button key={c} type="button" role="tab" aria-selected={cat === c} className={`pill ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{l} <span className="pill-count num">{counts[c]}</span></button>)}
          </div>
          <div className="toolbar">
            <label className="search-mini"><Icon name="search" size={16} /><input className="input" type="search" placeholder="Search your closet" aria-label="Search your closet" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            <div className="filters"><select className="input select" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="new">Newest</option><option value="worn">Most worn</option><option value="least">Least worn</option><option value="name">Name</option></select></div>
          </div>
        </>
      )}
      {closetItems.length === 0
        ? <Empty title="Your closet is empty" body="Add a photo of each piece you own, or send Claude a batch of photos to clean up and add for you." action={<div className="row-actions"><Btn variant="secondary" icon="plus" onClick={add}>Add piece</Btn><Btn variant="ghost" onClick={() => open({ type: 'backup' })}>Import from Claude</Btn></div>} />
        : list.length === 0 ? <Empty title="Nothing here" body="Try a different search or category." />
        : <div className="closet-grid">{list.map((i) => (
          <button key={i.id} type="button" className="closet-card" onClick={() => open({ type: 'closet-edit', item: i })} aria-label={`Open ${i.name}`}>
            <PieceImg item={i} />
            {i.favorite && <span className="closet-fav" aria-label="Favorite"><Icon name="heart" size={14} filled /></span>}
            <span className="closet-name">{i.name}</span>
            <span className="closet-meta">{wear.items[i.id] ? `Worn ${wear.items[i.id].count}×` : [i.color, i.itemType].filter(Boolean).join(' · ') || catLabel(i.category)}</span>
          </button>
        ))}</div>}
    </section>
  );
}

const blankItem = (category) => ({ id: null, name: '', category: category || 'top', itemType: '', color: '', brand: '', size: '', seasons: [], warmth: 3, occasions: [], styleTags: [], rainOk: true, favorite: false, notes: '', productId: null });

export function ClosetItemEditor({ item, category, onClose }) {
  const { actions, looks, wear } = useStore();
  const { open } = useNav();
  const { confirm } = useUi();
  const init = item ? { ...item, tagText: item.styleTags.join(', ') } : { ...blankItem(category), tagText: '' };
  const [d, setD] = useState(init);
  const [img, setImg] = useState({ file: null, keep: !!item?.imageId, imageId: item?.imageId });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const dirty = useDirty({ init, k: !!item?.imageId }, { init: d, k: img.keep, f: img.file?.name });
  const close = useGuardedClose(dirty, onClose);
  const set = (k) => (e) => setD({ ...d, [k]: e.target.value });
  const inLooks = item ? looks.filter((l) => l.itemIds.includes(item.id)) : [];
  async function save(e) {
    e.preventDefault();
    if (!d.name.trim()) { setErr('Give this piece a name.'); return; }
    setSaving(true);
    const { tagText, ...rest } = d;
    const rec = await actions.saveClosetItem({ ...rest, styleTags: splitTags(tagText) }, img.file, img.keep);
    setSaving(false);
    if (rec) onClose();
  }
  async function del() {
    if (await confirm({ title: `Delete ${item.name}?`, danger: true, confirmLabel: 'Delete piece', body: inLooks.length ? `It's also removed from ${inLooks.length} outfit${s(inLooks.length)}.` : 'It is removed from your closet.' }))
      if (await actions.deleteClosetItem(item.id)) onClose();
  }
  return (
    <Modal title={item ? 'Edit piece' : 'Add to closet'} onClose={close} size="lg"
      footer={<>{item && <Btn variant="ghost" className="danger-text foot-left" onClick={del}>Delete</Btn>}<Btn variant="secondary" onClick={close}>Cancel</Btn><Btn type="submit" form="closet-form" disabled={saving}>{saving ? 'Saving…' : item ? 'Save changes' : 'Add to closet'}</Btn></>}>
      <form id="closet-form" className="form-grid" onSubmit={save} noValidate>
        <ImageInput label="Photo" value={img} onChange={setImg} allowUrl={false} />
        {item && <p className="hint full num">{wear.items[item.id] ? `Worn ${wear.items[item.id].count} time${s(wear.items[item.id].count)}, last on ${fmtDate(Date.parse(wear.items[item.id].last + 'T12:00:00'))}` : 'Not logged as worn yet'}{inLooks.length ? ` · in ${inLooks.length} outfit${s(inLooks.length)}` : ''}</p>}
        <Field label="Name *" error={err} full><input className="input" value={d.name} onChange={(e) => { setErr(''); set('name')(e); }} placeholder="Black wide-leg jeans" /></Field>
        <Field label="Category"><select className="input select" value={d.category} onChange={set('category')}>{CLOSET_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Type"><input className="input" value={d.itemType} onChange={set('itemType')} placeholder="Jeans, sweatshirt, cardigan…" /></Field>
        <Field label="Color"><input className="input" value={d.color} onChange={set('color')} placeholder="Black" /></Field>
        <Field label="Brand"><input className="input" value={d.brand} onChange={set('brand')} /></Field>
        <Field label="Size"><input className="input" value={d.size} onChange={set('size')} /></Field>
        <fieldset className="field full"><legend>How warm is it?</legend>
          <div className="seg seg-lg" role="radiogroup" aria-label="Warmth">
            {WARMTH.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={d.warmth === v} className={d.warmth === v ? 'on' : ''} onClick={() => setD({ ...d, warmth: v })}>{l}</button>)}
          </div>
          <p className="hint">Used to match outfits to the forecast.</p>
        </fieldset>
        <fieldset className="field full"><legend>Seasons</legend><TagPicker label="Seasons" options={WARDROBE_SEASONS} value={d.seasons} onChange={(v) => setD({ ...d, seasons: v })} /></fieldset>
        <fieldset className="field full"><legend>Good for</legend><TagPicker label="Occasions" options={OCCASIONS} value={d.occasions} onChange={(v) => setD({ ...d, occasions: v })} /></fieldset>
        <Field label="Style tags" hint="Separate with commas" full><input className="input" value={d.tagText} onChange={set('tagText')} placeholder="cozy, minimal, y2k" /></Field>
        <label className="check full"><input type="checkbox" checked={d.rainOk} onChange={(e) => setD({ ...d, rainOk: e.target.checked })} /> Fine to wear in the rain</label>
        <label className="check full"><input type="checkbox" checked={d.favorite} onChange={(e) => setD({ ...d, favorite: e.target.checked })} /> Favorite</label>
        <Field label="Notes" full><textarea className="input" rows="2" value={d.notes} onChange={set('notes')} placeholder="Fits a little big, hang dry…" /></Field>
        {inLooks.length > 0 && <div className="full"><p className="label-text">In these outfits</p><div className="mini-looks">{inLooks.map((l) => <button key={l.id} type="button" className="mini-look" onClick={() => open({ type: 'look-edit', look: l, stack: true })}><LookBoard look={l} size="xs" /><span>{l.name}</span></button>)}</div></div>}
      </form>
    </Modal>
  );
}

// ---------- Outfits ----------
function LooksView() {
  const { looks, wear, closetById } = useStore();
  const { open } = useNav();
  const [who, setWho] = useState('all');
  const [occ, setOcc] = useState('');
  const [q, setQ] = useState('');
  const occs = [...new Set(looks.flatMap((l) => l.occasions))].sort();
  const list = looks.filter((l) => (who === 'all' || (who === 'fav' ? l.favorite : who === 'worn' ? wear.looks[l.id] : l.source === who)) && (!occ || l.occasions.includes(occ))
    && matches(q, l.name, l.occasions, l.notes, l.inspiration, l.itemIds.map((i) => closetById[i]?.name)))
    .sort((a, b) => (wear.looks[b.id]?.last || '').localeCompare(wear.looks[a.id]?.last || '') || b.updatedAt - a.updatedAt);
  const nClaude = looks.filter((l) => l.source === 'claude').length;
  return (
    <section className="section" aria-labelledby="looks-h">
      <div className="section-head">
        <div><p className="eyebrow">Wardrobe</p><h1 className="page-title" id="looks-h">Outfits</h1>
          <p className="lede">Looks made from clothes you own: ones you've worn, and new ones Claude styled for you.</p></div>
        <Btn icon="plus" onClick={() => open({ type: 'look-edit' })}>New outfit</Btn>
      </div>
      {looks.length > 0 && (
        <>
          <div className="cat-pills" role="tablist" aria-label="Which outfits">
            {[['all', 'All'], ['worn', 'Worn'], ['me', 'Mine'], ...(nClaude ? [['claude', '✨ By Claude']] : []), ['fav', 'Favorites']].map(([v, l]) =>
              <button key={v} type="button" role="tab" aria-selected={who === v} className={`pill ${who === v ? 'on' : ''}`} onClick={() => setWho(v)}>{l}</button>)}
          </div>
          <div className="toolbar">
            <label className="search-mini"><Icon name="search" size={16} /><input className="input" type="search" placeholder="Search outfits" aria-label="Search outfits" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            {occs.length > 0 && <div className="filters"><select className="input select" aria-label="Occasion" value={occ} onChange={(e) => setOcc(e.target.value)}><option value="">Any occasion</option>{occs.map((o) => <option key={o} value={o}>{cap(o)}</option>)}</select></div>}
          </div>
        </>
      )}
      {looks.length === 0
        ? <Empty title="No outfits yet" body="Put together pieces from your closet, or send Claude your Pinterest favorites to style new outfits from what you own." action={<Btn variant="secondary" icon="plus" onClick={() => open({ type: 'look-edit' })}>New outfit</Btn>} />
        : list.length === 0 ? <Empty title="No outfits match" body="Try a different filter." />
        : <div className="looks-grid">{list.map((l) => {
          const r = lookRange(l, closetById); const w = wear.looks[l.id];
          return (
            <button key={l.id} type="button" className="look-card" onClick={() => open({ type: 'look-edit', look: l })} aria-label={`Open ${l.name}`}>
              <LookBoard look={l} />
              {l.source === 'claude' && <span className="badge-claude on-card">✨ Claude</span>}
              <span className="look-name">{l.name}</span>
              <span className="look-meta num">{[w ? `Worn ${w.count}×` : 'Not worn yet', r ? `${r.set ? '' : '~'}${Math.max(r.min, 20)}–${Math.min(r.max, 100)}°` : '', l.occasions[0] ? cap(l.occasions[0]) : ''].filter(Boolean).join(' · ')}</span>
            </button>
          );
        })}</div>}
    </section>
  );
}

const blankLook = () => ({ id: null, name: '', occasions: [], seasons: [], tempMin: null, tempMax: null, rainOk: true, source: 'me', inspiration: '', notes: '', favorite: false, itemIds: [] });

export function LookEditor({ look, onClose }) {
  const { actions, closetItems, closetById, wear, wardrobeDays } = useStore();
  const { open } = useNav();
  const { confirm, celebrate } = useUi();
  const init = look ? { ...look } : blankLook();
  const [d, setD] = useState(init);
  const [img, setImg] = useState({ file: null, keep: !!look?.coverImageId, imageId: look?.coverImageId });
  const [picking, setPicking] = useState(!look);
  const [pickCat, setPickCat] = useState('all');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const dirty = useDirty({ init, k: !!look?.coverImageId }, { init: d, k: img.keep, f: img.file?.name });
  const close = useGuardedClose(dirty, onClose);
  const set = (k) => (e) => setD({ ...d, [k]: e.target.value });
  const setTemp = (k) => (e) => setD({ ...d, [k]: e.target.value === '' ? null : Number(e.target.value) });
  const pieces = d.itemIds.map((id) => closetById[id]).filter(Boolean);
  const toggle = (id) => setD({ ...d, itemIds: d.itemIds.includes(id) ? d.itemIds.filter((x) => x !== id) : [...d.itemIds, id] });
  const w = look && wear.looks[look.id];
  const history = look ? wardrobeDays.filter((x) => x.lookId === look.id && x.status === 'worn').sort((a, b) => b.date.localeCompare(a.date)) : [];

  async function persist() {
    if (!d.name.trim()) { setErr('Give this outfit a name.'); return null; }
    if (!pieces.length) { setErr('Add at least one piece from your closet.'); return null; }
    setSaving(true);
    const rec = await actions.saveLook({ ...d, name: d.name.trim(), itemIds: pieces.map((p) => p.id) }, img.file, img.keep);
    setSaving(false);
    return rec;
  }
  async function save(e) { e.preventDefault(); if (await persist()) onClose(); }
  async function woreToday() {
    const rec = await persist(); if (!rec) return;
    if (await actions.wearLook(rec.id, todayKey())) { celebrate('Outfit logged!', rec.name); onClose(); }
  }
  async function del() {
    if (await confirm({ title: `Delete ${look.name}?`, danger: true, confirmLabel: 'Delete outfit', body: 'The pieces stay in your closet. Days you wore it stay in your history.' }))
      if (await actions.deleteLook(look.id)) onClose();
  }
  const pickList = closetItems.filter((i) => pickCat === 'all' || i.category === pickCat);
  const cats = CLOSET_CATEGORIES.filter(([c]) => closetItems.some((i) => i.category === c));

  return (
    <Modal title={look ? 'Outfit' : 'New outfit'} onClose={close} size="xl"
      footer={<>{look && <Btn variant="ghost" className="danger-text foot-left" onClick={del}>Delete</Btn>}<Btn variant="secondary" onClick={woreToday} disabled={saving}>Wore it today</Btn><Btn type="submit" form="look-form" disabled={saving}>{saving ? 'Saving…' : 'Save outfit'}</Btn></>}>
      <form id="look-form" className="editor" onSubmit={save} noValidate>
        <div className="editor-main">
          {pieces.length > 0 && <div className="look-hero"><LookBoard look={{ ...d, coverImageId: null }} size="lg" preferPhoto={false} /></div>}
          {look?.source === 'claude' && look.inspiration && <div className="claude-note"><p className="label-text">✨ Why Claude picked this</p><p>{look.inspiration}</p></div>}
          <div className="editor-sub"><h3 className="sub-title">Pieces <span className="count num">{pieces.length}</span></h3>
            {!picking && <Btn size="sm" variant="secondary" icon="plus" onClick={() => setPicking(true)}>Add or change pieces</Btn>}</div>
          {err && <p className="error" role="alert">{err}</p>}
          {!picking && (
            <ul className="look-pieces">
              {pieces.map((p) => <li key={p.id}><button type="button" className="look-piece" onClick={() => open({ type: 'closet-edit', item: p, stack: true })}><PieceImg item={p} /><span>{p.name}</span></button></li>)}
            </ul>
          )}
          {picking && (
            <div className="piece-picker">
              {closetItems.length === 0 ? <Empty title="Your closet is empty" body="Add clothes you own first, then build outfits from them." action={<Btn variant="secondary" icon="plus" onClick={() => open({ type: 'closet-edit', stack: true })}>Add a piece</Btn>} /> : (
                <>
                  <div className="cat-pills sm">
                    <button type="button" className={`pill sm ${pickCat === 'all' ? 'on' : ''}`} onClick={() => setPickCat('all')}>All</button>
                    {cats.map(([c, l]) => <button key={c} type="button" className={`pill sm ${pickCat === c ? 'on' : ''}`} onClick={() => setPickCat(c)}>{l}</button>)}
                  </div>
                  <div className="pick-grid">
                    {pickList.map((i) => { const on = d.itemIds.includes(i.id); return (
                      <button key={i.id} type="button" className={`pick-piece ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => { setErr(''); toggle(i.id); }}>
                        <PieceImg item={i} />{on && <span className="pick-check"><Icon name="check" size={16} /></span>}<span className="pick-name">{i.name}</span>
                      </button>
                    ); })}
                  </div>
                  <Btn size="sm" onClick={() => setPicking(false)}>Done picking</Btn>
                </>
              )}
            </div>
          )}
          {history.length > 0 && <p className="hint num">Worn {w.count} time{s(w.count)}: {history.slice(0, 6).map((h) => dayName(h.date)).join(', ')}{history.length > 6 ? '…' : ''}</p>}
        </div>
        <div className="editor-side form-grid">
          <Field label="Outfit name *" full><input className="input" value={d.name} onChange={(e) => { setErr(''); set('name')(e); }} placeholder="Cozy coffee run" /></Field>
          <fieldset className="field full"><legend>Occasions</legend><TagPicker label="Occasions" options={OCCASIONS} value={d.occasions} onChange={(v) => setD({ ...d, occasions: v })} /></fieldset>
          <fieldset className="field full"><legend>Seasons</legend><TagPicker label="Seasons" options={WARDROBE_SEASONS} value={d.seasons} onChange={(v) => setD({ ...d, seasons: v })} /></fieldset>
          <Field label="Warmest it's good for (°F)"><input className="input" type="number" inputMode="numeric" value={d.tempMax ?? ''} onChange={setTemp('tempMax')} placeholder="Auto" /></Field>
          <Field label="Coldest it's good for (°F)"><input className="input" type="number" inputMode="numeric" value={d.tempMin ?? ''} onChange={setTemp('tempMin')} placeholder="Auto" /></Field>
          <p className="hint full">Leave the temperatures blank and MUSE works them out from how warm the pieces are.</p>
          <label className="check full"><input type="checkbox" checked={d.rainOk} onChange={(e) => setD({ ...d, rainOk: e.target.checked })} /> Works in the rain</label>
          <label className="check full"><input type="checkbox" checked={d.favorite} onChange={(e) => setD({ ...d, favorite: e.target.checked })} /> Favorite</label>
          <Field label="Notes" full><textarea className="input" rows="2" value={d.notes} onChange={set('notes')} placeholder="Add gold hoops, hair up…" /></Field>
          <ImageInput label="Photo of you wearing it (optional)" value={img} onChange={setImg} allowUrl={false} />
        </div>
      </form>
    </Modal>
  );
}

// ---------- Planner ----------
function PlannerView() {
  const { wardrobeDays, looks } = useStore();
  const { open } = useNav();
  const { days } = useForecast();
  const byLook = Object.fromEntries(looks.map((l) => [l.id, l]));
  const today = todayKey();
  const keys = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const worn = wardrobeDays.filter((d) => d.status === 'worn' && d.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  const months = [];
  worn.forEach((d) => { const m = d.date.slice(0, 7); let g = months.find((x) => x.m === m); if (!g) months.push(g = { m, list: [] }); g.list.push(d); });
  return (
    <section className="section" aria-labelledby="plan-h">
      <div className="section-head">
        <div><p className="eyebrow">Wardrobe</p><h1 className="page-title" id="plan-h">Outfit planner</h1>
          <p className="lede">Plan the next two weeks with the forecast, and keep a log of what you wore.</p></div>
        <Btn variant="secondary" icon="plus" onClick={() => open({ type: 'day-edit', date: today, worn: true })}>Log an outfit</Btn>
      </div>
      <ul className="plan-days">
        {keys.map((k) => {
          const entries = wardrobeDays.filter((d) => d.date === k);
          return (
            <li key={k} className="plan-day">
              <div className="plan-date"><span className="plan-dname">{dayName(k)}</span><WeatherChip w={days?.[k]} /></div>
              <div className="plan-entries">
                {entries.map((d) => (
                  <button key={d.id} type="button" className={`plan-entry ${d.status}`} onClick={() => open({ type: 'day-edit', day: d })}>
                    {byLook[d.lookId] ? <LookBoard look={byLook[d.lookId]} size="xs" /> : <span className="look-board xs n0"><Icon name="shirt" size={16} /></span>}
                    <span><strong>{byLook[d.lookId]?.name || 'Outfit'}</strong><span className="muted">{[d.occasion && cap(d.occasion), d.status === 'worn' ? 'Worn ✓' : ''].filter(Boolean).join(' · ')}</span></span>
                  </button>
                ))}
                <button type="button" className="plan-add" onClick={() => open({ type: 'day-edit', date: k })}><Icon name="plus" size={16} />{entries.length ? 'Add another' : 'Plan an outfit'}</button>
              </div>
            </li>
          );
        })}
      </ul>
      <h2 className="sub-title">What you wore</h2>
      {months.length === 0 ? <p className="muted">Nothing logged yet. Tap “Wore this” on an outfit, or “Log an outfit” above.</p>
        : months.map((g) => (
          <div key={g.m} className="worn-month">
            <h3 className="eyebrow">{new Date(g.m + '-15T12:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} · {g.list.length}</h3>
            <div className="recent-row wrap">{g.list.map((d) => <button key={d.id} type="button" className="recent" onClick={() => open({ type: 'day-edit', day: d })}>{byLook[d.lookId] ? <LookBoard look={byLook[d.lookId]} size="sm" /> : <span className="look-board sm n0"><Icon name="shirt" size={18} /></span>}<span className="recent-date">{new Date(d.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span></button>)}</div>
          </div>
        ))}
    </section>
  );
}

export function DayEditor({ day, date, worn, onClose }) {
  const { actions, looks, closetById, wear } = useStore();
  const { open } = useNav();
  const { days } = useForecast();
  const { celebrate } = useUi();
  const init = day ? { ...day } : { id: null, date: date || todayKey(), lookId: null, status: worn ? 'worn' : 'planned', occasion: '', weather: '', note: '' };
  const [d, setD] = useState(init);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const dirty = useDirty(init, d);
  const close = useGuardedClose(dirty, onClose);
  const w = days?.[d.date];
  const ranked = useMemo(() => rankLooks(looks, { closetById, wear, date: d.date, weather: w, occasion: d.occasion }), [looks, closetById, wear, d.date, w, d.occasion]);
  const past = d.date < todayKey();
  async function save(e) {
    e && e.preventDefault();
    if (!d.lookId) { setErr('Choose an outfit.'); return; }
    setSaving(true);
    const status = past ? 'worn' : d.status;
    const rec = await actions.saveWardrobeDay({ ...d, status, weather: d.weather || weatherNote(w) });
    setSaving(false);
    if (rec) { if (status === 'worn' && init.status !== 'worn') celebrate('Outfit logged!', dayName(d.date)); onClose(); }
  }
  async function del() { if (await actions.deleteDoc('wardrobeDays', day.id)) onClose(); }
  return (
    <Modal title={day ? (d.status === 'worn' ? 'Worn outfit' : 'Planned outfit') : (d.status === 'worn' || past ? 'Log an outfit' : 'Plan an outfit')} onClose={close} size="lg"
      footer={<>{day && <Btn variant="ghost" className="danger-text foot-left" onClick={del}>Remove</Btn>}<Btn variant="secondary" onClick={close}>Cancel</Btn><Btn type="submit" form="day-form" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Btn></>}>
      <form id="day-form" className="form-grid" onSubmit={save} noValidate>
        <Field label="Date"><input className="input" type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value || d.date })} /></Field>
        <Field label="Occasion"><input className="input" list="occ-list" value={d.occasion} onChange={(e) => setD({ ...d, occasion: e.target.value })} placeholder="Work, date night…" /></Field>
        <datalist id="occ-list">{OCCASIONS.map((o) => <option key={o} value={o} />)}</datalist>
        {!past && (
          <div className="seg full" role="radiogroup" aria-label="Status">
            <button type="button" role="radio" aria-checked={d.status === 'planned'} className={d.status === 'planned' ? 'on' : ''} onClick={() => setD({ ...d, status: 'planned' })}>Planning to wear</button>
            <button type="button" role="radio" aria-checked={d.status === 'worn'} className={d.status === 'worn' ? 'on' : ''} onClick={() => setD({ ...d, status: 'worn' })}>Wore it</button>
          </div>
        )}
        <div className="full day-wx">{w ? <WeatherChip w={w} /> : d.weather ? <span className="muted">{d.weather}</span> : null}</div>
        <div className="full">
          <p className="label-text">Outfit {w ? '· best matches for the weather first' : ''}</p>
          {err && <p className="error" role="alert">{err}</p>}
          {looks.length === 0 ? <Empty title="No outfits yet" body="Make an outfit from your closet first." action={<Btn variant="secondary" icon="plus" onClick={() => open({ type: 'look-edit', stack: true })}>New outfit</Btn>} />
            : <div className="choose-looks">{ranked.map((r) => (
              <button key={r.look.id} type="button" className={`choose-look ${d.lookId === r.look.id ? 'on' : ''}`} aria-pressed={d.lookId === r.look.id} onClick={() => { setErr(''); setD({ ...d, lookId: r.look.id }); }}>
                <LookBoard look={r.look} size="sm" />
                <span className="choose-name">{r.look.name}</span>
                {r.reasons[0] && <span className="choose-why">{r.reasons[0]}</span>}
              </button>
            ))}</div>}
        </div>
        <Field label="Note" full><input className="input" value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="Got so many compliments" /></Field>
      </form>
    </Modal>
  );
}

// ---------- Style board ----------
function StyleBoard() {
  const { stylePins, actions } = useStore();
  const { open } = useNav();
  const { toast } = useUi();
  const [busy, setBusy] = useState(false);
  async function addFiles(e) {
    const files = [...(e.target.files || [])].filter((f) => f.type.startsWith('image/') && f.size < 15 * 1024 * 1024); e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    if (await actions.addStylePins(files)) toast(`Added ${files.length} pin${s(files.length)}`);
    setBusy(false);
  }
  const pins = [...stylePins].sort((a, b) => b.createdAt - a.createdAt);
  return (
    <section className="section" aria-labelledby="style-h">
      <div className="section-head">
        <div><p className="eyebrow">Wardrobe</p><h1 className="page-title" id="style-h">Style board</h1>
          <p className="lede">Your Pinterest saves and outfit inspiration in one place. Send them to Claude to get new outfits made from your own closet.</p></div>
        <label className={`btn btn-primary file-btn ${busy ? 'is-busy' : ''}`} htmlFor="pin-files"><Icon name="plus" size={16} />{busy ? 'Adding…' : 'Add pins'}</label>
        <input id="pin-files" type="file" accept="image/*" multiple className="sr-only" onChange={addFiles} disabled={busy} />
      </div>
      {pins.length === 0 ? <Empty title="No pins yet" body="Save outfit photos from Pinterest to your phone, then add them here. You can pick lots at once." />
        : <div className="pin-board">{pins.map((p) => (
          <button key={p.id} type="button" className="pin" onClick={() => open({ type: 'pin-edit', pin: p })} aria-label={p.note ? `Pin: ${p.note}` : 'Open pin'}>
            <Img imageId={p.imageId} alt={p.note || ''} />
            {(p.note || p.tags.length > 0) && <span className="pin-note">{p.note || p.tags.map(cap).join(' · ')}</span>}
          </button>
        ))}</div>}
    </section>
  );
}

export function PinEditor({ pin, onClose }) {
  const { actions } = useStore();
  const [d, setD] = useState({ ...pin, tagText: pin.tags.join(', ') });
  const [saving, setSaving] = useState(false);
  async function save(e) {
    e.preventDefault(); setSaving(true);
    const { tagText, ...rest } = d;
    const rec = await actions.saveStylePin({ ...rest, tags: splitTags(tagText) }, null, true);
    setSaving(false); if (rec) onClose();
  }
  async function del() { if (await actions.deleteDoc('stylePins', pin.id)) onClose(); }
  return (
    <Modal title="Pin" onClose={onClose} size="md"
      footer={<><Btn variant="ghost" className="danger-text foot-left" onClick={del}>Delete</Btn><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn type="submit" form="pin-form" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Btn></>}>
      <form id="pin-form" className="form-grid" onSubmit={save} noValidate>
        <div className="full pin-big"><Img imageId={pin.imageId} alt="" /></div>
        <Field label="What you love about it" full><input className="input" value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="The oversized blazer with straight jeans" /></Field>
        <Field label="Tags" hint="Separate with commas" full><input className="input" value={d.tagText} onChange={(e) => setD({ ...d, tagText: e.target.value })} placeholder="fall, neutral, going out" /></Field>
        <Field label="Pinterest link (optional)" full><input className="input" type="url" value={d.sourceUrl} onChange={(e) => setD({ ...d, sourceUrl: e.target.value })} placeholder="https://pin.it/…" /></Field>
        {/^https:\/\//.test(d.sourceUrl) && <p className="full"><a className="link-btn" href={d.sourceUrl} target="_blank" rel="noopener noreferrer">Open original</a></p>}
      </form>
    </Modal>
  );
}

// ---------- Home card ----------
export function WardrobeCard() {
  const { closetItems, looks, wardrobeDays, closetById, wear } = useStore();
  const { go } = useNav();
  const { days } = useForecast();
  if (!closetItems.length && !looks.length) return null;
  const today = todayKey();
  const w = days?.[today];
  const plan = wardrobeDays.find((d) => d.date === today && d.lookId);
  const look = plan ? looks.find((l) => l.id === plan.lookId) : rankLooks(looks, { closetById, wear, date: today, weather: w, occasion: '' })[0]?.look;
  return (
    <button type="button" className="w-home-card" onClick={() => go('wardrobe')}>
      {look ? <LookBoard look={look} size="sm" /> : <span className="look-board sm n0"><Icon name="shirt" size={20} /></span>}
      <span className="w-home-text">
        <span className="eyebrow">{plan ? 'Today’s outfit' : 'Outfit idea for today'}</span>
        <span className="w-home-title">{look ? look.name : 'Plan what to wear'}</span>
        {w && <WeatherChip w={w} />}
      </span>
      <Icon name="arrow" size={18} />
    </button>
  );
}
