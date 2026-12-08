"use client";

import { useState } from "react";
import { useFormAction } from "@/components/use-form-action";
import { dangerText, errorText, inputClass, labelClass, primaryButton, quietButton, secondaryButton, textButton } from "@/components/ui";
import { addPlayer, updatePlayer, type AdminState } from "./actions";

export type AdminPlayer = {
  id: string;
  email: string;
  display_name: string;
  is_admin: boolean;
  active: boolean;
  created_at: string;
};

function Feedback({ state, pending }: { state: AdminState; pending: boolean }) {
  if (pending) return null;
  if (state.error)
    return (
      <p role="alert" className={errorText}>
        {state.error}
      </p>
    );
  if (state.done) return <p className="text-sm text-accent-ink">{state.done}</p>;
  return null;
}

// Le formulaire d'ajout n'apparaît qu'après un clic sur « Ajouter un joueur », et se referme
// une fois le joueur ajouté (il reste ouvert en cas d'erreur, avec la saisie).
export function AddPlayerForm() {
  const { state, pending, onSubmit } = useFormAction<AdminState>(addPlayer, {});
  // État de l'action au moment de l'ouverture : un ajout réussi depuis referme le formulaire.
  const [openedAt, setOpenedAt] = useState<AdminState | null>(null);
  const open = openedAt !== null && !(state.done && state !== openedAt);
  if (!open)
    return (
      <div className="flex flex-col gap-2">
        <button type="button" onClick={() => setOpenedAt(state)} className={primaryButton}>
          Ajouter un joueur
        </button>
        {openedAt !== null && <Feedback state={state} pending={pending} />}
      </div>
    );
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <label className={labelClass}>
        Adresse e-mail du nouveau joueur
        <input name="email" type="email" required maxLength={320} autoComplete="off" autoFocus className={inputClass} />
      </label>
      <label className={labelClass}>
        Nom affiché (facultatif : sinon le début de l&apos;adresse)
        <input name="display_name" maxLength={40} autoComplete="off" className={inputClass} />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input name="invite" type="checkbox" defaultChecked className="size-4" />
        Lui envoyer un e-mail avec le lien du site
      </label>
      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} className={`${primaryButton} flex-1`}>
          {pending ? "…" : "Ajouter le joueur"}
        </button>
        <button type="button" onClick={() => setOpenedAt(null)} className={quietButton}>
          Annuler
        </button>
      </div>
      <Feedback state={state} pending={pending} />
    </form>
  );
}

// Une ligne par joueur. Les boutons envoient le même formulaire avec une intention différente.
export function PlayerRow({ player, me }: { player: AdminPlayer; me: boolean }) {
  const { state, pending, onSubmit } = useFormAction<AdminState>(updatePlayer, {});
  const confirm = (message: string) => (e: React.MouseEvent) => {
    if (!window.confirm(message)) e.preventDefault();
  };
  const name = player.display_name;
  return (
    <li className="border-b border-line py-2">
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center gap-2">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">
              {name}
              {me && <span className="text-muted"> (vous)</span>}
            </span>
            <span className="block truncate text-sm text-muted">{player.email}</span>
          </span>
          {player.is_admin && <span className="rounded-full bg-chip px-2 py-0.5 text-xs font-medium">Admin</span>}
        </summary>
        <form onSubmit={onSubmit} className="flex flex-col gap-3 pt-2 pb-1">
          <input type="hidden" name="player" value={player.id} />
          <label className={labelClass}>
            Adresse e-mail
            <span className="flex gap-2">
              <input name="email" type="email" maxLength={320} defaultValue={player.email} aria-label={`Adresse e-mail de ${name}`} className={inputClass} />
              <button type="submit" name="intent" value="email" disabled={pending} className={secondaryButton}>
                Enregistrer
              </button>
            </span>
          </label>
          <div className="flex flex-wrap gap-x-5">
            {player.active && !player.is_admin && (
              <button
                type="submit"
                name="intent"
                value="make-admin"
                disabled={pending}
                className={textButton}
                onClick={confirm(`Nommer ${name} admin ? Il pourra ajouter, modifier et désactiver des joueurs, et nommer d'autres admins.`)}
              >
                Nommer admin
              </button>
            )}
            {player.is_admin && (
              <button
                type="submit"
                name="intent"
                value="remove-admin"
                disabled={pending}
                className={textButton}
                onClick={confirm(me ? "Vous retirer le rôle d'admin ? Vous n'aurez plus accès à cette page." : `Retirer le rôle d'admin à ${name} ?`)}
              >
                {me ? "Ne plus être admin" : "Retirer le rôle d'admin"}
              </button>
            )}
            {player.active && !me && (
              <button
                type="submit"
                name="intent"
                value="deactivate"
                disabled={pending}
                className={dangerText}
                onClick={confirm(`Désactiver ${name} ? Il ne pourra plus se connecter. Ses sessions et ses comptes sont gardés.`)}
              >
                Désactiver
              </button>
            )}
            {!player.active && (
              <button type="submit" name="intent" value="activate" disabled={pending} className={textButton}>
                Réactiver
              </button>
            )}
          </div>
          <Feedback state={state} pending={pending} />
        </form>
      </details>
    </li>
  );
}
