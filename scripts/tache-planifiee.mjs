// Lance une tâche planifiée du site (route /api/cron/<nom>) depuis le conteneur du site.
// Appelé par les tâches planifiées de Dokploy (onglet « Schedules » de l'application), qui exécutent
// dans le conteneur : node scripts/tache-planifiee.mjs <nom>
//   - rappel-terrains-vides : toutes les 6 heures ;
//   - recap-comptes : le lundi à 22 h, heure de Paris.
// Le serveur est joint directement sur le port local du conteneur, et le secret CRON_SECRET est lu
// dans les variables du site : il n'apparaît pas dans la commande, que Dokploy écrit dans son journal.
// Code de sortie 1 si la route répond par une erreur, pour que Dokploy marque l'exécution en échec.
const name = process.argv[2] ?? "";
if (!/^[a-z0-9-]+$/.test(name)) {
  console.error("Usage : node scripts/tache-planifiee.mjs <rappel-terrains-vides|recap-comptes>");
  process.exit(2);
}
const secret = process.env.CRON_SECRET;
if (!secret) {
  console.error("Variable CRON_SECRET absente.");
  process.exit(1);
}
const url = `http://127.0.0.1:${process.env.PORT || 3000}/api/cron/${name}`;
try {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${secret}` },
    redirect: "manual",
    signal: AbortSignal.timeout(120_000),
  });
  console.log(`${new Date().toISOString()} ${name} : ${response.status} ${await response.text()}`);
  if (!response.ok) process.exitCode = 1;
} catch (error) {
  console.error(`${new Date().toISOString()} ${name} : ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
