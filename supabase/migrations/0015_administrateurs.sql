-- Administrateurs : des joueurs qui gèrent les comptes depuis la page « Joueurs » (/admin).
--
-- Avant, un joueur s'ajoutait à la main en SQL (insert into auth.users). Désormais, un admin peut,
-- depuis le site :
--   - ajouter un joueur (adresse e-mail et nom) ;
--   - corriger l'adresse e-mail d'un joueur ;
--   - désactiver un joueur (il ne peut plus se connecter, ses sessions ouvertes sont fermées), puis
--     le réactiver. On ne supprime jamais un joueur : ses sessions et ses comptes restent justes ;
--   - nommer un autre joueur admin, retirer un admin ou se retirer lui-même.
-- La base refuse de retirer le dernier admin (par retrait ou par désactivation) : il reste
-- toujours quelqu'un pour gérer les joueurs.
--
-- Les admins ne sont pas une colonne de profiles : chaque joueur peut modifier son propre profil
-- et pourrait s'y nommer admin. La table admins n'est écrite que par les fonctions ci-dessous,
-- qui vérifient que celui qui appelle est admin.
--
-- Le premier admin se nomme en SQL, en postgres (l'adresse ne doit pas figurer dans ce repo public) :
--   insert into public.admins (user_id) select id from auth.users where lower(email) = 'nom@exemple.fr';

create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now(),
  added_by uuid references auth.users (id) on delete set null
);

alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
-- Tout joueur peut voir qui est admin (pour savoir à qui demander l'ajout d'un joueur).
grant select on public.admins to authenticated;
create policy "admins: lecture" on public.admins for select to authenticated using (true);

-- Le joueur connecté est-il admin ?
create function public.is_admin()
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;

-- Refuse l'appel si le joueur connecté n'est pas admin. Le verrou empêche deux admins de se
-- retirer l'un l'autre en même temps (il ne resterait alors plus personne).
create function public.require_admin()
returns uuid
language plpgsql
security definer set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  lock table public.admins in share row exclusive mode;
  if v_me is null or not exists (select 1 from public.admins where user_id = v_me) then
    raise exception 'Réservé aux administrateurs' using errcode = '42501';
  end if;
  return v_me;
end;
$$;

-- Adresse e-mail nettoyée et vérifiée (forme simple : quelque chose@domaine.extension).
create function public.clean_email(p_email text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if char_length(v_email) > 320 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Adresse e-mail invalide' using errcode = '22023';
  end if;
  return v_email;
end;
$$;

-- Liste des joueurs avec leur adresse, pour les admins seulement (auth.users reste fermée aux joueurs).
create function public.admin_players()
returns table (
  id uuid,
  email text,
  display_name text,
  is_admin boolean,
  active boolean,
  created_at timestamptz
)
language plpgsql
security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
    select u.id, u.email, p.display_name,
           exists (select 1 from public.admins a where a.user_id = u.id),
           u.deleted_at is null and (u.banned_until is null or u.banned_until < now()),
           u.created_at
    from auth.users u
    join public.profiles p on p.id = u.id
    order by lower(p.display_name), u.created_at;
end;
$$;

-- Ajoute un joueur. Son profil est créé par le déclencheur on_auth_user_created (0001_init.sql),
-- avec le nom donné, ou le début de l'adresse si le nom est vide.
create function public.admin_add_player(p_email text, p_display_name text)
returns uuid
language plpgsql
security definer set search_path = ''
as $$
declare
  v_email text := public.clean_email(p_email);
  v_name text := nullif(btrim(coalesce(p_display_name, '')), '');
  v_id uuid;
begin
  perform public.require_admin();
  if char_length(v_name) > 40 then
    raise exception 'Nom trop long (40 caractères maximum)' using errcode = '22023';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Cette adresse est déjà celle d''un joueur' using errcode = '23505';
  end if;
  insert into auth.users (email, raw_user_meta_data)
  values (v_email, case when v_name is null then '{}'::jsonb else jsonb_build_object('display_name', v_name) end)
  returning id into v_id;
  return v_id;
end;
$$;

-- Corrige l'adresse d'un joueur. Ses demandes de connexion en cours et ses sessions ouvertes sont
-- fermées : si l'ancienne adresse était une erreur, celui qui la lisait n'a plus accès au compte.
create function public.admin_set_email(p_player uuid, p_email text)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_email text := public.clean_email(p_email);
begin
  perform public.require_admin();
  if exists (select 1 from auth.users where lower(email) = v_email and id <> p_player) then
    raise exception 'Cette adresse est déjà celle d''un joueur' using errcode = '23505';
  end if;
  update auth.users set email = v_email where id = p_player and lower(email) <> v_email;
  if found then
    delete from public.login_tokens where user_id = p_player;
    delete from public.auth_sessions where user_id = p_player;
  end if;
end;
$$;

-- Retire le rôle d'admin, sauf au dernier admin. Appelée avec le verrou de require_admin().
create function public.remove_admin(p_player uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.admins where user_id = p_player)
     and (select count(*) from public.admins) <= 1 then
    raise exception 'Il faut garder au moins un administrateur' using errcode = '23514';
  end if;
  delete from public.admins where user_id = p_player;
end;
$$;

-- Nomme un joueur actif admin, ou lui retire ce rôle (y compris à soi-même).
create function public.admin_set_admin(p_player uuid, p_admin boolean)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_me uuid := public.require_admin();
begin
  if p_admin then
    if not exists (
      select 1 from auth.users
      where id = p_player and deleted_at is null and (banned_until is null or banned_until < now())
    ) then
      raise exception 'Joueur introuvable ou désactivé' using errcode = '22023';
    end if;
    insert into public.admins (user_id, added_by) values (p_player, v_me) on conflict (user_id) do nothing;
  else
    perform public.remove_admin(p_player);
  end if;
end;
$$;

-- Désactive un joueur (plus de connexion possible, sessions ouvertes fermées, plus admin) ou le
-- réactive. Un admin ne peut pas se désactiver lui-même.
create function public.admin_set_active(p_player uuid, p_active boolean)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_me uuid := public.require_admin();
begin
  if not exists (select 1 from auth.users where id = p_player) then
    raise exception 'Joueur introuvable' using errcode = '22023';
  end if;
  if p_active then
    update auth.users set banned_until = null, deleted_at = null where id = p_player;
  else
    if p_player = v_me then
      raise exception 'Vous ne pouvez pas désactiver votre propre compte' using errcode = '22023';
    end if;
    perform public.remove_admin(p_player);
    update auth.users set banned_until = 'infinity' where id = p_player;
    delete from public.login_tokens where user_id = p_player;
    delete from public.auth_sessions where user_id = p_player;
  end if;
end;
$$;

-- Droits : les fonctions « admin_ » et is_admin() pour les joueurs connectés (elles vérifient
-- elles-mêmes le rôle d'admin), les fonctions internes pour personne.
revoke execute on function public.is_admin(), public.require_admin(), public.clean_email(text),
  public.admin_players(), public.admin_add_player(text, text), public.admin_set_email(uuid, text),
  public.remove_admin(uuid), public.admin_set_admin(uuid, boolean), public.admin_set_active(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.is_admin(), public.admin_players(), public.admin_add_player(text, text),
  public.admin_set_email(uuid, text), public.admin_set_admin(uuid, boolean), public.admin_set_active(uuid, boolean)
  to authenticated;
