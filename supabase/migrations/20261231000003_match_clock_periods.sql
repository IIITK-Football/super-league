-- The match clock in seconds, with periods, injury time and extra time.
--
-- The clock is stored as the exact instant the current period last started running (period_started_at, null while
-- paused or in a break) plus the seconds already played in it before that (period_elapsed_seconds, to the
-- millisecond). Every screen computes the time from these two, with its own offset from the server's clock, so no
-- screen drifts and a pause keeps every second. The scorer sets the half length per match (half_minutes) and, at a
-- level full time, what follows (after_level). Injury time needs no input: the clock runs on past the half length.
-- added_minutes is only the board's announced figure.
--
-- One writer: public.match_clock, for a dictator or the match's scorer. Clients cannot update these columns directly.
-- matches.minute stays as a cache for older readers ("67'", "45+2'", "HT", "FT"); a trigger writes it from the clock.

ALTER TABLE public.matches
  ADD COLUMN period text NOT NULL DEFAULT 'not_started'
    CONSTRAINT matches_period_check CHECK (period IN ('not_started', 'first_half', 'half_time', 'second_half',
      'full_time_pending', 'extra_first', 'extra_break', 'extra_second', 'penalties', 'finished')),
  ADD COLUMN half_minutes smallint NOT NULL DEFAULT 45 CONSTRAINT matches_half_minutes_check CHECK (half_minutes BETWEEN 1 AND 60),
  ADD COLUMN extra_half_minutes smallint CONSTRAINT matches_extra_half_minutes_check CHECK (extra_half_minutes BETWEEN 1 AND 30),
  ADD COLUMN after_level text CONSTRAINT matches_after_level_check CHECK (after_level IN ('extra_time', 'extra_time_then_penalties', 'penalties')),
  ADD COLUMN added_minutes smallint CONSTRAINT matches_added_minutes_check CHECK (added_minutes BETWEEN 0 AND 30),
  ADD COLUMN period_started_at timestamptz,
  ADD COLUMN period_elapsed_seconds numeric(9,3) NOT NULL DEFAULT 0
    CONSTRAINT matches_period_elapsed_check CHECK (period_elapsed_seconds >= 0 AND period_elapsed_seconds < 36000);

-- Only a playing period runs; extra time has its length.
ALTER TABLE public.matches
  ADD CONSTRAINT matches_clock_runs_in_play CHECK (period_started_at IS NULL
    OR period IN ('first_half', 'second_half', 'extra_first', 'extra_second')),
  ADD CONSTRAINT matches_extra_has_length CHECK (period NOT IN ('extra_first', 'extra_break', 'extra_second')
    OR extra_half_minutes IS NOT NULL);

