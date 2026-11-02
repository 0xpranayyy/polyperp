-- Apply once to the dedicated builder analytics database using its migration
-- owner role, not the worker login. All statements are additive and preserve
-- existing receipt rows. The worker login needs SELECT on the mapping/receipt
-- tables, INSERT on mappings, and SELECT/UPDATE on ingestion state.

begin;

create table if not exists public.kol_builder_attribution_fingerprints (
  attribution_id uuid primary key,
  creator_id bigint not null,
  campaign_id bigint not null,
  link_id bigint not null,
  attributed_at timestamptz not null,
  trader_fingerprint text not null unique check (trader_fingerprint ~ '^[0-9a-f]{64}$'),
  synced_at timestamptz not null default now()
);

create index if not exists kol_builder_attribution_campaign_at
  on public.kol_builder_attribution_fingerprints(campaign_id, attributed_at);
create index if not exists kol_builder_attribution_creator_at
  on public.kol_builder_attribution_fingerprints(creator_id, attributed_at);
create index if not exists kol_builder_attribution_link_at
  on public.kol_builder_attribution_fingerprints(link_id, attributed_at);

alter table public.perps_builder_ingestion_state
  add column if not exists kol_mapping_synced_at timestamptz;
alter table public.perps_builder_ingestion_state
  add column if not exists kol_mapping_error text;
alter table public.perps_builder_ingestion_state
  add column if not exists kol_mapping_coverage_start timestamptz;
alter table public.perps_builder_ingestion_state
  add column if not exists receipt_coverage_start timestamptz;

commit;
