-- ekse bru: automatic stock counter. Paste all of this into Supabase → SQL Editor → Run.

create table if not exists public.stock (
  type  text primary key,          -- 'tee', 'hoodie', 'sticker'
  total int  not null,             -- full run size
  sold  int  not null default 0    -- goes up automatically when someone taps "Order on WhatsApp"
);

insert into public.stock (type, total, sold) values ('tee', 20, 0)
on conflict (type) do nothing;

-- visitors can READ stock but never edit the table directly
alter table public.stock enable row level security;
drop policy if exists "anyone can read stock" on public.stock;
create policy "anyone can read stock" on public.stock for select using (true);

-- the only way the site can change stock: reserve 1–2 items if they're still available
create or replace function public.reserve_stock(p_type text, p_qty int)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare r public.stock;
begin
  if p_qty < 1 or p_qty > 2 then
    return json_build_object('ok', false, 'left', 0);
  end if;
  select * into r from public.stock where type = p_type for update;
  if not found then
    return json_build_object('ok', false, 'left', 0);
  end if;
  if r.total - r.sold < p_qty then
    return json_build_object('ok', false, 'left', greatest(r.total - r.sold, 0));
  end if;
  update public.stock set sold = sold + p_qty where type = p_type;
  return json_build_object('ok', true, 'left', r.total - r.sold - p_qty);
end;
$$;

revoke all on function public.reserve_stock(text, int) from public;
grant execute on function public.reserve_stock(text, int) to anon;
