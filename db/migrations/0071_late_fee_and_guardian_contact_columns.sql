-- A parent's phone and mailing address (kept with the medical/emergency record so the same people can see it),
-- a program's optional late payment fee, and a consent kind for agreeing to it. Used by the next migration.
alter table medical_notes add column if not exists guardian_phone text check (guardian_phone is null or length(guardian_phone) <= 30);
alter table medical_notes add column if not exists guardian_street text check (guardian_street is null or length(guardian_street) <= 120);
alter table medical_notes add column if not exists guardian_city text check (guardian_city is null or length(guardian_city) <= 60);
alter table medical_notes add column if not exists guardian_state text check (guardian_state is null or length(guardian_state) <= 30);
alter table medical_notes add column if not exists guardian_zip text check (guardian_zip is null or length(guardian_zip) <= 12);
alter table orgs add column if not exists late_fee_cents integer check (late_fee_cents is null or late_fee_cents between 0 and 50000);
alter type consent_kind add value if not exists 'late_fee';
