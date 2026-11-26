/* Web Worker de la simulation Monte Carlo (js/simu-worker.js).
   Protocole (docs/INTERFACE-COMPTAGE-SIMU.md) :
     reçoit  { type: 'run', id, params }
     envoie  { type: 'progress', id, fait, total } (~10 fois par run)
             puis { type: 'result', id, resultat } ou { type: 'erreur', id, message }.
   Aucun appel réseau, aucun usage de TRACK. */
/* strategy.js n'expose window.BJ que si window existe : on l'aliase avant de charger les scripts. */
self.window = self;
importScripts('strategy.js', 'comptage.js', 'simu-moteur.js');

self.onmessage = function (e) {
  var m = e.data || {};
  if (m.type !== 'run') return;
  var id = m.id;
  try {
    var resultat = self.SIMU.run(m.params || {}, function (fait, total) {
      self.postMessage({ type: 'progress', id: id, fait: fait, total: total });
    });
    self.postMessage({ type: 'result', id: id, resultat: resultat });
  } catch (err) {
    self.postMessage({ type: 'erreur', id: id, message: String(err && err.message || err) });
  }
};
