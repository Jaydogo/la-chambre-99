<?php
/* La Chambre 99 · back office (/admin)
   Accès par un code choisi à la première visite (gardé haché hors du dossier public).
   Actions : liste, confirmer, liste d'attente, refuser, rouvrir, supprimer, note, lien PayPal, payé, réglages, export. */
require dirname(__DIR__) . '/api/lib.php';

session_name('c99admin');
session_set_cookie_params(['lifetime' => 60 * 60 * 24 * 30, 'path' => '/admin/', 'secure' => c99_en_ligne(), 'httponly' => true, 'samesite' => 'Strict']);
ini_set('session.gc_maxlifetime', (string)(60 * 60 * 24 * 30));
ini_set('session.save_path', c99_dir());
session_start();

$codeFile = c99_dir() . '/code.php';
$hash = is_file($codeFile) ? (include $codeFile) : '';
$in = c99_input(60000);
$action = $_GET['a'] ?? $in['a'] ?? '';

// Les requêtes qui modifient viennent du back office lui-même
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_SERVER['HTTP_X_C99'] ?? '') !== '1') c99_reply(403, ['ok' => false]);

// --- Connexion -----------------------------------------------------------
$tentFile = c99_dir() . '/tentatives.json';
$tent = json_decode(@file_get_contents($tentFile) ?: '{}', true) ?: [];
$ip = hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . 'c99');

if ($action === 'etat') c99_reply(200, ['code' => (bool)$hash, 'connecte' => !empty($_SESSION['ok'])]);

if ($action === 'creer') {
  if ($hash) c99_reply(403, ['ok' => false, 'erreur' => 'existe']);
  $c = (string)($in['code'] ?? '');
  if (mb_strlen($c) < 6) c99_reply(400, ['ok' => false, 'erreur' => 'court']);
  @file_put_contents($codeFile, '<?php return ' . var_export(password_hash($c, PASSWORD_DEFAULT), true) . ';', LOCK_EX);
  session_regenerate_id(true); $_SESSION['ok'] = 1;
  c99_reply(200, ['ok' => true]);
}

if ($action === 'connexion') {
  $l = array_values(array_filter($tent[$ip] ?? [], fn($t) => $t > time() - 900));
  if (count($l) >= 5) c99_reply(429, ['ok' => false, 'erreur' => 'bloque']);
  if ($hash && password_verify((string)($in['code'] ?? ''), $hash)) {
    unset($tent[$ip]); @file_put_contents($tentFile, json_encode($tent), LOCK_EX);
    session_regenerate_id(true); $_SESSION['ok'] = 1;
    c99_reply(200, ['ok' => true]);
  }
  $l[] = time(); $tent[$ip] = $l; @file_put_contents($tentFile, json_encode($tent), LOCK_EX);
  usleep(400000);
  c99_reply(401, ['ok' => false, 'erreur' => 'code', 'reste' => 5 - count($l)]);
}

if (empty($_SESSION['ok'])) c99_reply(401, ['ok' => false, 'erreur' => 'connexion']);

if ($action === 'deconnexion') { $_SESSION = []; session_destroy(); c99_reply(200, ['ok' => true]); }

if ($action === 'changer-code') {
  $c = (string)($in['code'] ?? '');
  if (mb_strlen($c) < 6) c99_reply(400, ['ok' => false, 'erreur' => 'court']);
  @file_put_contents($codeFile, '<?php return ' . var_export(password_hash($c, PASSWORD_DEFAULT), true) . ';', LOCK_EX);
  c99_reply(200, ['ok' => true]);
}

// --- Données ---------------------------------------------------------------
$r = c99_reglages();
$tout = function () use (&$r) {
  $list = c99_list();
  return ['ok' => true, 'inscriptions' => array_map('c99_public', array_reverse($list)), 'reglages' => $r,
    'prises' => c99_prises($list), 'paypal' => c99_paypal($r['paypal'], (float)$r['montant']), 'en_ligne' => c99_en_ligne()];
};

if ($action === 'liste') c99_reply(200, $tout());

if ($action === 'export') {
  header('Content-Type: text/csv; charset=utf-8');
  header('Content-Disposition: attachment; filename="la-chambre-99-inscriptions-' . date('Y-m-d') . '.csv"');
  $noms = ['recue' => 'À confirmer', 'confirmee' => 'Confirmée', 'attente' => 'Liste d’attente', 'annulee' => 'Annulée', 'refusee' => 'Refusée'];
  $o = fopen('php://output', 'w');
  fwrite($o, "\xEF\xBB\xBF");
  fputcsv($o, ['Prénom', 'Nom', 'E-mail', 'Téléphone', 'Statut', 'Inscrit le', 'Payé', 'Note'], ';');
  foreach (c99_list() as $i) fputcsv($o, [$i['prenom'], $i['nom'], $i['email'], $i['tel'], $noms[$i['statut']] ?? $i['statut'], date('d/m/Y H:i', strtotime($i['cree'])), $i['paye'] ? 'Oui' : '', $i['note']], ';');
  exit;
}

