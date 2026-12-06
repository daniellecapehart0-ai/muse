-- =====================================================================
-- MUSE update: Friends, shared wishlists and secret gift check-offs
-- Run once in the Supabase SQL Editor (after supabase-setup.sql).
-- Safe to re-run. If asked about RLS, choose "Run and enable RLS".
--
-- What friends can see: only the wishlists you switch to "Shared with friends",
-- and in them only items you still want (not ones you've ordered or bought).
-- They see name, photo, brand, store, link, price, size, color and shade:
-- never your notes, email, gift ideas, wardrobe or anything else.
-- When a friend checks an item off, you can never see it. Your other friends
-- see that it's taken, so nobody buys the same thing twice.
-- =====================================================================

-- Usernames, so friends can find each other without sharing emails
alter table public.profiles add column if not exists username text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_username_format') then
    alter table public.profiles add constraint profiles_username_format
      check (username is null or username ~ '^[a-z0-9_.]{3,20}$');
  end if;
end $$;
create unique index if not exists profiles_username_key on public.profiles (username);

-- Which wishlists are shared with friends: 'clothing', 'makeup', or a collection's id
create table if not exists public.shared_lists (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  list       text not null check (list in ('clothing','makeup') or list ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, list)
);

-- Friend requests and friendships
create table if not exists public.friendships (
  id           uuid primary key default gen_random_uuid(),
  requester    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  addressee    uuid not null references auth.users(id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending','accepted')),
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  check (requester <> addressee)
);
create unique index if not exists friendships_pair_key on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index if not exists friendships_addressee_idx on public.friendships (addressee);

-- "I'm getting this": one friend per item, hidden from the item's owner
create table if not exists public.gift_claims (
  product_id  uuid primary key references public.products(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  claimer_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index if not exists gift_claims_claimer_idx on public.gift_claims (claimer_id);

-- ---------- helpers (run with owner rights, but only ever answer about the person asking) ----------
create or replace function public.are_friends(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from friendships f where f.status = 'accepted'
    and least(f.requester, f.addressee) = least(a, b) and greatest(f.requester, f.addressee) = greatest(a, b));
$$;

-- Can the person asking see this wishlist item?
create or replace function public.can_see_product(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from products p
    where p.id = pid and p.user_id <> auth.uid() and p.status = 'want' and p.kind in ('clothing','makeup','custom')
      and exists (select 1 from shared_lists s where s.user_id = p.user_id
                  and s.list = case when p.kind = 'custom' then p.category_id::text else p.kind end)
      and public.are_friends(p.user_id, auth.uid()));
$$;

-- Photos of items a friend may see
create or replace function public.can_see_photo(path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from products p where p.image_path = path and public.can_see_product(p.id));
$$;

-- Find someone by exact username (no browsing or partial matches)
create or replace function public.find_profile(q text)
returns table (id uuid, username text, display_name text)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name from profiles p
  where p.username = lower(trim(both '@ ' from q)) and p.id <> auth.uid();
$$;

-- Your friends and requests, with their names
create or replace function public.my_friends()
returns table (friendship_id uuid, friend_id uuid, username text, display_name text, status text, incoming boolean, since timestamptz)
language sql stable security definer set search_path = public as $$
  select f.id,
         case when f.requester = auth.uid() then f.addressee else f.requester end,
         p.username, p.display_name, f.status,
         f.addressee = auth.uid(),
         coalesce(f.accepted_at, f.created_at)
  from friendships f
  join profiles p on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where auth.uid() in (f.requester, f.addressee)
  order by p.display_name, p.username;
$$;

-- A friend's shared wishlists. claim: 'me' (you're getting it), 'other' (another friend is), or null.
create or replace function public.friend_wishlist(friend uuid)
returns table (id uuid, kind text, list text, list_name text, name text, brand text, store text, url text, price numeric,
               size text, color text, product_type text, shade_name text, priority text, image_path text, image_url text,
               created_at timestamptz, claim text, claimed_by text)
language sql stable security definer set search_path = public as $$
  select p.id, p.kind,
         case when p.kind = 'custom' then p.category_id::text else p.kind end,
         case p.kind when 'clothing' then 'Clothes' when 'makeup' then 'Makeup' else coalesce(c.name, 'Collection') end,
         p.name, p.brand, p.store, p.url, p.price, p.size, p.color, p.product_type, p.shade_name, p.priority,
         p.image_path, p.image_url, p.created_at,
         case when g.claimer_id is null then null when g.claimer_id = auth.uid() then 'me' else 'other' end,
         -- name the other friend only if they're your friend too
         case when g.claimer_id is not null and g.claimer_id <> auth.uid() and public.are_friends(g.claimer_id, auth.uid())
              then coalesce(nullif(cp.display_name, ''), cp.username) end
  from products p
  left join categories c on c.id = p.category_id
  left join gift_claims g on g.product_id = p.id
  left join profiles cp on cp.id = g.claimer_id
  where p.user_id = friend and public.are_friends(friend, auth.uid()) and public.can_see_product(p.id)
  order by p.created_at desc;
$$;

-- Everything you've checked off for friends
create or replace function public.my_claims()
returns table (product_id uuid, friend_id uuid, friend_name text, name text, brand text, store text, url text, price numeric,
               image_path text, image_url text, still_wanted boolean, claimed_at timestamptz)
language sql stable security definer set search_path = public as $$
  select g.product_id, g.owner_id, coalesce(nullif(pr.display_name, ''), pr.username),
         p.name, p.brand, p.store, p.url, p.price, p.image_path, p.image_url,
         public.can_see_product(p.id), g.created_at
  from gift_claims g
  join products p on p.id = g.product_id
  join profiles pr on pr.id = g.owner_id
  where g.claimer_id = auth.uid() and public.are_friends(g.owner_id, auth.uid())
  order by g.created_at desc;
$$;

revoke all on function public.are_friends(uuid, uuid), public.can_see_product(uuid), public.can_see_photo(text),
  public.find_profile(text), public.my_friends(), public.friend_wishlist(uuid), public.my_claims() from public, anon;
grant execute on function public.are_friends(uuid, uuid), public.can_see_product(uuid), public.can_see_photo(text),
  public.find_profile(text), public.my_friends(), public.friend_wishlist(uuid), public.my_claims() to authenticated;

-- ---------- guards ----------
-- A request can only be accepted by the person it was sent to, and who's involved never changes
create or replace function public.friendship_guard()
returns trigger language plpgsql as $$
begin
  if new.requester <> old.requester or new.addressee <> old.addressee then raise exception 'MUSE: friendship people cannot change'; end if;
  if new.status = 'accepted' and old.status <> 'accepted' then new.accepted_at := now(); end if;
  return new;
end $$;
drop trigger if exists guard_friendships on public.friendships;
create trigger guard_friendships before update on public.friendships for each row execute function public.friendship_guard();

-- A claim records whose item it is, from the item itself
create or replace function public.gift_claim_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select user_id into new.owner_id from products where id = new.product_id;
  return new;
end $$;
drop trigger if exists set_gift_claim_owner on public.gift_claims;
create trigger set_gift_claim_owner before insert on public.gift_claims for each row execute function public.gift_claim_owner();

-- ---------- privacy rules ----------
alter table public.shared_lists enable row level security;
alter table public.friendships  enable row level security;
alter table public.gift_claims  enable row level security;

drop policy if exists "own rows" on public.shared_lists;
create policy "own rows" on public.shared_lists for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "see own" on public.friendships;
drop policy if exists "send" on public.friendships;
drop policy if exists "accept" on public.friendships;
drop policy if exists "remove" on public.friendships;
create policy "see own" on public.friendships for select to authenticated using ((select auth.uid()) in (requester, addressee));
create policy "send"    on public.friendships for insert to authenticated with check (requester = (select auth.uid()) and status = 'pending');
create policy "accept"  on public.friendships for update to authenticated using (addressee = (select auth.uid())) with check (addressee = (select auth.uid()));
create policy "remove"  on public.friendships for delete to authenticated using ((select auth.uid()) in (requester, addressee));

-- Only the person checking off ever reads the claim row directly (the item's owner never can)
drop policy if exists "own claims" on public.gift_claims;
drop policy if exists "claim" on public.gift_claims;
drop policy if exists "unclaim" on public.gift_claims;
create policy "own claims" on public.gift_claims for select to authenticated using (claimer_id = (select auth.uid()));
create policy "claim"      on public.gift_claims for insert to authenticated with check (claimer_id = (select auth.uid()) and public.can_see_product(product_id));
create policy "unclaim"    on public.gift_claims for delete to authenticated using (claimer_id = (select auth.uid()));

-- Friends can load photos of the items they're allowed to see
drop policy if exists "muse photos: friends read" on storage.objects;
create policy "muse photos: friends read" on storage.objects for select to authenticated
  using (bucket_id = 'muse-photos' and public.can_see_photo(name));

-- Done. You should see: "Success. No rows returned"
