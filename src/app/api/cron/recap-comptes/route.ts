import { NextResponse, type NextRequest } from "next/server";
import { appOrigin } from "@/lib/app-url";
import { isCronAuthorized } from "@/lib/cron";
import { buildRecap } from "@/lib/recap";
import { adminDb } from "@/lib/db";
import { sendToGroup } from "@/lib/whatsapp";

// Récap hebdomadaire des comptes dans le groupe WhatsApp. Envoyé à chaque appel : c'est la tâche
// planifiée de Dokploy (scripts/tache-planifiee.mjs, voir le README) qui choisit le lundi à 22 h, ou le
// bouton du workflow GitHub Actions (.github/workflows/recap-comptes.yml) pour un envoi immédiat.
export async function GET(request: NextRequest) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: "non autorisé" }, { status: 401 });
  // Adresse publique du site (src/lib/app-url.ts). Jamais request.nextUrl : dans le conteneur du
  // VPS, c'est l'adresse d'écoute du serveur (https://0.0.0.0:3000), pas celle du site.
  const origin = await appOrigin();
  const link = origin ? `${origin}/comptes` : "";
  await sendToGroup(await buildRecap(adminDb, link));
  return NextResponse.json({ sent: true });
}
