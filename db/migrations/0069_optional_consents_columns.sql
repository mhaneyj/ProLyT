-- Optional, program-by-program permissions a family can give and take back: photo/film for training (existing),
-- promotional use of photos and the athlete's name, and text messages. The values are used by the next migration.
alter type consent_kind add value if not exists 'promo_release';
alter type consent_kind add value if not exists 'sms_opt_in';
alter table consents add column if not exists detail text check (detail is null or length(detail) <= 40); -- e.g. the number a text opt-in covers
