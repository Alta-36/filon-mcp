[English](./README.md) | [Français](./README.fr.md)

# filon-mcp

[![CI](https://github.com/Alta-36/filon-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Alta-36/filon-mcp/actions/workflows/ci.yml)
[![Licence : MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org)

Serveur MCP open source et local de **prospection B2B multicanale** pour Claude Desktop, Claude Code et Cursor (licence MIT).

Importez vos prospects depuis un CSV/JSON, auditez vos messages grâce au **moteur anti-slop embarqué**, générez un plan coordonné **Email + Script d'appel 20 s + DM LinkedIn** sur 4 angles variés, envoyez via votre propre SMTP avec plafond journalier dur et double validation humaine, puis excluez automatiquement les réponses `STOP` depuis votre boîte IMAP.

Tout tourne sur votre machine en transport `stdio`, avec un simple fichier d'état local (`.filon/state.json`). Zéro base externe, zéro télémétrie, zéro verrou propriétaire.

## Tester en 2 secondes (Démo zéro-configuration)

Aucun identifiant SMTP ni IMAP nécessaire. Lancez tout le cycle de prospection dans votre terminal :

```bash
npx filon-mcp --demo
```

Ou depuis un clone local :

```bash
git clone https://github.com/Alta-36/filon-mcp.git
cd filon-mcp
npm ci && npm run build
node dist/index.js --demo
```

Le mode `--demo` exécute les 6 étapes dans un dossier temporaire isolé puis nettoie automatiquement :
1. Importe 5 lignes d'exemple avec dédoublonnage par email et par domaine professionnel (3 prospects uniques conservés).
2. Audite un mauvais email générique IA (bloqué : phrases IA creuses, tiret cadratin, lien interdit en E1, mention STOP absente) face à un email précis à faits datés (Note A, 100/100).
3. Prépare le plan multicanal (Email E1 + Script d'appel 20 s + DM LinkedIn) en faisant tourner les approches d'accroche.
4. Simule un lot `dry_run: true` et démontre le refus automatique d'un envoi réel sans `confirm: true`.
5. Classe des réponses d'exemple et place automatiquement un `STOP` en liste d'exclusion locale.
6. Affiche le bilan chiffré du pipeline.

## Les 6 outils MCP

| Outil | Rôle | Mode / Garde-fou |
| --- | --- | --- |
| `filon_import_leads` | Importe un fichier `.csv` / `.json` ou un tableau JSON, dédoublonne par email et domaine pro (les webmails restent séparés) et filtre les exclusions locales. | Écriture locale |
| `filon_audit_copy` | Note un brouillon (0 à 100, note A à F) selon les règles anti-slop : liens en `E1`, phrases IA génériques (FR/EN), tirets cadratins, longueur, mention `STOP`, variables `{{...}}` non résolues, faits datés et variété des accroches. | Lecture seule |
| `filon_prepare_outreach` | Construit les séquences `E1`/`R1`/`R2` auditées + un **script d'appel 20 s** + un **DM LinkedIn** par prospect, en alternant 4 approches (`dated_signal`, `peer_benchmark`, `operational_friction`, `direct_question`). | Écriture locale |
| `filon_send_batch` | Envoie les emails prêts via votre SMTP (`FILON_SMTP_HOST`). Mode `dry_run: true` par défaut, plafond dur `FILON_MAX_PER_DAY` (30/jour), filtre des exclus et double confirmation `dry_run: false` + `confirm: true`. | Double verrou |
| `filon_triage_replies` | Classe les réponses en `STOP`, `out_of_office`, `bounce`, `interested` ou `question` depuis du texte collé ou votre boîte IMAP, et exclut automatiquement tout `STOP`. | Local / IMAP |
| `filon_pipeline_status` | Retourne le bilan chiffré du pipeline : prospects par étape, emails prêts/envoyés/bloqués, plans multicanaux par approche, réponses par catégorie, exclusions et quota journalier restant. | Lecture seule |

## Garde-fous anti-slop et sécurité intégrés

- **Filtre anti-slop dans le code** : `filon_audit_copy` et `filon_prepare_outreach` bloquent les tournures IA génériques, les tirets cadratins/demi-cadratins, les faux préfixes `Re:` en `E1`, tout lien en `E1`, les variables `{{...}}` non résolues et l'absence de mention `STOP`.
- **Multicanal + rotation de 4 angles** : chaque lot alterne `dated_signal`, `peer_benchmark`, `operational_friction` et `direct_question`, contrôle la diversité des accroches et prépare en parallèle le script d'appel 20 s et le message LinkedIn.
- **Simulation par défaut** : `filon_send_batch` tourne en `dry_run: true` par défaut.
- **Double validation humaine** : tout envoi SMTP réel exige à la fois `dry_run: false` et `confirm: true`.
- **Plafond journalier dur (30/jour)** : persisté par date dans `.filon/state.json` via `FILON_MAX_PER_DAY` (30 par défaut).
- **Exclusion automatique sur STOP** : toute réponse `STOP` ajoute immédiatement l'adresse en liste d'exclusion, bloque les relances en attente et empêche tout réimport ultérieur (option d'exclusion par domaine incluse).

## Démarrage rapide (3 étapes)

Prérequis : Node.js 20 ou supérieur.

### 1. Cloner et compiler

```bash
git clone https://github.com/Alta-36/filon-mcp.git
cd filon-mcp
npm ci
npm run build
```

### 2. Configurer SMTP et IMAP (optionnel pour les simulations et la démo)

Copiez `.env.example` en `.env` (ignoré par Git) lorsque vous passez aux envois réels ou à la lecture IMAP :

```bash
cp .env.example .env
```

Variables principales :

- `FILON_STATE_PATH` : chemin du fichier d'état local (`.filon/state.json` par défaut).
- `FILON_SMTP_HOST`, `FILON_SMTP_PORT`, `FILON_SMTP_USER`, `FILON_SMTP_PASS`, `FILON_FROM_EMAIL` : identifiants SMTP génériques pour les envois réels.
- `FILON_MAX_PER_DAY` : plafond journalier dur (30 par défaut).
- `FILON_IMAP_HOST`, `FILON_IMAP_PORT`, `FILON_IMAP_USER`, `FILON_IMAP_PASS` : lecture IMAP optionnelle utilisée par `filon_triage_replies` avec `fetch_imap: true`.

### 3. Brancher sur Claude Desktop, Claude Code ou Cursor

**Claude Desktop** (`claude_desktop_config.json`) :

```json
{
  "mcpServers": {
    "filon": {
      "command": "node",
      "args": ["/chemin/absolu/vers/filon-mcp/dist/index.js"],
      "env": {
        "FILON_STATE_PATH": "/chemin/absolu/vers/filon-mcp/.filon/state.json",
        "FILON_SMTP_HOST": "smtp.votre-domaine.fr",
        "FILON_SMTP_PORT": "587",
        "FILON_SMTP_USER": "vous@votre-domaine.fr",
        "FILON_SMTP_PASS": "votre-mot-de-passe-application",
        "FILON_FROM_NAME": "Prénom Nom",
        "FILON_FROM_EMAIL": "vous@votre-domaine.fr",
        "FILON_MAX_PER_DAY": "30"
      }
    }
  }
}
```

**Claude Code** (`.mcp.json` à la racine de votre projet) et **Cursor** (`.cursor/mcp.json`) :

```json
{
  "mcpServers": {
    "filon": {
      "command": "node",
      "args": ["/chemin/absolu/vers/filon-mcp/dist/index.js"],
      "env": {
        "FILON_STATE_PATH": ".filon/state.json",
        "FILON_MAX_PER_DAY": "30"
      }
    }
  }
}
```

## Exemple concret dans Claude

Une fois connecté, pilotez votre boucle multicanale directement dans la conversation :

> Importe `./prospects.csv` avec `filon_import_leads`.
> Audite d'abord mon brouillon E1 avec `filon_audit_copy` pour viser 90+/100 sans lien ni phrase IA générique.
> Prépare ensuite le plan multicanal sur les 10 premiers prospects avec `filon_prepare_outreach` (emails, scripts d'appel 20 s et DM LinkedIn sur 4 angles variés).
> Après ma validation, lance `filon_send_batch` en `dry_run: true`, puis attends mon feu vert explicite avant `dry_run: false` + `confirm: true`.

Quand les réponses arrivent :

> Trie ma boîte IMAP des 7 derniers jours avec `filon_triage_replies`, place les `STOP` en exclusion automatique et affiche `filon_pipeline_status`.

## Preuves terrain B2B (propulsé par le moteur Filon / Alta36)

Ce serveur open source reprend la discipline d'exécution utilisée en production par le moteur [Filon / Alta36](https://filon.alta36.com) :

- **Centre d'appels B2B (courtiers en assurance)** : **60+ rendez-vous en 2 mois**
- **Santé & MedTech B2B (médecins et centres de soins)** : **10 rendez-vous/semaine**
- **Moteur interne Alta36** : **70+ opportunités/mois**
- **Conseil & Services B2B** : **4 opportunités/semaine**

## Open Source DIY vs Filon Cloud

| Critère | Open Source DIY (MIT, 0 €) | Filon Cloud ([filon.alta36.com](https://filon.alta36.com)) |
| --- | --- | --- |
| Tarif | 0 € à vie (licence MIT) | Essai gratuit 7 jours (0 € / $0) · Solo 99 € / $99 · Pro 390 € / $390 · Ultra 590 € / $590 · Team 990 € / $990 |
| Hébergement et mise en route | Installation locale Node.js + configuration SMTP/IMAP manuelle | MCP hébergé prêt en quelques minutes, sans infrastructure à maintenir |
| Boîtes d'envoi et délivrabilité | Vos propres domaines, chauffe et surveillance inbox | Boîtes dédiées chauffées et surveillées en continu |
| Signaux et enrichissement | Vous fournissez vos fichiers CSV ou JSON | Signaux d'intention multi-sources, enrichissement et call intelligence |
| Exécution multicanale | Plans locaux Email + Script d'appel 20 s + DM LinkedIn | Orchestration automatisée continue, relances et suivi des réponses |
| Contrôle du code et des données | 100 % local, code TypeScript auditable et modifiable | Service managé clé en main opéré par l'équipe Filon |

## Développement et vérifications

```bash
npm run typecheck
npm run build
npm test
node dist/index.js --demo
```

La suite de tests (`node:test`) couvre l'import CSV/JSON avec dédoublonnage, l'auditeur anti-slop, la génération multicanale sur 4 approches, les garde-fous `dry_run` / `confirm` / quota quotidien, le triage des réponses en 5 catégories avec exclusion automatique `STOP`, le mode `--demo` et un test complet JSON-RPC sur `stdio`.

## Contribuer

Voir [CONTRIBUTING.md](./CONTRIBUTING.md) pour la mise en route locale, les règles de sécurité non négociables et la checklist de PR.

## Licence

MIT. Copyright (c) 2026 ALTA SAS / Filon. Voir [LICENSE](./LICENSE).
