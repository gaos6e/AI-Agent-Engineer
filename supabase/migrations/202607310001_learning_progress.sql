create table public.user_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role_track text check (
    role_track is null or role_track in ('agent_app', 'rag', 'agent_platform', 'multimodal_realtime')
  ),
  updated_at timestamptz not null default statement_timestamp()
);

create table public.course_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  course_id text not null check (
    char_length(course_id) between 1 and 100
    and course_id ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
  ),
  status text not null check (status in ('in_progress', 'completed')),
  updated_at timestamptz not null default statement_timestamp(),
  primary key (user_id, course_id)
);

create function public.set_learning_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = statement_timestamp();
  return new;
end;
$$;

create trigger user_preferences_updated_at
before insert or update on public.user_preferences
for each row execute function public.set_learning_updated_at();

create trigger course_progress_updated_at
before insert or update on public.course_progress
for each row execute function public.set_learning_updated_at();

alter table public.user_preferences enable row level security;
alter table public.course_progress enable row level security;

create policy "preferences_select_own"
on public.user_preferences for select to authenticated
using ((select auth.uid()) = user_id);

create policy "preferences_insert_own"
on public.user_preferences for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "preferences_update_own"
on public.user_preferences for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "preferences_delete_own"
on public.user_preferences for delete to authenticated
using ((select auth.uid()) = user_id);

create policy "progress_select_own"
on public.course_progress for select to authenticated
using ((select auth.uid()) = user_id);

create policy "progress_insert_own"
on public.course_progress for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "progress_update_own"
on public.course_progress for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "progress_delete_own"
on public.course_progress for delete to authenticated
using ((select auth.uid()) = user_id);

create function public.clear_my_learning_data()
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.course_progress where user_id = (select auth.uid());
  delete from public.user_preferences where user_id = (select auth.uid());
$$;

create function public.export_my_learning_data()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'exported_at', statement_timestamp(),
    'role_track', (
      select role_track
      from public.user_preferences
      where user_id = (select auth.uid())
    ),
    'courses', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'course_id', course_id,
          'status', status,
          'updated_at', updated_at
        ) order by course_id
      )
      from public.course_progress
      where user_id = (select auth.uid())
    ), '[]'::jsonb)
  );
$$;

revoke all on public.user_preferences, public.course_progress from anon, authenticated, service_role;
grant select, insert, update, delete on public.user_preferences, public.course_progress to authenticated;
grant select on public.user_preferences, public.course_progress to service_role;
revoke all on function public.clear_my_learning_data() from public, anon;
grant execute on function public.clear_my_learning_data() to authenticated;
revoke all on function public.export_my_learning_data() from public, anon, service_role;
grant execute on function public.export_my_learning_data() to authenticated;

do $$
begin
  if has_table_privilege('authenticated', 'public.user_preferences', 'TRUNCATE')
     or has_table_privilege('authenticated', 'public.course_progress', 'TRUNCATE') then
    raise exception 'authenticated must not truncate learning tables';
  end if;
end;
$$;
