// Friends, shared wishlists and secret gift check-offs. Talks to the database functions in
// supabase-friends.sql; the privacy rules live there, so nothing here can reveal more than they allow.
import { supabase } from './supabase.js';
import { PHOTO_BUCKET } from './config.js';
import { currentUserId } from './db.js';

/** Thrown when supabase-friends.sql hasn't been run yet. */
export class NotReady extends Error { constructor() { super('Friends needs a one-time database update.'); this.notReady = true; } }
const MISSING = /PGRST202|PGRST205|42883|42P01|42703|could not find|does not exist|schema cache/i;

function fail(error, friendly = {}) {
  const text = `${error.code || ''} ${error.message || ''}`;
  if (MISSING.test(text)) throw new NotReady();
  throw new Error(friendly[error.code] || error.message || 'Something went wrong. Try again.');
}
async function rpc(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) fail(error);
  return data || [];
}

export const USERNAME = /^[a-z0-9_.]{3,20}$/;
export const cleanUsername = (s) => String(s || '').trim().replace(/^@+/, '').toLowerCase();

/** Your username and which lists you share. */
export async function loadSharing() {
  const uid = currentUserId();
  const [p, s] = await Promise.all([
    supabase.from('profiles').select('username').eq('id', uid).maybeSingle(),
    supabase.from('shared_lists').select('list').eq('user_id', uid),
  ]);
  if (p.error) fail(p.error);
  if (s.error) fail(s.error);
  return { username: p.data?.username || '', shared: new Set((s.data || []).map((r) => r.list)) };
}

export async function setUsername(name) {
  const u = cleanUsername(name);
  if (!USERNAME.test(u)) throw new Error('Use 3–20 lowercase letters, numbers, dots or underscores.');
  const { error } = await supabase.from('profiles').update({ username: u }).eq('id', currentUserId());
  if (error) fail(error, { 23505: 'That username is taken. Try another.', 23514: 'Use 3–20 lowercase letters, numbers, dots or underscores.' });
  return u;
}

/** list: 'clothing', 'makeup' or a collection id */
export async function setShared(list, on) {
  const q = on
    ? supabase.from('shared_lists').upsert({ user_id: currentUserId(), list }, { onConflict: 'user_id,list', ignoreDuplicates: true })
    : supabase.from('shared_lists').delete().eq('user_id', currentUserId()).eq('list', list);
  const { error } = await q;
  if (error) fail(error);
}

export const myFriends = () => rpc('my_friends');
export async function findProfile(q) { return (await rpc('find_profile', { q: cleanUsername(q) }))[0] || null; }
export const friendWishlist = (friendId) => rpc('friend_wishlist', { friend: friendId });
export const myClaims = () => rpc('my_claims');

export async function sendRequest(friendId) {
  const { error } = await supabase.from('friendships').insert({ requester: currentUserId(), addressee: friendId });
  if (error) fail(error, { 23505: 'You’re already friends, or a request is waiting.' });
}
export async function acceptRequest(friendshipId) {
  const { error } = await supabase.from('friendships').update({ status: 'accepted' }).eq('id', friendshipId);
  if (error) fail(error);
}
/** Declines a request, cancels one you sent, or unfriends. */
export async function removeFriendship(friendshipId) {
  const { error } = await supabase.from('friendships').delete().eq('id', friendshipId);
  if (error) fail(error);
}

export async function claim(productId) {
  const { error } = await supabase.from('gift_claims').insert({ product_id: productId, claimer_id: currentUserId() });
  if (error) fail(error, { 23505: 'Someone just checked this off.', 42501: 'This item isn’t available anymore.' });
}
export async function unclaim(productId) {
  const { error } = await supabase.from('gift_claims').delete().eq('product_id', productId).eq('claimer_id', currentUserId());
  if (error) fail(error);
}

const urls = new Map();
/** A friend's item photo (allowed only for items they've shared with you). */
export async function friendPhotoUrl(path) {
  if (!path) return null;
  const hit = urls.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return null;
  urls.set(path, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}

export const friendName = (f) => (f?.display_name || '').trim() || (f?.username ? '@' + f.username : 'Friend');
