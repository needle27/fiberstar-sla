-- Index untuk cek duplikat nomor tiket (lib/store.ts: findIncidentsByTicketNumbers).
-- Ekspresi harus identik dengan yang dipakai query agar planner memakai index ini.
create index if not exists incidents_namespace_ticket_norm_idx
  on incidents (namespace, (upper(btrim(ticket, E' \t\r\n'))));
