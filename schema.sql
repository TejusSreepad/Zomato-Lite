-- Zomato-Lite (shown as "Zomato-Lite") schema. Safe to run repeatedly on an existing Neon database.
create table if not exists restaurants(
  id serial primary key,
  name text not null unique,
  cuisine text not null,
  area text not null,
  dishes text[] not null default '{}',
  order_url text
);
alter table restaurants add column if not exists dishes text[] not null default '{}';
alter table restaurants add column if not exists order_url text;

create table if not exists reviews(
  id serial primary key,
  restaurant_id int not null references restaurants(id) on delete cascade,
  author text not null,
  rating int not null check(rating between 1 and 5),
  comment text not null default '',
  media text[] not null default '{}',
  helpful int not null default 0,
  reports int not null default 0,
  ip_hash text,
  created_at timestamptz not null default now()
);
alter table reviews add column if not exists visitor_key text;
alter table reviews add column if not exists verified boolean not null default false;
alter table reviews add column if not exists verification_status text not null default 'none';
alter table reviews add column if not exists edited_at timestamptz;
alter table reviews add column if not exists visit_type text not null default 'delivery';
alter table reviews add column if not exists order_key text;
alter table reviews add column if not exists taste int;
alter table reviews add column if not exists quantity int;
alter table reviews add column if not exists packaging int;
alter table reviews add column if not exists delivery int;
alter table reviews add column if not exists value int;
alter table reviews add column if not exists dishes text[] not null default '{}';
-- Remove legacy phone-sign-in columns/indexes.
alter table reviews drop column if exists user_id;
drop index if exists one_review_per_user_restaurant_day;
drop index if exists one_review_per_order;
drop index if exists reviews_by_user;

create table if not exists verification_proofs(
  id serial primary key,
  review_id int not null references reviews(id) on delete cascade,
  visitor_key text,
  image_data text, -- cleared to NULL as soon as a moderator approves or rejects
  status text not null default 'pending',
  note text not null default '',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
alter table verification_proofs add column if not exists visitor_key text;
alter table verification_proofs drop column if exists user_id;

create table if not exists review_votes(
  review_id int not null references reviews(id) on delete cascade,
  voter_key text,
  kind text not null check(kind in ('helpful','report')),
  created_at timestamptz not null default now()
);
alter table review_votes add column if not exists voter_key text;
alter table review_votes drop column if exists user_id;
alter table review_votes drop constraint if exists review_votes_pkey;
drop table if exists otps;
drop table if exists sessions;
drop table if exists users;

create index if not exists reviews_by_restaurant on reviews(restaurant_id, created_at desc);
create index if not exists proofs_by_status on verification_proofs(status, created_at desc);
create unique index if not exists one_review_per_visitor_restaurant_day
  on reviews(visitor_key, restaurant_id, ((created_at at time zone 'utc')::date))
  where visitor_key is not null;
create unique index if not exists one_review_per_visitor_order
  on reviews(visitor_key, order_key)
  where visitor_key is not null and order_key is not null and order_key <> '';
create unique index if not exists one_vote_per_visitor
  on review_votes(review_id, voter_key, kind)
  where voter_key is not null;

insert into restaurants(name, cuisine, area, dishes) values
  ('Punjab Spice House (sample)','North Indian','Model Town',array['Butter Chicken','Paneer Tikka','Naan']),
  ('Biryani Junction (sample)','Biryani','Sarabha Nagar',array['Chicken Biryani','Paneer Biryani','Raita']),
  ('Cafe Neem (sample)','Cafe','BRS Nagar',array['Cold Coffee','Paneer Tikka Sandwich','Brownies'])
on conflict (name) do nothing;
update restaurants set dishes=array['Butter Chicken','Paneer Tikka','Naan'] where name='Punjab Spice House (sample)' and cardinality(dishes)=0;
update restaurants set dishes=array['Chicken Biryani','Paneer Biryani','Raita'] where name='Biryani Junction (sample)' and cardinality(dishes)=0;
update restaurants set dishes=array['Cold Coffee','Paneer Tikka Sandwich','Brownies'] where name='Cafe Neem (sample)' and cardinality(dishes)=0;
