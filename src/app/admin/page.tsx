import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Loading, SubPage } from "@/components/app-shell";
import { sectionTitle } from "@/components/ui";
import { requirePlayer } from "@/lib/session";
import { AddPlayerForm, PlayerRow, type AdminPlayer } from "./forms";

export const metadata: Metadata = { title: "Joueurs · Badminton Résas" };

// Page des admins : ajouter un joueur, corriger son adresse, le désactiver, nommer les admins.
export default function AdminPage() {
  return (
    <SubPage back="/profil" title="Joueurs">
      <Suspense fallback={<Loading variant="form" />}>
        <Players />
      </Suspense>
    </SubPage>
  );
}

async function Players() {
  const { userId, db } = await requirePlayer();
  const [{ admin }] = await db<{ admin: boolean }>`select public.is_admin() as admin`;
  if (!admin) redirect("/profil");
  const players = await db<AdminPlayer>`select * from public.admin_players()`;
  const active = players.filter((p) => p.active);
  const inactive = players.filter((p) => !p.active);
  return (
    <>
      <AddPlayerForm />
      <section className="flex flex-col gap-2">
        <h2 className={sectionTitle}>Joueurs ({active.length})</h2>
        <ul className="flex flex-col border-t border-line">
          {active.map((p) => (
            <PlayerRow key={p.id} player={p} me={p.id === userId} />
          ))}
        </ul>
      </section>
      {inactive.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className={sectionTitle}>Désactivés ({inactive.length})</h2>
          <ul className="flex flex-col border-t border-line">
            {inactive.map((p) => (
              <PlayerRow key={p.id} player={p} me={p.id === userId} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