if ($action === 'reglages') {
  $n = $in['reglages'] ?? [];
  $r['places'] = max(1, min(500, (int)($n['places'] ?? $r['places'])));
  $r['ouvert'] = (bool)($n['ouvert'] ?? $r['ouvert']);
  $r['notif'] = (bool)($n['notif'] ?? $r['notif']);
  foreach (['adresse' => 200, 'tarif' => 40, 'debut' => 5, 'fin' => 5, 'infos' => 1000] as $k => $max) if (isset($n[$k])) $r[$k] = trim(mb_substr((string)$n[$k], 0, $max));
  if ($r['debut'] === '' || !preg_match('/^\d{1,2}:\d{2}$/', $r['debut'])) c99_reply(400, ['ok' => false, 'erreur' => 'debut']);
  if ($r['fin'] !== '' && !preg_match('/^\d{1,2}:\d{2}$/', $r['fin'])) c99_reply(400, ['ok' => false, 'erreur' => 'fin']);
  $r['montant'] = max(0, round((float)str_replace(',', '.', (string)($n['montant'] ?? $r['montant'])), 2));
  if (isset($n['paypal'])) {
    $pp = trim((string)$n['paypal']);
    if ($pp !== '' && !c99_paypal($pp)) c99_reply(400, ['ok' => false, 'erreur' => 'paypal']);
    $r['paypal'] = $pp === '' ? '' : c99_paypal($pp);
  }
  if (!c99_save_reglages($r)) c99_reply(500, ['ok' => false]);
  c99_reply(200, $tout());
}

if ($action === 'test-mail') {
  $faux = ['prenom' => 'Drickson', 'nom' => '', 'email' => C99_MAIL, 'jeton' => str_repeat('0', 32), 'paye' => null];
  $quoi = $in['quoi'] ?? 'confirmee';
  $ok = match ($quoi) {
    'recue' => c99_mail_recue($faux, $r), 'attente' => c99_mail_attente($faux, $r, 1),
    'paypal' => c99_mail_paypal($faux, $r), default => c99_mail_confirmee($faux, $r),
  };
  c99_reply($ok ? 200 : 500, ['ok' => $ok]);
}

// Actions sur une inscription
$id = (string)($in['id'] ?? '');
if (!preg_match('/^\d{8}-\d{6}-[a-f0-9]{6}$/', $id)) c99_reply(400, ['ok' => false]);
$envoi = null;
$res = c99_with_list(function (&$list) use ($id, $action, $in, $r, &$envoi) {
  $k = null;
  foreach ($list as $n => $x) if ($x['id'] === $id) $k = $n;
  if ($k === null) return ['erreur' => 'introuvable'];
  $i = &$list[$k];
  $set = function ($s, $quoi) use (&$i) { $i['statut'] = $s; $i['maj'] = date('c'); c99_log($i, $quoi); };
  switch ($action) {
    case 'confirmer':
      if ($i['statut'] !== 'confirmee' && count(array_filter($list, fn($y) => $y['statut'] === 'confirmee')) >= (int)$r['places'] && empty($in['forcer'])) return ['erreur' => 'complet'];
      $set('confirmee', 'Confirmée');
      $envoi = ['confirmee', $i];
      break;
    case 'attente': $set('attente', 'Passée en liste d’attente'); if (!empty($in['mail'])) $envoi = ['attente', $i]; break;
    case 'refuser': $set('refusee', 'Refusée'); if (!empty($in['mail'])) $envoi = ['refusee', $i]; break;
    case 'rouvrir': $set('recue', 'Remise à confirmer'); if (!empty($in['mail'])) $envoi = ['libre', $i]; break;
    case 'annuler': $set('annulee', 'Annulée depuis le back office'); break;
    case 'renvoyer':
      $envoi = [$i['statut'] === 'confirmee' ? 'confirmee' : ($i['statut'] === 'attente' ? 'attente' : 'recue'), $i, false];
      c99_log($i, 'E-mail renvoyé');
      break;
    case 'paypal':
      $i['paypal_envoye'] = date('c'); c99_log($i, 'Lien PayPal envoyé'); $envoi = ['paypal', $i];
      break;
    case 'paye':
      $i['paye'] = empty($in['annuler']) ? date('c') : null; c99_log($i, $i['paye'] ? 'Marquée payée' : 'Paiement retiré');
      // Paiement reçu : la place est confirmée et l'e-mail de confirmation part
      if ($i['paye'] && in_array($i['statut'], ['recue', 'attente'], true)) { $set('confirmee', 'Confirmée après paiement'); $envoi = ['confirmee', $i]; }
      break;
    case 'note': $i['note'] = trim(mb_substr((string)($in['note'] ?? ''), 0, 2000)); break;
    case 'supprimer': array_splice($list, $k, 1); return ['ok' => true];
    default: return ['erreur' => 'action'];
  }
  if ($envoi) $envoi[1] = $i;
  return ['ok' => true];
});
if (!empty($res['erreur'])) c99_reply($res['erreur'] === 'complet' ? 409 : 400, ['ok' => false, 'erreur' => $res['erreur']]);
if ($action === 'paypal' && !c99_paypal($r['paypal'])) c99_reply(400, ['ok' => false, 'erreur' => 'paypal']);

if ($envoi) {
  $i = $envoi[1];
  $rang = c99_rang_attente(c99_list(), $i['id']);
  $ok = match ($envoi[0]) {
    'confirmee' => c99_mail_confirmee($i, $r),
    'attente' => c99_mail_attente($i, $r, $rang),
    'recue' => c99_mail_recue($i, $r),
    'refusee' => c99_mail_refusee($i, $r),
    'libre' => c99_mail_place_libre($i, $r),
    'paypal' => c99_mail_paypal($i, $r),
  };
  if (!$ok) c99_with_list(function (&$list) use ($i) { foreach ($list as &$x) if ($x['id'] === $i['id']) c99_log($x, 'Échec d’envoi de l’e-mail'); });
  $out = $tout(); $out['mail'] = $ok;
  c99_reply(200, $out);
}
c99_reply(200, $tout());
