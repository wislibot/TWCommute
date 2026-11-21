-- Accounts (docs/PRODUCT.md, "Accounts"): one row per rider holding what follows them to a new
-- phone. Transit data never lives here; it stays on our own API. The app owns the shape of `data`
-- (apps/mobile/src/lib/account.ts) and `changed_at` is when the rider last changed it on any phone,
-- so two phones can tell whose copy is newer.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  changed_at timestamptz not null default now(),
  -- A few places and settings are a couple of KB; this keeps a bad client from filling the free tier.
  constraint profiles_data_small check (pg_column_size(data) < 64000)
);

alter table public.profiles enable row level security;

create policy "Riders read their own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "Riders create their own profile" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "Riders update their own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "Riders delete their own profile" on public.profiles
  for delete to authenticated using ((select auth.uid()) = id);

-- "Delete my account" in the app (App Store rule 5.1.1(v)): removes the sign-in and, by cascade, the profile.
create function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
