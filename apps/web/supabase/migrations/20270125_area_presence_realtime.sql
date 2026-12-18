-- A malformed or unrelated topic yields NULL, never an invalid UUID cast.
create policy area_presence_select on realtime.messages for select to authenticated
  using (
    extension = 'presence' and private.has_membership_access(
      substring((select realtime.topic()) from
        '^area-presence:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$')::uuid
    )
  );
create policy area_presence_insert on realtime.messages for insert to authenticated
  with check (
    extension = 'presence' and private.has_membership_access(
      substring((select realtime.topic()) from
        '^area-presence:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$')::uuid
    )
  );
