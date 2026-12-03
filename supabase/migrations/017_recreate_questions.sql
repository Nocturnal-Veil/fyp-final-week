-- Recreates public.questions, which was dropped directly in the database (no migration drops it).
-- PDF question generation, PDF sessions, PDF deletion and the admin bank/analytics screens still use it.
-- Schema = 003 + 005 + 009 + 010 + 013 combined. Safe to re-run.
-- session_answers.question_id references interview_session_questions since 014, so no FK repair is needed.


create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  document_id uuid references public.documents(id) on delete cascade,
  parent_question_id uuid references public.questions(id) on delete set null,
  difficulty text not null check (difficulty in ('beginner', 'intermediate', 'advanced')),
  prompt text not null check (char_length(trim(prompt)) > 0),
  reference_answer text not null check (char_length(trim(reference_answer)) > 0),
  -- [{"name":"Cache invalidation","keywords":["ttl"],"weight":30}]
  concepts jsonb not null default '[]'::jsonb check (jsonb_typeof(concepts) = 'array'),
  is_active boolean not null default true,
  source_bank text,
  source_question_id text,
  category text,
  field_slug text,
  competency text,
  evaluation_criteria text,
  counterquestion_text text,
  followup_expected_concepts jsonb check (jsonb_typeof(followup_expected_concepts) = 'array'),
  max_counterquestions integer not null default 1 check (max_counterquestions >= 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists questions_topic_active_idx on public.questions(topic_id) where is_active;
create index if not exists questions_document_idx on public.questions(document_id) where document_id is not null;
create index if not exists questions_parent_idx on public.questions(parent_question_id) where parent_question_id is not null;
create unique index if not exists questions_source_bank_question_uidx on public.questions (source_bank, source_question_id);
create index if not exists questions_source_bank_active_difficulty_idx
  on public.questions (source_bank, difficulty)
  where source_bank is not null and is_active;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists questions_set_updated_at on public.questions;
create trigger questions_set_updated_at
before update on public.questions
for each row execute procedure public.set_updated_at();

alter table public.questions enable row level security;
grant select, insert, update, delete on public.questions to authenticated;
grant select, insert, update, delete on public.questions to service_role;

-- No learner SELECT policy on purpose: reference answers stay server-only.
drop policy if exists "Admins manage questions" on public.questions;
create policy "Admins manage questions"
  on public.questions for all to authenticated using (public.is_admin()) with check (public.is_admin());

commit;

-- Make the Supabase API see the new table immediately.
notify pgrst, 'reload schema';
