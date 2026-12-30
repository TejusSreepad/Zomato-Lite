-- truebite (Zomato-Lite) schema. Safe to run repeatedly on an existing Neon database.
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

create table if not exists users(
  id serial primary key,
  phone text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists otps(
  id serial primary key,
  phone text not null,
  code_hash text not null,
  ip_hash text,
  attempts int not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table otps add column if not exists ip_hash text;

create table if not exists sessions(
  token_hash text primary key,
  user_id int not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists reviews(
  id serial primary key,
  restaurant_id int not null references restaurants(id) on delete cascade,
  user_id int references users(id) on delete set null,
  author text not null,
  rating int not null check(rating between 1 and 5),
  comment text not null default '',
  media text[] not null default '{}',
  helpful int not null default 0,
  reports int not null default 0,
  ip_hash text,
  created_at timestamptz not null default now()
);
alter table reviews add column if not exists user_id int references users(id) on delete set null;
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

create table if not exists verification_proofs(
  id serial primary key,
  review_id int not null references reviews(id) on delete cascade,
  user_id int not null references users(id) on delete cascade,
  image_data text, -- cleared to NULL as soon as a moderator approves or rejects
  status text not null default 'pending',
  note text not null default '',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
alter table verification_proofs alter column image_data drop not null;

create table if not exists review_votes(
  review_id int not null references reviews(id) on delete cascade,
  user_id int not null references users(id) on delete cascade,
  kind text not null check(kind in ('helpful','report')),
  created_at timestamptz not null default now(),
  primary key(review_id, user_id, kind)
);

create index if not exists reviews_by_restaurant on reviews(restaurant_id, created_at desc);
create index if not exists reviews_by_user on reviews(user_id, created_at desc);
create index if not exists proofs_by_status on verification_proofs(status, created_at desc);
create index if not exists sessions_by_user on sessions(user_id);
create index if not exists otps_by_phone on otps(phone, created_at desc);

-- One review per user per restaurant per day.
create unique index if not exists one_review_per_user_restaurant_day
  on reviews(user_id, restaurant_id, ((created_at at time zone 'utc')::date))
  where user_id is not null;
-- One review per order (bill / order id), when supplied.
create unique index if not exists one_review_per_order
  on reviews(user_id, order_key)
  where user_id is not null and order_key is not null and order_key <> '';

insert into restaurants(name, cuisine, area, dishes) values
  ('Punjab Spice House (sample)','North Indian','Model Town',array['Butter Chicken','Paneer Tikka','Naan']),
  ('Biryani Junction (sample)','Biryani','Sarabha Nagar',array['Chicken Biryani','Paneer Biryani','Raita']),
  ('Cafe Neem (sample)','Cafe','BRS Nagar',array['Cold Coffee','Paneer Tikka Sandwich','Brownies'])
on conflict (name) do nothing;
update restaurants set dishes=array['Butter Chicken','Paneer Tikka','Naan'] where name='Punjab Spice House (sample)' and cardinality(dishes)=0;
update restaurants set dishes=array['Chicken Biryani','Paneer Biryani','Raita'] where name='Biryani Junction (sample)' and cardinality(dishes)=0;
update restaurants set dishes=array['Cold Coffee','Paneer Tikka Sandwich','Brownies'] where name='Cafe Neem (sample)' and cardinality(dishes)=0;
