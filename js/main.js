// main.js — enchaînement des écrans.
import { chargerDonnees, Partie, optionPassive } from './moteur.js';
import { calculerScores, scoreInstinct, scoreCoherence } from './scores.js';
import { choisirProfil, textesMarques, texteZone } from './profils.js';
import { afficherRadar, afficherCurseur, afficherJauge, telechargerProfil } from './resultats.js';

const TITRE_JEU = 'Dilemmes';
/** Secondes restantes à partir desquelles le minuteur est annoncé aux lecteurs d'écran. */
const ANNONCES_MINUTEUR = [10, 5];

const $ = (sel) => document.querySelector(sel);

const etat = {
  donnees: null,
  partie: null,
  infos: null,
  minuteur: null, // { id, fin, duree, annonces:Set, tick }
  illustrations: new Map(), // chemin → contenu SVG (préchargé)
  pauseDebut: null, // instant où la confirmation de sortie s'est ouverte
  resultatPartie: null,
};

// ---------------------------------------------------------------------------
// Navigation entre écrans

function afficherEcran(id) {
  document.querySelectorAll('.ecran').forEach((e) => { e.hidden = e.id !== id; });
  const ecran = document.getElementById(id);
  window.scrollTo(0, 0);
  // Place le focus sur l'écran pour les lecteurs d'écran et le clavier.
  ecran.focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Informations facultatives (section 8)

function majChampsConditionnels() {
  const situation = $('#champ-situation').value;
  $('#bloc-niveau').hidden = situation !== 'etudes';
  $('#bloc-categorie').hidden = situation !== 'activite';
}

function lireInfos() {
  const valeur = (id) => $(id).value || null;
  const situation = valeur('#champ-situation');
  return {
    age: valeur('#champ-age'),
    situation,
    niveau: situation === 'etudes' ? valeur('#champ-niveau') : null,
    categorie: situation === 'activite' ? valeur('#champ-categorie') : null,
  };
}

// ---------------------------------------------------------------------------
// Dilemmes

function arreterMinuteur() {
  if (etat.minuteur) {
    cancelAnimationFrame(etat.minuteur.id);
    etat.minuteur = null;
  }
}

function demarrerMinuteur(dilemme) {
  const passive = optionPassive(dilemme);
  const bloc = $('#minuteur');
  if (!dilemme.minuteur || !passive) {
    bloc.hidden = true;
    return;
  }
  bloc.hidden = false;
  $('#minuteur-annonce').textContent =
    `Situation minutée : sans réponse de votre part dans les ${dilemme.minuteur} secondes, ` +
    `le choix « ${passive.libelle} » sera retenu.`;
  $('#minuteur-alerte').textContent = '';

  const duree = dilemme.minuteur * 1000;
  const tick = () => {
    const reste = Math.max(0, etat.minuteur.fin - performance.now());
    const secondes = Math.ceil(reste / 1000);
    $('#minuteur-secondes').textContent = `${secondes} s`;
    $('#minuteur-remplissage').style.transform = `scaleX(${reste / duree})`;
    for (const seuil of ANNONCES_MINUTEUR) {
      if (secondes <= seuil && !etat.minuteur.annonces.has(seuil) && seuil < dilemme.minuteur) {
        etat.minuteur.annonces.add(seuil);
        $('#minuteur-alerte').textContent = `Plus que ${seuil} secondes.`;
      }
    }
    if (reste <= 0) {
      etat.minuteur = null;
      valider(passive.id, true);
      return;
    }
    etat.minuteur.id = requestAnimationFrame(tick);
  };
  etat.minuteur = { id: 0, fin: performance.now() + duree, duree, annonces: new Set(), tick };
  tick();
}

// ---------------------------------------------------------------------------
// Confirmation avant de quitter une partie en cours

/**
 * Met en pause le minuteur et le chronomètre du dilemme pendant la
 * confirmation, pour que ce temps ne compte pas.
 */
function mettreEnPause() {
  etat.pauseDebut = performance.now();
  if (etat.minuteur) cancelAnimationFrame(etat.minuteur.id);
  $('#illustration-dilemme').classList.add('en-pause');
}

function reprendre() {
  if (etat.pauseDebut === null) return;
  const duree = performance.now() - etat.pauseDebut;
  etat.pauseDebut = null;
  $('#illustration-dilemme').classList.remove('en-pause');
  const { partie } = etat;
  if (partie && partie.debutAffichage !== null) partie.debutAffichage += duree;
  if (etat.minuteur) {
    etat.minuteur.fin += duree;
    etat.minuteur.tick();
  }
}

/** Une partie est en cours quand un dilemme est affiché. */
function partieEnCours() {
  return Boolean(etat.partie && !etat.partie.terminee && !$('#ecran-dilemme').hidden);
}

function brancherConfirmationSortie() {
  const dialogue = $('#confirmation-sortie');
  let destination = null;
  let sortieConfirmee = false;

  // Bouton Retour du navigateur, fermeture de l'onglet, rechargement :
  // le navigateur affiche son propre avertissement (texte non personnalisable).
  window.addEventListener('beforeunload', (e) => {
    if (sortieConfirmee || !partieEnCours()) return;
    e.preventDefault();
    e.returnValue = '';
  });

  $('.retour').addEventListener('click', (e) => {
    if (!partieEnCours() || typeof dialogue.showModal !== 'function') return;
    e.preventDefault();
    destination = e.currentTarget.href;
    // La mention du minuteur n'apparaît que sur un dilemme minuté.
    dialogue.querySelector('.aide-dialogue').hidden = !etat.minuteur;
    mettreEnPause();
    dialogue.returnValue = '';
    dialogue.showModal();
  });
  // Fermeture par un bouton ou par Échap (Échap = continuer la partie).
  dialogue.addEventListener('close', () => {
    if (dialogue.returnValue === 'quitter' && destination) {
      sortieConfirmee = true; // déjà confirmé : pas de second avertissement
      window.location.href = destination;
    } else {
      reprendre();
    }
  });
}

/** La progression : une traverse par dilemme, la courante en ambre. */
function afficherVoie(index, total) {
  const voie = $('#voie');
  if (voie.children.length !== total) {
    voie.replaceChildren(...Array.from({ length: total }, () => {
      const t = document.createElement('span');
      t.className = 'traverse';
      return t;
    }));
  }
  [...voie.children].forEach((t, i) => {
    t.classList.toggle('faite', i < index);
    t.classList.toggle('courante', i === index);
  });
}

/** Charge le contenu SVG d'une illustration (une seule fois par fichier). */
function chargerIllustration(chemin) {
  if (!etat.illustrations.has(chemin)) {
    etat.illustrations.set(chemin, fetch(chemin, { cache: 'no-cache' })
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.text();
      })
      .catch((erreur) => {
        console.warn(`Illustration introuvable : ${chemin} (${erreur.message})`);
        return null;
      }));
  }
  return etat.illustrations.get(chemin);
}

