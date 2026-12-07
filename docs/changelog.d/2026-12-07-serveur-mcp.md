## 2026-12-07 : serveur MCP

- Nouveau serveur MCP sur `/api/mcp` (HTTP « streamable », sans session, SDK officiel épinglé) : un autre outil lit le foyer, la semaine, le frigo, les recettes, les courses, le journal, les données d'Apple Santé et le sport, en sorties compactes, paginées et bornées (docs/mcp.md).
- Jetons porteurs créés dans Réglages › Accès MCP : nom, portée « lecture » ou « lecture et propositions », dernière utilisation, révocation ; seule l'empreinte est gardée. Pas d'accès anonyme, 429 après 10 échecs d'accès en 10 minutes depuis une adresse.
- Écrire = proposer : les outils `propose_*` reprennent les actions typées de l'assistant et les objectifs du coach, vérifiées par le même code ; `confirm_proposal` les exécute après l'accord de la personne, revérifiées. Les propositions expirent au bout de 24 h et se confirment aussi dans Réglages.
- Le texte saisi rendu au client est balisé comme une donnée et échappé. Journal d'audit de chaque appel (table `mcp_calls`).
- Migration 0019_mcp : tables `mcp_tokens`, `mcp_proposals`, `mcp_calls`.
