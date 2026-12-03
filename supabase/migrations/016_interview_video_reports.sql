begin;

create table if not exists public.interview_video_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null references public.interview_sessions(id) on delete cascade,
  recording_id uuid not null,
  storage_path text not null unique,
  report_message text not null check (char_length(trim(report_message)) between 1 and 2000),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  duration_seconds integer not null check (duration_seconds >= 0),
  mime_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 104857600),
  status text not null default 'uploading' check (status in ('uploading', 'submitted')),
  created_at timestamptz not null default now(),
  unique (user_id, recording_id)
);

create index if not exists interview_video_reports_created_idx
  on public.interview_video_reports(created_at desc)
  where status = 'submitted';

alter table public.interview_video_reports enable row level security;
revoke all on public.interview_video_reports from anon, authenticated;
grant select, insert, update, delete on public.interview_video_reports to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'interview-video-reports',
  'interview-video-reports',
  false,
  104857600,
  array['video/webm', 'video/mp4', 'video/ogg', 'video/quicktime']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

commit;
