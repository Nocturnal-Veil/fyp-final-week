begin;

-- Follow-ups are appended to the end of the interview instead of after their parent.
-- Evaluation runs in the background, so inserting after the parent put the follow-up
-- in front of the question the learner was already answering.
create or replace function public.insert_follow_up_session_question(
  p_session_id uuid,
  p_parent_question_id uuid,
  p_question_id uuid,
  p_max_follow_ups integer,
  p_max_parent_follow_ups integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  ids uuid[];
  session_status public.interview_session_status;
  follow_up_count integer;
  parent_follow_up_count integer;
begin
  select question_ids, status into ids, session_status
  from public.interview_sessions
  where id = p_session_id
  for update;

  if ids is null or session_status <> 'in_progress' or p_max_follow_ups <= 0 then
    return false;
  end if;

  if not exists (
    select 1 from public.interview_session_questions
    where id = p_parent_question_id
      and session_id = p_session_id
      and parent_question_id is null
  ) or not exists (
    select 1 from public.interview_session_questions
    where id = p_question_id
      and session_id = p_session_id
      and parent_question_id = p_parent_question_id
  ) or p_question_id = any(ids) then
    return false;
  end if;

  if not exists (
    select 1 from public.session_answers
    where session_id = p_session_id and question_id = p_parent_question_id
  ) then
    return false;
  end if;

  select count(*) into follow_up_count
  from public.interview_session_questions
  where session_id = p_session_id
    and parent_question_id is not null
    and id <> p_question_id;

  select count(*) into parent_follow_up_count
  from public.interview_session_questions
  where session_id = p_session_id
    and parent_question_id = p_parent_question_id
    and id <> p_question_id;

  if follow_up_count >= p_max_follow_ups
    or parent_follow_up_count >= p_max_parent_follow_ups then
    return false;
  end if;

  if array_position(ids, p_parent_question_id) is null then
    return false;
  end if;

  update public.interview_sessions
  set question_ids = ids || p_question_id
  where id = p_session_id;
  return true;
end;
$$;

revoke all on function public.insert_follow_up_session_question(uuid, uuid, uuid, integer, integer)
  from public, anon, authenticated;
grant execute on function public.insert_follow_up_session_question(uuid, uuid, uuid, integer, integer)
  to service_role;

commit;
