<?php
/* La Chambre 99 · inscriptions publiques
   GET  : état du workshop (places, complet, lieu, tarif) pour la page
   POST : nouvelle inscription → enregistrée, e-mail à la personne (demande reçue ou liste d'attente), e-mail à Drickson */
require __DIR__ . '/lib.php';

$r = c99_reglages();
$etat = function ($list) use ($r) {
  $prises = c99_prises($list);
  $complet = $prises >= (int)$r['places'];
  return [
    'ouvert' => c99_ouvert($r) && (!$complet || $r['attente']),
    'attente' => (bool)$r['attente'],
    'tel_requis' => (bool)$r['tel_requis'],
    'date' => c99_date_courte($r),
    'jour' => c99_jour($r),
    'places' => (int)$r['places'],
    'restantes' => max(0, (int)$r['places'] - $prises),
    'complet' => $complet,
    'adresse' => $r['adresse'],
    'tarif' => $r['tarif'],
    'debut' => date('H:i', c99_debut_ts($r)),
    'debut_iso' => date('c', c99_debut_ts($r)),
  ];
};

if ($_SERVER['REQUEST_METHOD'] === 'GET') c99_reply(200, $etat(c99_list()));
if ($_SERVER['REQUEST_METHOD'] !== 'POST') c99_reply(405, ['ok' => false]);

$in = c99_input();
// Piège à robots : champ invisible pour les humains
if (!empty($in['site'])) c99_reply(200, ['ok' => true, 'statut' => 'recue']);

$clean = fn($s, $n) => trim(mb_substr(preg_replace('/[\x00-\x1F\x7F]+/u', ' ', (string)($s ?? '')), 0, $n));
$i = [
  'prenom' => $clean($in['prenom'] ?? '', 60),
  'nom' => $clean($in['nom'] ?? '', 60),
  'email' => mb_strtolower($clean($in['email'] ?? '', 120)),
  'tel' => $clean($in['tel'] ?? '', 30),
];
$bad = [];
if ($i['prenom'] === '') $bad[] = 'prenom';
if ($i['nom'] === '') $bad[] = 'nom';
if (!filter_var($i['email'], FILTER_VALIDATE_EMAIL) || !preg_match('/\.[^.@]{2,}$/', $i['email'])) $bad[] = 'email';
if ($i['tel'] === '' && $r['tel_requis']) $bad[] = 'tel';
elseif ($i['tel'] !== '' && !preg_match('/^\+?[\d\s.\-()]{10,}$/', $i['tel'])) $bad[] = 'tel';
if ($bad) c99_reply(400, ['ok' => false, 'erreur' => 'champs', 'champs' => $bad]);
if (!c99_ouvert($r)) c99_reply(403, ['ok' => false, 'erreur' => 'ferme']);

// Limite : 20 inscriptions par heure et par adresse IP (des amis peuvent s’inscrire sur le même wifi)
$ipf = c99_dir() . '/ip.json';
$ips = json_decode(@file_get_contents($ipf) ?: '{}', true) ?: [];
$ip = hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . 'c99');
$ips = array_filter(array_map(fn($l) => array_values(array_filter($l, fn($t) => $t > time() - 3600)), $ips));
$ips[$ip] ??= [];
if (count($ips[$ip]) >= 20) c99_reply(429, ['ok' => false, 'erreur' => 'trop']);
$ips[$ip][] = time();
@file_put_contents($ipf, json_encode($ips), LOCK_EX);

$res = c99_with_list(function (&$list) use ($i, $r) {
  foreach ($list as $x) {
    if ($x['email'] === $i['email'] && !in_array($x['statut'], ['annulee', 'refusee'], true)) return ['deja' => $x['statut']];
  }
  $complet = c99_prises($list) >= (int)$r['places'];
  if ($complet && !$r['attente']) return ['complet' => true];
  $i += [
    'id' => date('Ymd-His') . '-' . bin2hex(random_bytes(3)),
    'jeton' => bin2hex(random_bytes(16)),
    'statut' => $complet ? 'attente' : 'recue',
    'cree' => date('c'), 'maj' => date('c'),
    'note' => '', 'paypal_envoye' => null, 'paye' => null, 'mails' => [],
  ];
  $list[] = $i;
  return ['i' => $i, 'rang' => c99_rang_attente($list, $i['id'])];
});
if (isset($res['complet'])) c99_reply(409, ['ok' => false, 'erreur' => 'complet']);
if (isset($res['deja'])) c99_reply(409, ['ok' => false, 'erreur' => 'deja', 'statut' => $res['deja']]);

$i = $res['i'];
/* Validation automatique : sans attendre Drickson, la personne reçoit le lien de paiement
   (ou sa confirmation directement s'il n'y a pas de paiement). */
$auto = $i['statut'] === 'recue' && $r['validation'] === 'auto';
$pp = c99_paypal($r['paypal'], (float)$r['montant']);
if ($auto && !$pp) {
  $i = c99_with_list(function (&$list) use ($i) {
    foreach ($list as &$x) if ($x['id'] === $i['id']) { $x['statut'] = 'confirmee'; $x['maj'] = date('c'); c99_log($x, 'Confirmée automatiquement'); return $x; }
  });
}
if ($auto && $pp) {
  c99_with_list(function (&$list) use ($i) { foreach ($list as &$x) if ($x['id'] === $i['id']) $x['paypal_envoye'] = date('c'); });
}
$k = $i['statut'] === 'attente' ? 'attente' : ($i['statut'] === 'confirmee' ? 'confirmee' : ($auto ? 'paiement' : 'recue'));
$ok = c99_envoyer($k, $i, $r, $res['rang']);
$noms = ['attente' => 'Liste d’attente', 'confirmee' => 'Confirmation', 'paiement' => 'Lien de paiement', 'recue' => 'Demande reçue'];
c99_with_list(function (&$list) use ($i, $ok, $k, $noms) {
  foreach ($list as &$x) if ($x['id'] === $i['id']) c99_log($x, $ok === null ? 'Inscription (e-mail automatique coupé)' : 'E-mail « ' . $noms[$k] . ' »' . ($ok ? ' envoyé' : ' : échec d’envoi'));
});
if ($r['notif']) {
  c99_mail_notif('La Chambre 99 · Nouvelle inscription : ' . $i['prenom'] . ' ' . $i['nom'], [
    ['titre' => $i['prenom'] . ' ' . $i['nom']],
    ['details' => [
      ['E-mail', $i['email'], 'mailto:' . $i['email']],
      $i['tel'] ? ['Téléphone', $i['tel'], 'tel:' . preg_replace('/[^\d+]/', '', $i['tel'])] : null,
      ['Statut', $i['statut'] === 'attente' ? 'Liste d’attente (n° ' . $res['rang'] . ')' : ($i['statut'] === 'confirmee' ? 'Confirmée automatiquement' : ($auto ? 'Lien de paiement envoyé' : 'À confirmer'))],
    ]],
  ]);
}
c99_reply(200, ['ok' => true, 'statut' => $i['statut'], 'rang' => $res['rang'], 'suite' => $k]);
