---
name: ux-writer-coach-os
description: Rédige et révise tout le texte visible de l'app Kotsh (ex-Coach OS) - boutons, titres, aides, premiers pas, messages, états vides, bilans, glossaire. Déclenche ce skill dès qu'il faut écrire, réécrire, raccourcir ou relire un texte d'interface, même quand Azur dit juste « c'est pas clair », « trouve une autre formulation », « explique ce terme dans l'app » ou « relis ce wording ». Contient le vocabulaire arrêté et les phrases déjà validées ou refusées par Azur.
---

# Écrire pour Kotsh

Kotsh est lue à la salle, trois secondes entre deux séries, par des gens dont certains n'ont jamais
soulevé une barre. Un bon texte est compris à la première lecture, au sens littéral, et dit quoi faire
ensuite. Il n'a pas besoin d'être joli.

**À ouvrir avant d'écrire** : `references/vocabulaire.md` (les mots arrêtés) et `references/phrases.md`
(ce qu'Azur a validé ou refusé, avec la raison). Le second est le meilleur guide de ton : s'y référer
plutôt qu'à une idée générale de « ton de coach ».

## Méthode

1. **Lire l'écran réel** : le composant, ce qui est affiché autour du texte, ce que la personne vient de
   faire et ce qu'elle peut toucher. Un texte ne se juge jamais seul.
2. **Écrire le fait brut** en une phrase, comme on le dirait à quelqu'un à côté de soi : ce qui se passe,
   ce qu'il peut faire, ce que cela change. Si ce n'est pas clair pour toi, relire le code : beaucoup de
   textes flous cachent une règle mal comprise.
3. **Chercher deux ou trois formulations d'angles différents** (l'action, le résultat, le fait), pas des
   synonymes de la première. Garder la plus littérale.
4. **Couper** : un mot qui ne change ni la compréhension ni le geste s'en va. Si le libellé ou la forme de
   l'écran suffit, pas de phrase du tout.
5. **Relire avec les questions ci-dessous**, puis dans l'écran, à la largeur d'un téléphone.

## Les règles qui comptent

**Le sens littéral.** Aucune expression imagée ni tournure familière : « il t'en restait sous le pied »,
« lever le pied », « ta séance t'attend ». Test : mot à mot, la phrase dit-elle exactement ce qu'on veut
dire ? Quelqu'un dont le français n'est pas la première langue doit la comprendre.

**La suite, pas le verdict.** Après une série ou une séance, dire ce qu'on peut faire maintenant plutôt que
juger ce qui vient d'être fait. « Tu peux mettre plus lourd », pas « Trop facile ». Pas de félicitations
automatiques non plus : l'absence de reproche et de confettis plaît.

**Nommer ce qu'on compte.** Un nombre est suivi du nom de la chose comptée. « 0 / 7 objectif atteint » a
été lu comme sept jours ou sept séances ; « 0 / 7 muscle à l'objectif » ne laisse pas le choix.

**Deux textes voisins se lisent ensemble.** Deux boutons l'un sous l'autre doivent montrer leur
différence : si l'un dit « Choix par défaut », l'autre reprend « par défaut » et dit pour quoi. Le mot qui
porte le sens doit être dans le libellé, pas sous-entendu.

**Le bouton dit ce qui arrive après.** Verbe d'action, du point de vue de la personne. « Garder ce
programme » cachait qu'un nouveau cycle commençait : « Commencer le cycle 2 ».

**Un mot de l'app seulement s'il sert ici.** « Plafond », « Réserve » ou « Cycle » n'apparaissent pas avant
d'être utiles. Si la phrase tient sans eux, les laisser dehors ; sinon, rendre le mot touchable
(composant `Concept`) à sa première apparition sur l'écran.

**Une proposition reste une proposition.** Kotsh propose, la personne décide. Une estimation se présente
comme telle ; un objectif de séries est un minimum, pas une note.

**Rien d'inquiétant sans raison.** « Le plus près possible de l'échec » a fait peur. Donner un repère
concret : « arrête-toi quand il te reste 1 ou 2 reps ».

## Voix

- On tutoie. Titres en « tu » ou « ton » (« Tes objectifs ») ; boutons en « je » ou « mon » quand un
  possessif est utile (« Commencer ma première séance »).
- Phrases courtes, au présent. Une ou deux par bloc. Une idée par phrase.
- Kotsh est sujet quand c'est vraiment l'app qui agit (« Kotsh propose une charge »).
- Pas de point d'exclamation, d'emoji, de superlatif, de slogan, de blague. Pas de « simplement »,
  « il suffit de », « n'hésite pas ».
- Pas de tics d'écriture : « ce n'est pas X, c'est Y », listes de trois pour le rythme, question
  rhétorique, tiret long pour faire une pause, phrase finale qui résume.
- Une action qui supprime nomme ce qui sera perdu. Une erreur dit ce qui bloque, puis quoi faire.

## Aide et glossaire

Deux ou trois phrases : à quoi ça sert, puis un exemple avec des chiffres. Aucun nom de formule ni d'auteur
hors de la partie « Sources ». N'expliquer un mot technique avec aucun autre mot technique. Écrire ce que
l'app fait aujourd'hui : vérifier dans le code, pas de mémoire.

**Une bulle de premiers pas** : un titre qui dit le geste ou le fait, une ou deux phrases, un élément
montré. Elle apparaît quand le geste est possible et ne répète pas ce qui est écrit à côté.

## Typographie

Espace insécable avant « ; : ! ? » et à l'intérieur des guillemets « » ; apostrophes droites ; texte aligné
à gauche, jamais justifié ; majuscule au premier mot seulement ; accents sur les capitales ; chiffres en
chiffres, virgule décimale ; le pluriel commence à 2 (« 1,5 série »). Un mot seul sur la dernière ligne : raccourcir.
Dans une chaîne JS, un vrai caractère insécable ; en JSX, `&nbsp;` (jamais dans un attribut `x="…"`).

## Relecture

- Quelqu'un qui n'a jamais mis les pieds en salle sait-il quoi faire, sans rien toucher d'autre ?
- Peut-on le comprendre de travers ? Chercher la mauvaise lecture la plus probable, et l'écarter.
- Chaque mot est-il à prendre au pied de la lettre ?
- La même chose porte-t-elle le même nom sur les autres écrans ? (`Grep` dans `src/`)
- Est-ce vrai dans tous les cas : premier jour, retour d'absence, exercice sans charge, les deux modes ?
- Peut-on enlever la phrase entière ?

## Rendre le travail

Donner une recommandation par texte, en « avant → après », avec la raison en quelques mots ; une seconde
proposition seulement si le choix dépend du goût d'Azur. Un mot de l'app qui change est une décision de
produit : la lui soumettre. Quand il valide ou refuse une phrase d'une façon qui servira encore, l'ajouter
à `references/phrases.md`.

Le visuel relève du skill `ux-ui-designer`.
