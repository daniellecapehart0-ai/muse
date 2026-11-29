-- =====================================================================
-- MUSE update: Wardrobe (your own clothes, outfits, outfit planner, style board)
-- Run once in the Supabase SQL Editor (after supabase-setup.sql).
-- Safe to re-run. If asked about RLS, choose "Run and enable RLS".
-- =====================================================================

-- Clothes you own
create table if not exists public.closet_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  product_id  uuid references public.products(id) on delete set null,   -- the wishlist item it came from, if any
  name        text not null check (char_length(name) between 1 and 200),
  category    text not null default 'top' check (category in ('top','bottom','dress','outerwear','shoes','bag','accessory','jewelry','activewear','loungewear','swim','other')),
  item_type   text not null default '',          -- jeans, sweatshirt, cardigan, sneakers…
  color       text not null default '',
  brand       text not null default '',
  size        text not null default '',
  seasons     text[] not null default '{}',      -- spring, summer, fall, winter
  warmth      smallint not null default 3 check (warmth between 1 and 5),   -- 1 = hot days … 5 = coldest days
  occasions   text[] not null default '{}',
  style_tags  text[] not null default '{}',
  rain_ok     boolean not null default true,
  favorite    boolean not null default false,
  notes       text not null default '',
  image_path  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists closet_items_user_idx on public.closet_items (user_id);

-- Outfits made from your own clothes
create table if not exists public.looks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 200),
  occasions   text[] not null default '{}',
  seasons     text[] not null default '{}',
  temp_min    smallint,                           -- °F range this outfit is comfortable in
  temp_max    smallint,
  rain_ok     boolean not null default true,
  source      text not null default 'me' check (source in ('me','claude')),
  inspiration text not null default '',           -- why it works / what inspired it
  notes       text not null default '',
  favorite    boolean not null default false,
  cover_path  text,                               -- a photo of you wearing it
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists looks_user_idx on public.looks (user_id);

create table if not exists public.look_items (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  look_id   uuid not null references public.looks(id) on delete cascade,
  item_id   uuid not null references public.closet_items(id) on delete cascade,
  position  integer not null default 0
);
create index if not exists look_items_look_idx on public.look_items (look_id);
create index if not exists look_items_item_idx on public.look_items (item_id);

-- Planned and worn days
create table if not exists public.wardrobe_days (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date        date not null,
  look_id     uuid references public.looks(id) on delete set null,
  status      text not null default 'planned' check (status in ('planned','worn')),
  occasion    text not null default '',
  weather     text not null default '',
  note        text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists wardrobe_days_user_idx on public.wardrobe_days (user_id, date);

-- Style board (Pinterest saves and inspiration)
create table if not exists public.style_pins (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  image_path  text,
  note        text not null default '',
  tags        text[] not null default '{}',
  source_url  text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists style_pins_user_idx on public.style_pins (user_id);

-- updated_at
do $$ declare t text; begin
  foreach t in array array['closet_items','looks','wardrobe_days','style_pins'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$I', t);
    execute format('create trigger touch_%1$s before update on public.%1$I for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- Privacy: each account only reads and changes its own rows
do $$ declare t text; begin
  foreach t in array array['closet_items','looks','look_items','wardrobe_days','style_pins'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- Links can only point at records from the same account
create or replace function public.wardrobe_owner_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare bad boolean := false;
begin
  if tg_table_name = 'closet_items' then
    bad := new.product_id is not null and not exists (select 1 from products where id = new.product_id and user_id = new.user_id);
  elsif tg_table_name = 'look_items' then
    bad := not exists (select 1 from looks where id = new.look_id and user_id = new.user_id)
        or not exists (select 1 from closet_items where id = new.item_id and user_id = new.user_id);
  elsif tg_table_name = 'wardrobe_days' then
    bad := new.look_id is not null and not exists (select 1 from looks where id = new.look_id and user_id = new.user_id);
  end if;
  if bad then raise exception 'MUSE: linked record does not belong to this account'; end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['closet_items','look_items','wardrobe_days'] loop
    execute format('drop trigger if exists same_owner_%1$s on public.%1$I', t);
    execute format('create trigger same_owner_%1$s before insert or update on public.%1$I for each row execute function public.wardrobe_owner_check()', t);
  end loop;
end $$;

-- Done. You should see: "Success. No rows returned"