-- The minute and added minute a period's elapsed seconds stand for: the first minute is 1', and past the period's
-- length it is the length plus the added minute (45+1' from 45:00). Breaks and the shoot-out have none.
CREATE FUNCTION public.clock_minute(p_period text, p_half integer, p_extra integer, p_elapsed numeric)
RETURNS integer[]
LANGUAGE sql IMMUTABLE
SET search_path TO ''
AS $$
  WITH p AS (
    SELECT CASE p_period WHEN 'first_half' THEN 0 WHEN 'second_half' THEN p_half
             WHEN 'extra_first' THEN 2 * p_half WHEN 'extra_second' THEN 2 * p_half + coalesce(p_extra, 0) END AS base,
           CASE WHEN p_period IN ('first_half', 'second_half') THEN p_half ELSE coalesce(p_extra, 0) END AS len,
           floor(greatest(p_elapsed, 0) / 60)::integer AS whole
  )
  SELECT CASE WHEN base IS NULL THEN NULL
              WHEN whole < len THEN ARRAY[base + whole + 1, NULL]
              ELSE ARRAY[base + len, least(whole - len + 1, 30)] END
  FROM p
$$;

-- The seconds played in the current period at an instant.
CREATE FUNCTION public.clock_elapsed(p_started timestamptz, p_elapsed numeric, p_at timestamptz)
RETURNS numeric
LANGUAGE sql IMMUTABLE
SET search_path TO ''
AS $$
  SELECT round(p_elapsed + CASE WHEN p_started IS NULL THEN 0
                                ELSE greatest(extract(epoch FROM p_at - p_started), 0) END, 3)
$$;

-- Backfill from the old clock: completed matches are finished, live ones keep the minute reached.
WITH old AS (
  SELECT id, status, minute, timer_start_time,
         coalesce(timer_calibration, 0) * 60
           + CASE WHEN timer_start_time IS NULL THEN 0 ELSE greatest(extract(epoch FROM now() - timer_start_time), 0) END AS total
  FROM public.matches
)
UPDATE public.matches m SET
  period = CASE WHEN o.status = 'completed' THEN 'finished'
                WHEN o.status <> 'live' THEN 'not_started'
                WHEN o.minute = 'HT' THEN 'half_time'
                WHEN o.total < 45 * 60 THEN 'first_half'
                ELSE 'second_half' END,
  period_elapsed_seconds = CASE WHEN o.status <> 'live' OR o.minute = 'HT' THEN 0
                                WHEN o.total < 45 * 60 THEN round(o.total::numeric, 3)
                                ELSE least(round((o.total - 45 * 60)::numeric, 3), 35999) END,
  period_started_at = CASE WHEN o.status = 'live' AND o.minute <> 'HT' AND o.timer_start_time IS NOT NULL THEN now() END
FROM old o WHERE o.id = m.id;

-- The cache for older readers, and the status kept in step: a completed match is finished, and a reopened one
-- returns to full time.
CREATE FUNCTION public.matches_clock_cache()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  at integer[];
BEGIN
  IF NEW.status = 'completed' AND NEW.period <> 'finished' THEN
    NEW.period_elapsed_seconds := public.clock_elapsed(NEW.period_started_at, NEW.period_elapsed_seconds, now());
    NEW.period_started_at := NULL;
    NEW.period := 'finished';
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'completed' AND NEW.status <> 'completed' AND NEW.period = 'finished' THEN
    NEW.period := 'full_time_pending';
  END IF;

  IF NEW.period = 'not_started' THEN
    RETURN NEW;
  END IF;
  NEW.minute := CASE NEW.period
    WHEN 'half_time' THEN 'HT'
    WHEN 'extra_break' THEN 'ET HT'
    WHEN 'penalties' THEN 'Pens'
    WHEN 'full_time_pending' THEN 'FT'
    WHEN 'finished' THEN 'FT'
    ELSE NULL END;
  IF NEW.minute IS NULL THEN
    at := public.clock_minute(NEW.period, NEW.half_minutes, NEW.extra_half_minutes,
            public.clock_elapsed(NEW.period_started_at, NEW.period_elapsed_seconds, now()));
    NEW.minute := at[1] || coalesce('+' || at[2], '') || '''';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER matches_clock_cache BEFORE INSERT OR UPDATE ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.matches_clock_cache();

-- The one writer of the clock. p_at is when the scorer acted (their phone's time corrected to the server's), so an
-- action sent late from a lost connection still lands at the right second; it is kept within the last six hours and
-- never later than now, nor before the period started.
--   start         {half_minutes?}  kick off the first half, the second half, or the second half of extra time
--   pause, resume                  stop and restart the running period
--   set_clock     {seconds}        correct the seconds played in this period
--   end                            half time; full time; extra time's break; the end of extra time
--   choose        {choice, extra_half_minutes?}  at a level full time: extra_time, extra_time_then_penalties, penalties
--   added         {minutes}        the board's announced added time (null clears it)
--   half_minutes  {minutes}        the half length
CREATE FUNCTION public.match_clock(p_match uuid, p_action text, p_args jsonb DEFAULT '{}'::jsonb, p_at timestamptz DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  m public.matches%ROWTYPE;
  at timestamptz;
  elapsed numeric;
  mins integer[];
  n integer;
  playing boolean;
  level boolean;
  choice text;
BEGIN
  IF NOT public.can_score(p_match) THEN
    RAISE EXCEPTION 'Only a dictator or this match''s scorer runs its clock' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO m FROM public.matches WHERE id = p_match FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  IF m.result_kind <> 'played' THEN
    RAISE EXCEPTION 'This match has an awarded result and no clock' USING ERRCODE = '23514';
  END IF;

  at := least(now(), greatest(coalesce(p_at, now()), now() - interval '6 hours', coalesce(m.period_started_at, '-infinity')));
  elapsed := public.clock_elapsed(m.period_started_at, m.period_elapsed_seconds, at);
  playing := m.period IN ('first_half', 'second_half', 'extra_first', 'extra_second');
  level := m.home_score IS NOT DISTINCT FROM m.away_score;

  CASE p_action
  WHEN 'start' THEN
    IF m.period = 'not_started' THEN
      n := coalesce((p_args->>'half_minutes')::integer, m.half_minutes);
      IF n NOT BETWEEN 1 AND 60 THEN
        RAISE EXCEPTION 'A half is from 1 to 60 minutes' USING ERRCODE = '22023';
      END IF;
      UPDATE public.matches SET period = 'first_half', half_minutes = n, period_started_at = at,
        period_elapsed_seconds = 0, added_minutes = NULL, status = 'live' WHERE id = p_match;
    ELSIF m.period IN ('half_time', 'extra_break') THEN
      UPDATE public.matches SET period = CASE m.period WHEN 'half_time' THEN 'second_half' ELSE 'extra_second' END,
        period_started_at = at, period_elapsed_seconds = 0, added_minutes = NULL, status = 'live' WHERE id = p_match;
    ELSE
      RAISE EXCEPTION 'There is no period to start now' USING ERRCODE = '22023';
    END IF;

  WHEN 'pause' THEN
    IF NOT playing OR m.period_started_at IS NULL THEN
      RAISE EXCEPTION 'The clock is not running' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET period_started_at = NULL, period_elapsed_seconds = elapsed WHERE id = p_match;

  WHEN 'resume' THEN
    IF NOT playing OR m.period_started_at IS NOT NULL THEN
      RAISE EXCEPTION 'The clock is not paused' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET period_started_at = at, status = 'live' WHERE id = p_match;

  WHEN 'set_clock' THEN
    n := (p_args->>'seconds')::integer;
    IF NOT playing THEN
      RAISE EXCEPTION 'The clock can be corrected only during a period' USING ERRCODE = '22023';
    END IF;
    IF n IS NULL OR n < 0 OR n >= 36000 THEN
      RAISE EXCEPTION 'Enter the seconds played in this period' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET period_elapsed_seconds = n,
      period_started_at = CASE WHEN m.period_started_at IS NULL THEN NULL ELSE at END WHERE id = p_match;

  WHEN 'end' THEN
    IF NOT playing THEN
      RAISE EXCEPTION 'There is no period to end now' USING ERRCODE = '22023';
    END IF;
    IF m.period = 'first_half' AND NOT EXISTS (SELECT 1 FROM public.match_events e
         WHERE e.match_id = p_match AND e.kind = 'half_time' AND e.voided_at IS NULL) THEN
      mins := public.clock_minute(m.period, m.half_minutes, m.extra_half_minutes, elapsed);
      INSERT INTO public.match_events (id, match_id, team_id, kind, minute, added_minute)
        VALUES (gen_random_uuid(), p_match, NULL, 'half_time', mins[1], mins[2]);
    END IF;
    UPDATE public.matches SET period_started_at = NULL, period_elapsed_seconds = elapsed, added_minutes = NULL,
      period = CASE m.period
        WHEN 'first_half' THEN 'half_time'
        WHEN 'extra_first' THEN 'extra_break'
        WHEN 'extra_second' THEN CASE WHEN level AND m.after_level = 'extra_time_then_penalties' THEN 'penalties'
                                      ELSE 'full_time_pending' END
        ELSE 'full_time_pending' END
      WHERE id = p_match;

  WHEN 'choose' THEN
    choice := p_args->>'choice';
    IF m.period <> 'full_time_pending' THEN
      RAISE EXCEPTION 'Extra time or penalties are chosen at full time' USING ERRCODE = '22023';
    END IF;
    IF NOT level THEN
      RAISE EXCEPTION 'The score is not level; finish the match instead' USING ERRCODE = '23514';
    END IF;
    IF choice IN ('extra_time', 'extra_time_then_penalties') THEN
      IF m.after_level IN ('extra_time', 'extra_time_then_penalties') THEN
        RAISE EXCEPTION 'Extra time was already played; go to penalties or finish' USING ERRCODE = '23514';
      END IF;
      n := coalesce((p_args->>'extra_half_minutes')::integer, m.extra_half_minutes, 15);
      IF n NOT BETWEEN 1 AND 30 THEN
        RAISE EXCEPTION 'A half of extra time is from 1 to 30 minutes' USING ERRCODE = '22023';
      END IF;
      UPDATE public.matches SET period = 'extra_first', extra_half_minutes = n, after_level = choice,
        period_started_at = NULL, period_elapsed_seconds = 0, added_minutes = NULL WHERE id = p_match;
    ELSIF choice = 'penalties' THEN
      UPDATE public.matches SET period = 'penalties', after_level = coalesce(m.after_level, 'penalties'),
        period_started_at = NULL WHERE id = p_match;
    ELSE
      RAISE EXCEPTION 'Choose extra_time, extra_time_then_penalties or penalties' USING ERRCODE = '22023';
    END IF;

  WHEN 'added' THEN
    n := (p_args->>'minutes')::integer;
    IF NOT playing THEN
      RAISE EXCEPTION 'Added time is announced during a period' USING ERRCODE = '22023';
    END IF;
    IF n IS NOT NULL AND n NOT BETWEEN 0 AND 30 THEN
      RAISE EXCEPTION 'Added time is from 0 to 30 minutes' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET added_minutes = n WHERE id = p_match;

  WHEN 'half_minutes' THEN
    n := (p_args->>'minutes')::integer;
    IF n IS NULL OR n NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'A half is from 1 to 60 minutes' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET half_minutes = n WHERE id = p_match;

  ELSE
    RAISE EXCEPTION 'Unknown clock action %', p_action USING ERRCODE = '22023';
  END CASE;
END;
$$;
REVOKE ALL ON FUNCTION public.match_clock(uuid, text, jsonb, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_clock(uuid, text, jsonb, timestamptz) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.clock_minute(text, integer, integer, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clock_minute(text, integer, integer, numeric) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.clock_elapsed(timestamptz, numeric, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clock_elapsed(timestamptz, numeric, timestamptz) TO authenticated, service_role;

-- The clock columns are written only through match_clock: the column-level UPDATE grant (20261202000000) names
-- columns one by one, so these new ones are not in it. The status and minute stay grantable as before.