/**
 * Insère l'illustration du dilemme (SVG en ligne, pour que ses animations
 * suivent la pause et la durée du minuteur). Sans illustration, rien ne
 * s'affiche et la mise en page reste celle d'origine.
 */
async function afficherIllustration(dilemme) {
  const figure = $('#illustration-dilemme');
  figure.replaceChildren();
  figure.hidden = true;
  figure.classList.remove('en-pause');
  if (!dilemme.illustration) return;
  // Les animations liées au minuteur (la crue qui monte…) durent autant que lui.
  figure.style.setProperty('--duree-minuteur', `${dilemme.minuteur || 20}s`);
  const svg = await chargerIllustration(dilemme.illustration);
  // Le joueur a pu passer au dilemme suivant pendant le chargement.
  if (!svg || etat.partie?.dilemmeCourant !== dilemme) return;
  figure.innerHTML = svg;
  figure.hidden = false;
}

function afficherDilemme() {
  const { partie } = etat;
  const d = partie.dilemmeCourant;
  const numero = partie.index + 1;

  $('#progression-texte').textContent = `${numero} / ${partie.total}`;
  afficherVoie(partie.index, partie.total);
  $('#titre-dilemme').textContent = d.titre;
  $('#texte-dilemme').textContent = d.texte;
  afficherIllustration(d);

  const zone = $('#options');
  zone.replaceChildren();
  zone.classList.toggle('options-trois', d.options.length === 3);
  for (const option of d.options) {
    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = 'bouton bouton-option';
    bouton.textContent = option.libelle;
    bouton.dataset.option = option.id;
    bouton.addEventListener('click', () => valider(option.id, false));
    zone.appendChild(bouton);
  }

  afficherEcran('ecran-dilemme');
  // Le chrono démarre une fois le texte réellement peint à l'écran.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    partie.demarrerChrono();
    demarrerMinuteur(d);
  }));
}

function valider(optionId, auto) {
  const { partie } = etat;
  if (!partie || partie.terminee) return;
  arreterMinuteur();
  // Évite un double clic qui validerait aussi le dilemme suivant.
  document.querySelectorAll('#options button').forEach((b) => { b.disabled = true; });
  partie.choisir(optionId, { auto });
  if (partie.terminee) afficherResultats();
  else afficherDilemme();
}

// ---------------------------------------------------------------------------
// Résultats

/**
 * Regroupe tout ce que la partie a produit. Prêt à être envoyé plus tard à une
 * API (section 8) — AUCUN ENVOI n'est fait dans cette version.
 */
