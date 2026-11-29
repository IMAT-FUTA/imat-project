-- Defect lifecycle: gate direct defects UPDATEs to the roles that may move
-- a defect (owner, admin, technical_officer, field_officer, works_dept).
-- Before this, the policy was "any logged-in member", so any member could
-- mark any defect Resolved from the client. All defect mutations now go
-- through the server actions in app/dashboard/defects/[id]/actions.ts,
-- which enforce the same role sets with the service-role client; this
-- policy is the defence-in-depth layer for any direct client call.
DROP POLICY IF EXISTS "Members can update defects" ON defects;
CREATE POLICY "Defect officers can update defects" ON defects FOR UPDATE
  USING (get_my_role() IN ('owner', 'admin', 'technical_officer', 'field_officer', 'works_dept'));
