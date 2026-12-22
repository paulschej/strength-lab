-- ============================================================================
-- Strength Lab — Supabase Postgres Schema & Strict Row-Level Security (RLS)
-- Run this script FIRST in Supabase -> SQL Editor
-- ============================================================================

-- 1. TABLES
create table if not exists public.exercises (
    id text primary key,
    user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    name text not null,
    type text not null check (type in ('Compound', 'Isolation')),
    modality text not null check (modality in ('Free Weight', 'Machine', 'Cable', 'Bodyweight')),
    displacement_m double precision not null default 0.45,
    k_bodyweight double precision not null default 0.0,
    efficiency_eta double precision not null default 0.22,
    eccentric_factor double precision not null default 1.3
);

create table if not exists public.exercise_muscles (
    id bigint generated always as identity primary key,
    user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    exercise_id text not null references public.exercises(id) on delete cascade,
    muscle_group text not null,
    isolated_muscle text not null,
    role text not null check (role in ('Primary', 'Secondary')),
    volume_factor double precision not null default 1.0 check (volume_factor > 0 and volume_factor <= 1.0),
    unique (user_id, exercise_id, isolated_muscle)
);

create table if not exists public.sessions (
    id text primary key,
    user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    date date not null,
    title text not null default '',
    bodyweight_kg double precision not null default 70.0,
    daily_bmr_kcal double precision not null default 1750.0,
    duration_min double precision not null default 60.0,
    start_time text not null default '',
    end_time text not null default '',
    notes text not null default '',
    created_at timestamptz not null default now()
);

create table if not exists public.set_logs (
    id bigint generated always as identity primary key,
    user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    session_id text not null references public.sessions(id) on delete cascade,
    exercise_id text not null references public.exercises(id) on delete restrict,
    set_num integer not null default 1,
    is_warmup boolean not null default false,
    weight_kg double precision not null default 0.0,
    input_unit text not null default 'kg' check (input_unit in ('kg', 'lb')),
    reps integer not null default 0,
    rir double precision not null default 2.0,
    rest_min double precision not null default 2.0,
    created_at timestamptz not null default now()
);

-- 2. INDEXES (Foreign keys + RLS user_id + date ordering)
create index if not exists idx_exercises_user on public.exercises(user_id);
create index if not exists idx_em_user_exercise on public.exercise_muscles(user_id, exercise_id);
create index if not exists idx_sessions_user_date on public.sessions(user_id, date desc);
create index if not exists idx_set_logs_user_session on public.set_logs(user_id, session_id);
create index if not exists idx_set_logs_user_exercise on public.set_logs(user_id, exercise_id);

-- 3. STRICT ROLE PRIVILEGES (Block anon completely; allow authenticated via RLS)
revoke all on public.exercises from anon;
revoke all on public.exercise_muscles from anon;
revoke all on public.sessions from anon;
revoke all on public.set_logs from anon;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.exercises to authenticated;
grant select, insert, update, delete on public.exercise_muscles to authenticated;
grant select, insert, update, delete on public.sessions to authenticated;
grant select, insert, update, delete on public.set_logs to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- 4. ENABLE ROW LEVEL SECURITY ON EVERY TABLE
alter table public.exercises enable row level security;
alter table public.exercise_muscles enable row level security;
alter table public.sessions enable row level security;
alter table public.set_logs enable row level security;

-- 5. RLS POLICIES (Using `TO authenticated` + `(select auth.uid()) = user_id`)
-- Exercises
drop policy if exists "exercises_select_own" on public.exercises;
create policy "exercises_select_own" on public.exercises
    for select to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "exercises_insert_own" on public.exercises;
create policy "exercises_insert_own" on public.exercises
    for insert to authenticated
    with check ((select auth.uid()) = user_id);

drop policy if exists "exercises_update_own" on public.exercises;
create policy "exercises_update_own" on public.exercises
    for update to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

drop policy if exists "exercises_delete_own" on public.exercises;
create policy "exercises_delete_own" on public.exercises
    for delete to authenticated
    using ((select auth.uid()) = user_id);

-- Exercise Muscles
drop policy if exists "em_select_own" on public.exercise_muscles;
create policy "em_select_own" on public.exercise_muscles
    for select to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "em_insert_own" on public.exercise_muscles;
create policy "em_insert_own" on public.exercise_muscles
    for insert to authenticated
    with check ((select auth.uid()) = user_id);

drop policy if exists "em_update_own" on public.exercise_muscles;
create policy "em_update_own" on public.exercise_muscles
    for update to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

drop policy if exists "em_delete_own" on public.exercise_muscles;
create policy "em_delete_own" on public.exercise_muscles
    for delete to authenticated
    using ((select auth.uid()) = user_id);

-- Sessions
drop policy if exists "sessions_select_own" on public.sessions;
create policy "sessions_select_own" on public.sessions
    for select to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "sessions_insert_own" on public.sessions;
create policy "sessions_insert_own" on public.sessions
    for insert to authenticated
    with check ((select auth.uid()) = user_id);

drop policy if exists "sessions_update_own" on public.sessions;
create policy "sessions_update_own" on public.sessions
    for update to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

drop policy if exists "sessions_delete_own" on public.sessions;
create policy "sessions_delete_own" on public.sessions
    for delete to authenticated
    using ((select auth.uid()) = user_id);

-- Set Logs
drop policy if exists "set_logs_select_own" on public.set_logs;
create policy "set_logs_select_own" on public.set_logs
    for select to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "set_logs_insert_own" on public.set_logs;
create policy "set_logs_insert_own" on public.set_logs
    for insert to authenticated
    with check ((select auth.uid()) = user_id);

drop policy if exists "set_logs_update_own" on public.set_logs;
create policy "set_logs_update_own" on public.set_logs
    for update to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

drop policy if exists "set_logs_delete_own" on public.set_logs;
create policy "set_logs_delete_own" on public.set_logs
    for delete to authenticated
    using ((select auth.uid()) = user_id);
