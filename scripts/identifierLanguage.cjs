// Flags DECLARED identifiers whose name contains a French word (CLAUDE.md
// convention 8: everything a developer reads is in English, names included).
//
// A name is too short for the prose classifier in commentLanguage.cjs, so this
// works from a closed list instead: each declared name is split into words
// (camelCase, snake_case, digits) and a word is flagged when it appears in
// FRENCH_WORDS. The list holds only words that are French and NOT ordinary
// English — `note`, `date`, `force`, `lot`, `journal`, `accord`, `total`, and
// French words English borrowed (`verifier`, `categories`, `suite`, `debut`, `dossier`,
// `milieu`, `petit`, `sans`, `fin`, `vue`, `pays`…) are left out on purpose,
// since flagging them would forbid good English names.
// It was seeded with the vocabulary of the 193 names renamed on 19 Dec 2026
// and the domain the app works in; it misses what it does not list, which is
// why review still applies. Extend it when a review finds a word it missed.
//
// Exceptions, all deliberate (convention 8 names them):
//   - A QUOTED property name is a data key (`{ "marque": "brand" }`, the CSV
//     header aliases), and so is a property name that is one Capitalized word
//     (`{ Autre: "Other" }`, `{ Briquet: C.ember }`): the app's stored values
//     are Capitalized French words, and maps keyed by them carry them as keys.
//     Code names are camelCase, so this cannot hide one.
//   - SKIP_FILES: files whose declared names are DATA, not code — the i18n
//     dictionaries (their keys are i18n KEYS) and this list itself.
//   - ALLOWED: exact names that stand for stored or user-facing values, or
//     English abbreviations that happen to spell a French word.
const ts = require("typescript");

const FRENCH_WORDS = new Set([
  // Words of names already renamed — the regressions most likely to return.
  "marque", "marques", "seuil", "vide", "vides", "ecrire", "nom", "noms", "avec",
  "jour", "jours", "vus", "cle", "cles", "porte", "plein", "pleine",
  "compte", "comptes", "ouvert", "ouverts", "ouverte", "ouvertes", "origine", "soir",
  "commune", "communes", "autre", "autres", "briquet", "fiche", "fiches", "complet",
  "juste", "etape", "etapes", "balayage", "formulaire", "formulaires",
  "foyer", "foyers", "habillage", "manquant", "manquants", "mots", "terme", "termes",
  "orpheline", "orphelines", "fichier", "fichiers",
  // The app's domain, in French.
  "tabac", "tabacs", "degustation", "seance", "seances", "achat", "achats",
  "fournisseur", "vendeur", "ville", "villes", "bocal",
  "bocaux", "inventaire", "souhait", "souhaits", "envie", "envies", "poids", "prix",
  "quantite", "coupe", "gout", "gouts", "famille", "familles", "categorie",
  "entretien", "nettoyage", "allumettes", "consomme", "elimine", "jete",
  "fini", "finis", "termine", "sauvegarde", "sauvegardes", "corbeille",
  // General vocabulary that turns up in code.
  "liste", "listes", "restaurer", "supprimer", "supprime", "ajouter",
  "ajout", "modifier", "enregistrer", "annuler", "valider", "fermer", "ouvrir",
  "essai", "essais", "sonde", "sondes", "vrai", "oui", "chaine",
  "ligne", "lignes", "colonne", "colonnes", "tableau", "valeur", "valeurs",
  "resultat", "resultats", "erreur", "erreurs", "avertissement", "texte", "titre",
  "titres", "libelle", "libelles", "bouton", "boutons", "fenetre", "ecran",
  "champ", "champs", "saisie", "recherche", "filtre", "filtres", "trier",
  "groupe", "groupes", "encore", "deja", "toujours", "jamais", "rien", "tous",
  "toutes", "chaque", "premier", "premiere", "dernier", "derniere", "suivant",
  "precedent", "nouveau", "nouvelle", "ancien", "ancienne", "haut",
  "bas", "gauche", "droite", "couleur", "couleurs", "taille",
  "largeur", "hauteur", "longueur", "profondeur", "matin", "nuit", "hier", "demain",
  "maintenant", "attendu", "attendus", "obtenu", "recu", "envoye", "envoyer",
  "utilisateur", "appareil", "nuage", "regle", "regles",
  "chargement", "charger", "demarrer", "arreter", "reprendre",
  "abandonner", "mesure", "mesures", "unite", "unites", "langue", "langues",
  "sombre", "clair", "compteur", "compteurs", "mois", "annee", "semaine", "heure",
  "heures", "dans", "sous", "apres",
  // Vocabulary of names a first list missed, measured on the 19 Dec renames.
  "avis", "dico", "graine", "graines", "navigateur", "neuf", "melange", "melanges",
  "consommateur", "consommateurs", "fautif", "fautifs", "commentaire",
  "commentaires", "voile", "corps", "degagement", "harnais", "modif", "longue",
  "courte", "desaccord", "desaccords", "descendu", "rejoue", "aberrante",
  "coupure", "folle", "retour", "vraie", "appel", "absente", "absentes", "inerte",
  "inertes", "nomme", "nommee", "nommees", "orphelin", "orphelins", "affiche",
  "affiches", "bloc", "blocs", "coche", "coches", "interdit", "interdits", "paire",
  "mot", "amorcer", "deux", "envoi", "envois", "laisser", "retomber", "marqueur",
  "rendre", "scelle", "scelles", "vedette", "defaut", "repli", "replis", "tete",
  "tetes", "lue", "lues", "duree", "durees", "trame", "puce", "maigre", "couplees",
  "garde", "gardes", "ouvreur", "suivi", "suivis", "etat", "etats", "grosse",
  "montre", "selecteur", "petite", "importe", "applique",
]);

