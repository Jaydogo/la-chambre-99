<?php
/* La Chambre 99 · page perso d'un inscrit (lien envoyé dans la confirmation)
   GET ?t=jeton        : infos de la place
   GET ?t=jeton&ics=1  : fichier calendrier
   POST {t, annuler}   : annule la place, prévient Drickson (et la première personne en liste d'attente) */
require __DIR__ . '/lib.php';

$t = (string)($_GET['t'] ?? c99_input()['t'] ?? '');
if (!preg_match('/^[a-f0-9]{32}$/', $t)) c99_reply(404, ['ok' => false]);
$r = c99_reglages();
$find = function ($list) use ($t) { foreach ($list as $x) if (hash_equals($x['jeton'], $t)) return $x; return null; };
$i = $find(c99_list());
if (!$i) c99_reply(404, ['ok' => false]);

if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['ics'])) {
  $deb = c99_debut_ts($r);
  $fin = $r['fin'] ? strtotime(date('Y-m-d', $deb) . ' ' . $r['fin']) : $deb + 3 * 3600;
  $z = fn($ts) => gmdate('Ymd\THis\Z', $ts);
  $esc = fn($s) => preg_replace('/([,;\\\\])/', '\\\\$1', str_replace("\n", '\n', $s));
  header('Content-Type: text/calendar; charset=utf-8');
  header('Content-Disposition: attachment; filename="la-chambre-99.ics"');
  echo "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//La Chambre 99//FR\r\nBEGIN:VEVENT\r\nUID:{$i['id']}@chambre99.dake.studio\r\nDTSTAMP:" . $z(time())
    . "\r\nDTSTART:" . $z($deb) . "\r\nDTEND:" . $z($fin) . "\r\nSUMMARY:" . $esc('La Chambre 99 · Workshop freestyle')
    . ($r['adresse'] ? "\r\nLOCATION:" . $esc($r['adresse']) : '') . "\r\nDESCRIPTION:" . $esc("Avec Drickson (@drickson99). Ta place : " . c99_lien($i))
    . "\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
  exit;
}

$pp = c99_paypal($r['paypal'], (float)$r['montant']);
$vue = fn($i) => [
  'ok' => true,
  'prenom' => $i['prenom'], 'statut' => $i['statut'],
  'jour' => c99_jour($r), 'date' => c99_date_courte($r), 'debut' => date('H:i', c99_debut_ts($r)), 'horaires' => c99_horaires($r),
  'adresse' => $i['statut'] === 'confirmee' ? $r['adresse'] : '',
  'tarif' => $r['tarif'], 'infos' => $i['statut'] === 'confirmee' ? $r['infos'] : '',
  'paypal' => $i['statut'] === 'confirmee' && !$i['paye'] && $i['paypal_envoye'] && $pp ? $pp : '',
  'paye' => (bool)$i['paye'],
];
if ($_SERVER['REQUEST_METHOD'] === 'GET') c99_reply(200, $vue($i));

$in = c99_input();
if (empty($in['annuler'])) c99_reply(400, ['ok' => false]);
$res = c99_with_list(function (&$list) use ($t) {
  $avant = c99_prises($list);
  foreach ($list as &$x) {
    if (!hash_equals($x['jeton'], $t)) continue;
    if (in_array($x['statut'], ['annulee', 'refusee'], true)) return ['i' => $x];
    $x['statut'] = 'annulee'; $x['maj'] = date('c'); c99_log($x, 'Annulée par la personne');
    $moi = $x;
  }
  unset($x);
  return ['i' => $moi, 'moi' => true, 'libere' => c99_prises($list) < $avant, 'attente' => count(array_filter($list, fn($y) => $y['statut'] === 'attente'))];
});
$i = $res['i'];
if (!empty($res['moi'])) {
  $ok = c99_envoyer('annulee', $i, $r);
  if ($ok !== null) c99_with_list(function (&$list) use ($i, $ok) { foreach ($list as &$x) if ($x['id'] === $i['id']) c99_log($x, 'E-mail « Annulation »' . ($ok ? ' envoyé' : ' : échec d’envoi')); });
}
if (!empty($res['libere'])) {
  c99_mail_notif('La Chambre 99 · Annulation : ' . $i['prenom'] . ' ' . $i['nom'], [
    ['titre' => 'Une place s’est libérée.'],
    $i['prenom'] . ' ' . $i['nom'] . ' (' . $i['email'] . ') a annulé sa place.' . ($res['attente'] ? ' ' . $res['attente'] . ' personne' . ($res['attente'] > 1 ? 's' : '') . ' en liste d’attente : tu peux en confirmer une depuis les inscriptions.' : ''),
  ]);
}
c99_reply(200, $vue($i));
