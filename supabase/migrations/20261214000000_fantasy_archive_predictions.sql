-- Keep the existing ownership policies and require a current season for writes by signed-in
-- clients. Historical picks remain readable, and the authorized grading RPCs run as their owner.
CREATE POLICY "Fantasy inserts require the current season"
ON public.predictions AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (EXISTS (
  SELECT 1 FROM public.matches m JOIN public.seasons s ON s.id = m.season_id
  WHERE m.id = predictions.match_id AND s.is_current
));

-- Check both versions of the row so an update cannot move a historical pick into the current
-- season or move a current pick to an archive.
CREATE POLICY "Fantasy updates require the current season"
ON public.predictions AS RESTRICTIVE FOR UPDATE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.matches m JOIN public.seasons s ON s.id = m.season_id
  WHERE m.id = predictions.match_id AND s.is_current
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.matches m JOIN public.seasons s ON s.id = m.season_id
  WHERE m.id = predictions.match_id AND s.is_current
));
