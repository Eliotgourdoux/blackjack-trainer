/* Inventaire réel de jetons du joueur (banque = somme des jetons qu'il possède).
   Règles :
   - Un jeton ne change jamais de valeur : seul un ÉCHANGE explicite (rendu visible par le jeu) transforme
     un jeton en jetons plus petits, et seulement quand c'est strictement nécessaire (mise impossible à former).
   - L'échange est minimal : on casse le plus petit jeton suffisant, en coupures immédiatement inférieures,
     et on recommence seulement si besoin (500 -> 5×100, 100 -> 4×25, 25 -> 5×5, 5 -> 5×1, 1 -> 2×0,5).
   - Luigi paie le gain avec le MOINS de jetons possible (demande d'Eliot, 07/11) : 5×5 misés et gagnés -> un jeton de 25.
   - Regroupement automatique (07/11) : quand une petite coupure s'accumule, Luigi l'échange contre la coupure du dessus
     (regrouper) ; on garde toujours assez de petits jetons pour miser. colorUp() reste le regroupement complet.
   - Jetons spéciaux « trop d'argent » (07/11) : 10 000, 100 000, 1 M, 10 M, 100 M (chaîne ×10 au-dessus de 1 000).
   - Plafond : 1 milliard (PLAFOND). Luigi ne paie jamais au-delà ; une mise de départ plus grosse est ramenée à 1 milliard.
   Calculs en demi-euros entiers (pas d'erreur d'arrondi). Expose window.JETONS (et module.exports). */
