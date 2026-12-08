"use server";

import { refresh } from "next/cache";
import { appOrigin } from "@/lib/app-url";
import { attempt, UUID } from "@/lib/db";
import { sendMail } from "@/lib/mail";
import { requirePlayer } from "@/lib/session";

// Actions de la page Joueurs (/admin). La base vérifie elle-même que le joueur connecté est admin
// (fonctions admin_… de 0015_administrateurs.sql) : ces actions ne font que transmettre.

export type AdminState = { error?: string; done?: string };

// Messages des refus prévus par la base, montrés tels quels ; toute autre erreur reste générique.
const KNOWN_ERRORS = new Set(["42501", "22023", "23505", "23514"]);
function errorMessage(error: Error, fallback: string) {
  const code = (error as { code?: string }).code;
  return code && KNOWN_ERRORS.has(code) ? error.message : fallback;
}

export async function addPlayer(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const { db } = await requirePlayer();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const name = String(formData.get("display_name") ?? "").trim();
  if (!email) return { error: "Indiquez l'adresse e-mail du joueur." };
  const { error } = await attempt(db`select public.admin_add_player(${email}, ${name})`);
  if (error) return { error: errorMessage(error, "Le joueur n'a pas pu être ajouté.") };
  refresh();
  if (formData.get("invite") !== "on") return { done: `${email} peut maintenant se connecter.` };

  const origin = await appOrigin();
  try {
    if (!origin) throw new Error("Adresse du site inconnue");
    await sendMail({
      to: email,
      subject: "Vous êtes inscrit sur Badminton Résas",
      text: [
        "Bonjour,",
        "",
        "Vous avez été ajouté à Badminton Résas, l'appli du groupe pour réserver les terrains et tenir les comptes.",
        "Pour vous connecter, ouvrez ce lien et indiquez cette adresse e-mail : vous recevrez un code de connexion.",
        `${origin}/login`,
      ].join("\n"),
      html: `<p>Bonjour,</p>
<p>Vous avez été ajouté à Badminton Résas, l'appli du groupe pour réserver les terrains et tenir les comptes.</p>
<p>Pour vous connecter, ouvrez <a href="${origin}/login">la page de connexion</a> et indiquez cette adresse e-mail : vous recevrez un code de connexion.</p>`,
    });
  } catch (e) {
    console.error("[admin] e-mail d'invitation non envoyé", e);
    return { done: `${email} est ajouté, mais l'e-mail d'invitation n'a pas pu partir.` };
  }
  return { done: `${email} est ajouté et a reçu un e-mail d'invitation.` };
}

// Une ligne de la liste : le bouton qui envoie le formulaire (intent) dit quoi faire.
export async function updatePlayer(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const { db } = await requirePlayer();
  const player = String(formData.get("player") ?? "");
  if (!UUID.test(player)) return { error: "Joueur introuvable." };
  const intent = String(formData.get("intent") ?? "");
  const query = {
    email: () => db`select public.admin_set_email(${player}, ${String(formData.get("email") ?? "")})`,
    "make-admin": () => db`select public.admin_set_admin(${player}, true)`,
    "remove-admin": () => db`select public.admin_set_admin(${player}, false)`,
    deactivate: () => db`select public.admin_set_active(${player}, false)`,
    activate: () => db`select public.admin_set_active(${player}, true)`,
  }[intent];
  if (!query) return { error: "Action inconnue." };
  const { error } = await attempt(query());
  if (error) return { error: errorMessage(error, "La modification n'a pas pu être enregistrée.") };
  refresh();
  return { done: intent === "email" ? "Adresse enregistrée." : undefined };
}
