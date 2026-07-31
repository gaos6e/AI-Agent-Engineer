# Local rollback

The first migration is intentionally reversible only by an explicit local or
hosted migration. Before rollback, export any user-requested learning data.
Then run the following SQL in one transaction:

```sql
begin;
drop function if exists public.export_my_learning_data();
drop function if exists public.clear_my_learning_data();
drop table if exists public.course_progress;
drop table if exists public.user_preferences;
drop function if exists public.set_learning_updated_at();
commit;
```

Do not run this against a hosted project without a fresh export and explicit
approval: it permanently removes all saved role preferences and progress.