(function () {
  var VALS = [100000000, 10000000, 1000000, 100000, 10000, 1000, 500, 100, 25, 5, 1, 0.5];   // du plus grand au plus petit
  var SPECIAUX = [100000000, 10000000, 1000000, 100000, 10000];   // jetons spéciaux (gros montants)
  var PLAFOND = 1000000000;                                        // banque maximale : 1 milliard
  var U = function (v) { return Math.round(v * 2); };        // en demi-euros
  var NEXT = { 100000000: [10000000, 10], 10000000: [1000000, 10], 1000000: [100000, 10], 100000: [10000, 10], 10000: [1000, 10], 1000: [500, 2], 500: [100, 5], 100: [25, 4], 25: [5, 5], 5: [1, 5], 1: [0.5, 2] };

  function empty() { var o = {}; VALS.forEach(function (v) { o[v] = 0; }); return o; }
  function clone(inv) { var o = empty(); VALS.forEach(function (v) { o[v] = inv[v] || 0; }); return o; }
  function value(inv) { var s = 0; VALS.forEach(function (v) { s += U(v) * (inv[v] || 0); }); return s / 2; }
  function listValue(list) { var s = 0; list.forEach(function (v) { s += U(v); }); return s / 2; }
  function count(inv) { var n = 0; VALS.forEach(function (v) { n += inv[v] || 0; }); return n; }
  function add(inv, list) { list.forEach(function (v) { inv[v] = (inv[v] || 0) + 1; }); return inv; }
  function has(inv, list) {
    var need = {}; list.forEach(function (v) { need[v] = (need[v] || 0) + 1; });
    return Object.keys(need).every(function (k) { return (inv[k] || 0) >= need[k]; });
  }
  function remove(inv, list) { list.forEach(function (v) { inv[v]--; }); return inv; }
  // décomposition « logique » d'un montant (Luigi a toutes les coupures)
  function greedy(amount) {
    var r = U(amount), out = [];
    VALS.forEach(function (v) { while (r >= U(v)) { out.push(v); r -= U(v); } });
    return out;
  }
  // former exactement `amount` avec les jetons de l'inventaire, sans échange (chaîne divisible : glouton exact)
  function compose(inv, amount, maxVal) {
    var r = U(amount), out = [];
    VALS.forEach(function (v) {
      if (maxVal !== undefined && v > maxVal) return;
      var k = Math.min(inv[v] || 0, Math.floor(r / U(v)));
      for (var i = 0; i < k; i++) out.push(v);
      r -= k * U(v);
    });
    return r === 0 ? out : null;
  }
  // casser un jeton en coupure immédiatement inférieure
  function breakChip(inv, v) {
    var n = NEXT[v]; inv[v]--; var get = [];
    for (var i = 0; i < n[1]; i++) get.push(n[0]);
    add(inv, get);
    return { give: v, get: get };
  }
  // Prendre `amount` dans l'inventaire ; échanges minimaux si impossible autrement. Renvoie null si pas assez.
  function takeAmount(inv, amount, prefer) {
    if (value(inv) < amount) return null;
    var ex = [], chips;
    if (prefer && has(inv, prefer) && listValue(prefer) === amount) { remove(inv, prefer); return { chips: prefer.slice(), exchanges: ex }; }
    for (var guard = 0; guard < 60; guard++) {
      chips = compose(inv, amount);
      if (chips) { remove(inv, chips); return { chips: chips, exchanges: ex }; }
      // reste non couvert par la tentative gloutonne -> casser le plus petit jeton qui le dépasse
      var r = U(amount);
      VALS.forEach(function (v) { var k = Math.min(inv[v] || 0, Math.floor(r / U(v))); r -= k * U(v); });
      var c = null;
      for (var i = VALS.length - 1; i >= 0; i--) { if ((inv[VALS[i]] || 0) > 0 && U(VALS[i]) > r && NEXT[VALS[i]]) { c = VALS[i]; break; } }
      if (c === null) return null;
      ex.push(breakChip(inv, c));
    }
    return null;
  }
  // Prendre UN jeton de valeur v (bouton de mise) : le jeton lui-même, sinon des petits jetons qui font v,
  // sinon échange minimal d'un jeton plus gros.
  function take(inv, v) {
    if ((inv[v] || 0) > 0) { inv[v]--; return { chips: [v], exchanges: [] }; }
    var small = compose(inv, v, v);
    if (small) { remove(inv, small); return { chips: small, exchanges: [] }; }
    return takeAmount(inv, v);
  }
  // paiement d'une mise gagnée : le gain (mise, ou 1,5 × mise au blackjack) avec le moins de jetons possible
  function payout(betChips, blackjack) {
    return greedy(listValue(betChips) * (blackjack ? 1.5 : 1));
  }
  // regroupement automatique : au-delà de GARDE + lot jetons d'une coupure, un lot part chez Luigi contre un gros jeton
  // (5×0,5->1, 5×1->5, 5×5->25, 4×25->100, 5×100->500, 2×500->1000, puis 10× pour les jetons spéciaux).
  // Après : au plus 2×0,5, 8×1, 16×5, 13×25, 10×100, 3×500, 13×1 000 et 13 de chaque jeton spécial sous 100 M.
  var GARDE = { 0.5: 1, 1: 4, 5: 12, 25: 10, 100: 6, 500: 2, 1000: 4, 10000: 4, 100000: 4, 1000000: 4, 10000000: 4 };
  function regrouper(inv) {
    var ex = [];
    for (var i = VALS.length - 1; i > 0; i--) {
      var small = VALS[i], big = VALS[i - 1], per = U(big) / U(small);
      while ((inv[small] || 0) >= GARDE[small] + per) {
        var give = []; for (var k = 0; k < per; k++) give.push(small);
        remove(inv, give); inv[big] = (inv[big] || 0) + 1; ex.push({ give: give, get: [big] });
      }
    }
    return ex;
  }
  // banque de départ « raisonnable » : quelques 5 et 25 pour pouvoir miser sans change, le reste en gros
  function buyIn(amount) {
    var inv = empty(), r = U(amount);
    var frac = r % 2; if (frac) { inv[0.5] = 1; r -= 1; }
    var k5 = Math.min(10, Math.floor(r * 0.3 / U(5))); inv[5] += k5; r -= k5 * U(5);
    var k25 = Math.min(8, Math.floor(r * 0.4 / U(25))); inv[25] += k25; r -= k25 * U(25);
    add(inv, greedy(r / 2));
    return inv;
  }
  // regroupement demandé par le joueur (bouton « échanger mes jetons ») : petits -> gros, en échanges visibles
  function colorUp(inv) {
    var ex = [];
    for (var i = VALS.length - 1; i > 0; i--) {
      var small = VALS[i], big = VALS[i - 1], per = U(big) / U(small);
      while ((inv[small] || 0) >= per + (small === 5 ? 4 : small === 25 ? 4 : 0)) {  // on garde quelques petits pour miser
        var give = []; for (var k = 0; k < per; k++) give.push(small);
        remove(inv, give); inv[big]++; ex.push({ give: give, get: [big] });
      }
    }
    return ex;
  }
  // chargement d'une sauvegarde : inventaire valide et cohérent avec la banque, sinon conversion
  function fromSave(inv, bank) {
    if (inv && typeof inv === 'object' && VALS.every(function (v) { return Number.isInteger(inv[v] || 0) && (inv[v] || 0) >= 0; })) {
      var c = clone(inv); if (Math.abs(value(c) - bank) < 0.01) return c;
    }
    return buyIn(bank);
  }
  // montant ramené au plafond (1 milliard)
  function plafonner(x) { return Math.min(PLAFOND, x); }
  var JETONS = { VALS: VALS, SPECIAUX: SPECIAUX, PLAFOND: PLAFOND, plafonner: plafonner, empty: empty, clone: clone, value: value, listValue: listValue, count: count, add: add, has: has, remove: remove,
    greedy: greedy, compose: compose, take: take, takeAmount: takeAmount, payout: payout, regrouper: regrouper, buyIn: buyIn, colorUp: colorUp, fromSave: fromSave };
  if (typeof window !== 'undefined') window.JETONS = JETONS;
  if (typeof module !== 'undefined' && module.exports) module.exports = JETONS;
})();