function construireResultatPartie() {
  const { donnees, partie, infos } = etat;
  const axesIds = donnees.axes.map((a) => a.id);
  const { bruts, scores, anomalies } = calculerScores(donnees.dilemmes, partie.choix, axesIds);
  anomalies.forEach((axe) => console.warn(`[scores] L'axe « ${axe} » n'est touché par aucun dilemme : score affiché à 50.`));
  const instinct = scoreInstinct(donnees.dilemmes, partie.choix);
  const coherence = scoreCoherence(donnees.dilemmes, partie.choix);
  const { profil, top } = choisirProfil(donnees.profils, scores, axesIds);
  return {
    version: 1,
    debut: partie.debutPartie.toISOString(),
    fin: new Date().toISOString(),
    infos,
    choix: partie.choix.map((c) => ({ ...c })),
    scores: { bruts, normalises: scores },
    instinct,
    coherence,
    profil: { id: profil.id, top },
  };
}

function afficherResultats() {
  const { donnees } = etat;
  const resultat = construireResultatPartie();
  etat.resultatPartie = resultat;
  const axesIds = donnees.axes.map((a) => a.id);
  const scores = resultat.scores.normalises;
  const profil = donnees.profils.find((p) => p.id === resultat.profil.id);

  $('#nom-profil').textContent = profil.nom;
  $('#description-profil').textContent = profil.description;

  // Liste texte des scores : alternative accessible au radar.
  const liste = $('#liste-scores');
  liste.replaceChildren(...donnees.axes.map((a) => {
    const li = document.createElement('li');
    li.title = a.description;
    li.innerHTML = '<span></span><strong></strong>';
    li.firstChild.textContent = a.nom;
    li.lastChild.textContent = scores[a.id];
    return li;
  }));

  const { textes } = donnees;
  $('#titre-instinct').textContent = textes.instinct.titre;
  afficherCurseur(
    $('#bloc-instinct'),
    resultat.instinct.position,
    resultat.instinct.position === null ? textes.instinct.absent : texteZone(textes.instinct.zones, resultat.instinct.position)
  );
  $('#titre-coherence').textContent = textes.coherence.titre;
  afficherJauge($('#bloc-coherence'), resultat.coherence.score, texteZone(textes.coherence.zones, resultat.coherence.score));

  const marques = textesMarques(textes, scores, axesIds);
  $('#bloc-textes').hidden = marques.length === 0;
  $('#textes-marques').replaceChildren(...marques.map((t) => {
    const li = document.createElement('li');
    li.textContent = t.texte;
    return li;
  }));

  afficherEcran('ecran-resultats');
  afficherRadar($('#radar'), donnees.axes, scores);
}

// ---------------------------------------------------------------------------
// Démarrage

function nouvellePartie() {
  arreterMinuteur();
  etat.partie = new Partie(etat.donnees.dilemmes);
  etat.resultatPartie = null;
  afficherDilemme();
}

function brancherEvenements() {
  document.addEventListener('click', (e) => {
    const bouton = e.target.closest('[data-action]');
    if (!bouton) return;
    switch (bouton.dataset.action) {
      case 'commencer':
        afficherEcran('ecran-avertissement');
        break;
      case 'vers-infos':
        afficherEcran('ecran-infos');
        break;
      case 'passer':
        etat.infos = null;
        nouvellePartie();
        break;
      case 'telecharger': {
        const r = etat.resultatPartie;
        telechargerProfil({
          titreJeu: TITRE_JEU,
          profil: etat.donnees.profils.find((p) => p.id === r.profil.id),
          axes: etat.donnees.axes,
          scores: r.scores.normalises,
          instinct: r.instinct.position,
          coherence: r.coherence.score,
        });
        break;
      }
      case 'rejouer':
        nouvellePartie();
        break;
    }
  });
  $('#formulaire-infos').addEventListener('submit', (e) => {
    e.preventDefault();
    etat.infos = lireInfos();
    nouvellePartie();
  });
  $('#champ-situation').addEventListener('change', majChampsConditionnels);
}

async function demarrer() {
  brancherEvenements();
  brancherConfirmationSortie();
  try {
    etat.donnees = await chargerDonnees();
    $('#nb-dilemmes').textContent = String(etat.donnees.dilemmes.length);
    // Préchargement des illustrations pendant l'accueil, pour qu'elles
    // apparaissent en même temps que le texte.
    etat.donnees.dilemmes.forEach((d) => d.illustration && chargerIllustration(d.illustration));
  } catch (erreur) {
    console.error(erreur);
    $('#message-erreur').textContent = erreur.message;
    afficherEcran('ecran-erreur');
  }
}

demarrer();
