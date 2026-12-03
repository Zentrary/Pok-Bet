-- Let customers and staff see TrueMoney claim status changes without polling.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'tcg_angpao_claims'
    ) then
      alter publication supabase_realtime add table public.tcg_angpao_claims;
    end if;
  end if;
end $$;