// Exact names that are exceptions, each with its reason. Every entry must
// still be needed — the test fails on one that no longer matches anything, so
// the list cannot quietly turn into a pile of permissions.
const ALLOWED = new Map([
  ["droite", "an alias of the AI answer, mapped to the stored « Droite »"],
]);

const SKIP_FILES = [/^src\/i18n\//, /^scripts\/identifierLanguage\.cjs$/];

const SPLIT = /(?=[A-Z][a-z])|_|\$|(?<=[a-z])(?=[A-Z])/;
function wordsOf(name) {
  return name.replace(/[0-9]+/g, "_").split(SPLIT).map((w) => w.toLowerCase()).filter(Boolean);
}

// The French words a single name carries ([] when it is clean or allowed).
// `ignoreAllowed` reports allowed names too, which is how the test proves
// every ALLOWED entry is still needed.
function frenchWordsIn(name, ignoreAllowed = false) {
  if (!ignoreAllowed && ALLOWED.has(name)) return [];
  return wordsOf(name).filter((w) => FRENCH_WORDS.has(w));
}

function isDeclarationName(n) {
  return ts.isVariableDeclaration(n) || ts.isFunctionDeclaration(n) || ts.isParameter(n)
    || ts.isBindingElement(n) || ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)
    || ts.isMethodDeclaration(n) || ts.isPropertySignature(n) || ts.isPropertyDeclaration(n)
    || ts.isClassDeclaration(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)
    || ts.isEnumDeclaration(n) || ts.isEnumMember(n) || ts.isFunctionExpression(n);
}

// A property key that is a stored value rather than a name (see the header).
function isDataKey(node, name) {
  return ts.isPropertyAssignment(node) && /^[A-Z][a-z]+$/.test(name);
}

// Every declared name in one file that carries a French word:
// [{ line, name, words }].
function frenchIdentifiers(file, text, ignoreAllowed = false) {
  if (SKIP_FILES.some((re) => re.test(file))) return [];
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out = [];
  (function walk(n) {
    const nm = n.name;
    if (nm && ts.isIdentifier(nm) && isDeclarationName(n) && !isDataKey(n, nm.text)) {
      const words = frenchWordsIn(nm.text, ignoreAllowed);
      if (words.length) {
        out.push({ line: sf.getLineAndCharacterOfPosition(nm.getStart(sf)).line + 1, name: nm.text, words });
      }
    }
    n.forEachChild(walk);
  })(sf);
  return out;
}

const SCANNED = /\.(ts|tsx|js|jsx|cjs|mjs)$/;

module.exports = { FRENCH_WORDS, ALLOWED, SKIP_FILES, SCANNED, wordsOf, frenchWordsIn, frenchIdentifiers };
