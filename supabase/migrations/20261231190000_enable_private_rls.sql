revoke all on table private.round_roles from public, anon, authenticated;
revoke all on table private.impersonation from public, anon, authenticated;
alter table private.round_roles enable row level security;
alter table private.impersonation enable row level security;
