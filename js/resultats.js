// resultats.js — affichage du radar, du curseur, de la jauge et export PNG.
/* global Chart */

let radar = null;

/** Lit une variable CSS du thème. */
function couleur(nom) {
  return getComputedStyle(document.documentElement).getPropertyValue(nom).trim();
}

/** Ajoute une opacité (0-1) à une couleur hexadécimale #rrggbb. */
function transparence(hex, alpha) {
  const a = Math.round(alpha * 255).toString(16).padStart(2, '0');
  return hex + a;
}

const POLICE = '"Atkinson Hyperlegible Next", system-ui, sans-serif';
const POLICE_LECTURE = '"Newsreader", Georgia, serif';

/** Palette du thème, lue une fois dans le CSS. */
function palette() {
  return {
    nuit: couleur('--nuit'),
    texte: couleur('--texte'),
    texte2: couleur('--texte-2'),
    texte3: couleur('--texte-3'),
    rail: couleur('--rail'),
    ambre: couleur('--ambre'),
  };
}

/** Plugin Chart.js : affiche la valeur de chaque point du radar. */
const pluginValeurs = {
  id: 'valeursRadar',
  afterDatasetsDraw(chart) {
    const opts = chart.options.plugins.valeursRadar;
    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    const valeurs = chart.data.datasets[0].data;
    const centre = { x: chart.scales.r.xCenter, y: chart.scales.r.yCenter };
    ctx.save();
    ctx.font = `600 ${opts.taille}px ${POLICE_LECTURE}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    meta.data.forEach((point, i) => {
      // Étiquette décalée vers l'extérieur, pour ne pas masquer le point.
      const dx = point.x - centre.x;
      const dy = point.y - centre.y;
      const dist = Math.hypot(dx, dy) || 1;
      const decalage = opts.taille * 1.3;
      const x = point.x + (dx / dist) * decalage;
      const y = point.y + (dy / dist) * decalage;
      const texte = String(valeurs[i]);
      const largeur = ctx.measureText(texte).width + opts.taille * 0.7;
      const hauteur = opts.taille * 1.5;
      ctx.fillStyle = opts.fond;
      ctx.beginPath();
      ctx.roundRect(x - largeur / 2, y - hauteur / 2, largeur, hauteur, 4);
      ctx.fill();
      ctx.fillStyle = opts.texte;
      ctx.fillText(texte, x, y + 0.5);
    });
    ctx.restore();
  },
};

/** Configuration commune du radar, à l'écran comme dans l'image exportée. */
function configRadar(axes, scores, { echelle = 1, animation = true, infobulles = true } = {}) {
  const p = palette();
  const etroit = echelle === 1 && window.innerWidth < 480;
  // Sur petit écran, les noms en plusieurs mots passent sur deux lignes.
  const nomAxe = (nom) => {
    if (!etroit || !nom.includes(' ')) return nom;
    const mots = nom.split(' ');
    const milieu = Math.ceil(mots.length / 2);
    return [mots.slice(0, milieu).join(' '), mots.slice(milieu).join(' ')];
  };
  return {
    type: 'radar',
    data: {
      labels: axes.map((a) => nomAxe(a.nom)),
      datasets: [{
        data: axes.map((a) => scores[a.id]),
        backgroundColor: transparence(p.ambre, 0.2),
        borderColor: p.ambre,
        borderWidth: 2 * echelle,
        pointBackgroundColor: p.ambre,
        pointBorderColor: p.nuit,
        pointBorderWidth: 2 * echelle,
        pointRadius: 4 * echelle,
        pointHoverRadius: 6 * echelle,
      }],
    },
    options: {
      responsive: echelle === 1,
      // Export : taille en pixels fixe, quelle que soit la densité de l'écran
      // (sinon le radar est dessiné 2 ou 3 fois trop grand sur mobile).
      ...(echelle === 1 ? {} : { devicePixelRatio: 1 }),
      maintainAspectRatio: false,
      animation: animation ? { duration: 900, easing: 'easeOutQuart' } : false,
      layout: { padding: 4 * echelle },
      scales: {
        r: {
          min: 0,
          max: 100,
          ticks: { display: false, stepSize: 25 },
          grid: { color: p.rail, lineWidth: echelle },
          angleLines: { color: transparence(p.texte, 0.08), lineWidth: echelle },
          pointLabels: {
            color: p.texte2,
            padding: (etroit ? 12 : 16) * echelle,
            font: { family: POLICE, size: (etroit ? 11 : 14) * echelle },
          },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: infobulles ? {
          backgroundColor: '#1d2437',
          borderColor: transparence(p.texte, 0.18),
          borderWidth: 1,
          titleColor: p.texte,
          bodyColor: p.texte2,
          titleFont: { family: POLICE, weight: '600', size: 14 },
          bodyFont: { family: POLICE, size: 13 },
          padding: 12,
          displayColors: false,
          callbacks: {
            title: (items) => `${axes[items[0].dataIndex].nom} : ${items[0].raw}`,
            label: (item) => axes[item.dataIndex].description,
          },
        } : { enabled: false },
        valeursRadar: { taille: 14 * echelle, fond: p.nuit, texte: p.texte },
      },
    },
    plugins: [pluginValeurs],
  };
}

/** Dessine (ou redessine) le radar à 8 axes. */
export async function afficherRadar(canvas, axes, scores) {
  if (radar) radar.destroy();
  await document.fonts.ready;
  radar = new Chart(canvas, configRadar(axes, scores));
  return radar;
}

/** Positionne le curseur Instinctif / Réfléchi (position 0-100 ou null). */
export function afficherCurseur(conteneur, position, texte) {
  const bloc = conteneur.querySelector('.curseur');
  const pastille = conteneur.querySelector('.curseur-pastille');
  const legende = conteneur.querySelector('.curseur-texte');
  if (position === null) {
    bloc.hidden = true;
  } else {
    bloc.hidden = false;
    pastille.style.left = `${position}%`;
    bloc.setAttribute('aria-valuenow', String(position));
    bloc.setAttribute('aria-valuetext', `${position} sur 100, de instinctif (0) à réfléchi (100)`);
  }
  legende.textContent = texte || '';
}

/** Remplit la jauge de cohérence, ou la masque si score est null. */
export function afficherJauge(conteneur, score, texte) {
  if (score === null) {
    conteneur.hidden = true;
    return;
  }
  conteneur.hidden = false;
  conteneur.querySelector('.jauge-valeur').textContent = `${score} %`;
  conteneur.querySelector('.jauge-remplissage').style.transform = `scaleX(${score / 100})`;
  conteneur.querySelector('.jauge').setAttribute('aria-valuenow', String(score));
  conteneur.querySelector('.jauge-texte').textContent = texte;
}

/** Découpe un texte en lignes tenant dans `largeur` pixels. */
function decouperLignes(ctx, texte, largeur) {
  const lignes = [];
  let ligne = '';
  for (const mot of texte.split(' ')) {
    const essai = ligne ? `${ligne} ${mot}` : mot;
    if (ctx.measureText(essai).width > largeur && ligne) {
      lignes.push(ligne);
      ligne = mot;
    } else {
      ligne = essai;
    }
  }
  if (ligne) lignes.push(ligne);
  return lignes;
}

/**
 * Génère une image PNG (profil, radar, curseur, cohérence) et la télécharge.
 * Tout se fait dans le navigateur, aux couleurs du jeu.
 */
export async function telechargerProfil({ titreJeu, profil, axes, scores, instinct, coherence }) {
  await document.fonts.ready;
  const p = palette();
  const L = 1080;
  const marge = 80;
  const large = L - 2 * marge;
  const tailleRadar = L; // toute la largeur : les étiquettes débordent dans les marges
  const hauteurRadar = 720; // le radar est limité en largeur par ses étiquettes

  // Radar redessiné hors écran, sans animation.
  const toile = document.createElement('canvas');
  toile.width = tailleRadar;
  toile.height = hauteurRadar;
  const radarExport = new Chart(toile, configRadar(axes, scores, { echelle: 2, animation: false, infobulles: false }));

  const mesure = document.createElement('canvas').getContext('2d');
  mesure.font = `400 32px ${POLICE_LECTURE}`;
  const lignes = decouperLignes(mesure, profil.description, large);

  const hauteur = marge + 40 + 56 + 48 + 80 + 32 + lignes.length * 50 + 48 + hauteurRadar + 48
    + (instinct !== null ? 130 : 0) + (coherence !== null ? 110 : 0) + marge;

  const image = document.createElement('canvas');
  image.width = L;
  image.height = hauteur;
  const c = image.getContext('2d');
  c.fillStyle = p.nuit;
  c.fillRect(0, 0, L, hauteur);
  c.textBaseline = 'top';

  let y = marge;
  c.fillStyle = p.texte2;
  c.font = `500 30px ${POLICE_LECTURE}`;
  c.fillText(titreJeu, marge, y);
  y += 40 + 56;

  c.font = `400 28px ${POLICE}`;
  c.fillText('Votre profil', marge, y);
  y += 48;

  c.fillStyle = p.texte;
  c.font = `400 80px ${POLICE_LECTURE}`;
  c.fillText(profil.nom, marge, y);
  y += 80 + 32;

  c.font = `400 32px ${POLICE_LECTURE}`;
  for (const ligne of lignes) {
    c.fillText(ligne, marge, y);
    y += 50;
  }
  y += 48;

  c.drawImage(toile, (L - tailleRadar) / 2, y, tailleRadar, hauteurRadar);
  radarExport.destroy();
  y += hauteurRadar + 48;

  const filet = (yy) => {
    c.fillStyle = transparence(p.texte, 0.09);
    c.fillRect(marge, yy, large, 2);
  };

  if (instinct !== null) {
    filet(y);
    y += 40;
    c.font = `400 28px ${POLICE}`;
    c.fillStyle = p.texte3;
    c.textAlign = 'left';
    c.fillText('Instinctif', marge, y);
    c.textAlign = 'right';
    c.fillText('Réfléchi', L - marge, y);
    c.textAlign = 'left';
    const yPiste = y + 62;
    c.fillStyle = p.rail;
    c.fillRect(marge, yPiste - 3, large, 6);
    c.fillStyle = p.texte;
    c.beginPath();
    c.arc(marge + 16 + ((large - 32) * instinct) / 100, yPiste, 16, 0, Math.PI * 2);
    c.fill();
    y += 130;
  }
  if (coherence !== null) {
    filet(y);
    y += 40;
    c.font = `600 28px ${POLICE}`;
    c.fillStyle = p.texte;
    c.fillText('Cohérence', marge, y);
    c.textAlign = 'right';
    c.font = `600 32px ${POLICE_LECTURE}`;
    c.fillText(`${coherence} %`, L - marge, y - 2);
    c.textAlign = 'left';
    c.fillStyle = p.rail;
    c.fillRect(marge, y + 56, large, 6);
    c.fillStyle = p.texte;
    c.fillRect(marge, y + 56, (large * coherence) / 100, 6);
  }

  image.toBlob((blob) => {
    const lien = document.createElement('a');
    lien.href = URL.createObjectURL(blob);
    lien.download = 'mon-profil-moral.png';
    document.body.appendChild(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(lien.href), 1000);
  }, 'image/png');
}
