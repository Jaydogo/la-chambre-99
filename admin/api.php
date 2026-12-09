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
    'prises' => c99_prises($list), 'paypal' => c99_paypal($r['paypal'], (float)$r['montant']), 'en_ligne' => c99_en_ligne(),
    'ouvert_maintenant' => c99_ouvert($r), 'jour' => c99_jour($r), 'horaires' => c99_horaires($r),
    'modeles' => c99_modeles(), 'vars' => C99_VARS, 'mail' => C99_MAIL];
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
  foreach (['notif', 'attente', 'tel_requis'] as $k) $r[$k] = (bool)($n[$k] ?? $r[$k]);
  if (isset($n['validation'])) $r['validation'] = $n['validation'] === 'auto' ? 'auto' : 'manuelle';
  foreach (['adresse' => 200, 'tarif' => 40, 'debut' => 5, 'fin' => 5, 'infos' => 1000, 'date' => 10, 'cloture' => 16, 'expediteur' => 60, 'signature' => 80, 'reponse' => 120] as $k => $max) if (isset($n[$k])) $r[$k] = trim(mb_substr((string)$n[$k], 0, $max));
  if ($r['debut'] === '' || !preg_match('/^\d{1,2}:\d{2}$/', $r['debut'])) c99_reply(400, ['ok' => false, 'erreur' => 'debut']);
  if ($r['fin'] !== '' && !preg_match('/^\d{1,2}:\d{2}$/', $r['fin'])) c99_reply(400, ['ok' => false, 'erreur' => 'fin']);
  if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $r['date']) || !strtotime($r['date'])) c99_reply(400, ['ok' => false, 'erreur' => 'date']);
  if ($r['cloture'] !== '' && (!preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/', $r['cloture']) || !strtotime($r['cloture']))) c99_reply(400, ['ok' => false, 'erreur' => 'cloture']);
  if ($r['reponse'] !== '' && !filter_var($r['reponse'], FILTER_VALIDATE_EMAIL)) c99_reply(400, ['ok' => false, 'erreur' => 'reponse']);
  if ($r['expediteur'] === '') $r['expediteur'] = 'La Chambre 99';
  $r['montant'] = max(0, round((float)str_replace(',', '.', (string)($n['montant'] ?? $r['montant'])), 2));
  if (isset($n['paypal'])) {
    $pp = trim((string)$n['paypal']);
    if ($pp !== '' && !c99_paypal($pp)) c99_reply(400, ['ok' => false, 'erreur' => 'paypal']);
    $r['paypal'] = $pp === '' ? '' : c99_paypal($pp);
  }
  if (!c99_save_reglages($r)) c99_reply(500, ['ok' => false]);
  c99_reply(200, $tout());
}

// --- Modèles d'e-mails ------------------------------------------------------
// Un modèle envoyé depuis le BO : on ne garde que les champs modifiables, nettoyés.
$propre = function ($m, $cle = '') {
  $d = c99_modeles()[$cle] ?? ['cle' => '', 'details' => false, 'adresse' => false];
  $o = $d;
  foreach (C99_CHAMPS_MODELE as $k => $max) if (isset($m[$k])) $o[$k] = trim(mb_substr(str_replace("\r", '', (string)$m[$k]), 0, $max));
  foreach (['details', 'actif'] as $k) if (isset($m[$k])) $o[$k] = (bool)$m[$k];
  if (!$cle) { $o['url'] = preg_match('#^https?://\S+$#i', trim($m['url'] ?? '')) ? trim($m['url']) : ''; $o['adresse'] = (bool)($m['adresse'] ?? false); }
  return $o;
};
$exemple = function ($id = '') {
  foreach (c99_list() as $x) if ($id && $x['id'] === $id) return $x;
  return ['id' => '', 'prenom' => 'Léa', 'nom' => 'Martin', 'email' => C99_MAIL, 'jeton' => str_repeat('0', 32)];
};

if ($action === 'modele-save' || $action === 'modele-reset') {
  $cle = (string)($in['cle'] ?? '');
  if (!isset(c99_modeles_defaut()[$cle])) c99_reply(400, ['ok' => false]);
  if ($action === 'modele-reset') $ok = c99_save_modele($cle, null);
  else {
    $m = $propre($in['modele'] ?? [], $cle);
    if ($m['sujet'] === '') c99_reply(400, ['ok' => false, 'erreur' => 'sujet']);
    $ok = c99_save_modele($cle, array_intersect_key($m, array_flip(['sujet', 'titre', 'texte', 'bouton', 'details', 'actif'])));
  }
  c99_reply($ok ? 200 : 500, $tout());
}

if ($action === 'apercu') {
  $m = $propre($in['modele'] ?? [], (string)($in['cle'] ?? ''));
  $i = $exemple((string)($in['id'] ?? ''));
  $sujet = c99_remplir($m['sujet'] ?? '', $i, $r, 2);
  [$html] = c99_rendu($sujet, c99_blocs($m, $i, $r, 2));
  c99_reply(200, ['ok' => true, 'sujet' => $sujet, 'html' => $html]);
}

if ($action === 'test-mail') {
  $m = $propre($in['modele'] ?? [], (string)($in['cle'] ?? ''));
  if (trim($m['sujet'] ?? '') === '') c99_reply(400, ['ok' => false, 'erreur' => 'sujet']);
  $i = ['prenom' => 'Drickson', 'nom' => '', 'email' => C99_MAIL, 'jeton' => str_repeat('0', 32)];
  $ok = c99_mail(C99_MAIL, '[Test] ' . c99_remplir($m['sujet'], $i, $r, 1), c99_blocs($m, $i, $r, 1));
  c99_reply($ok ? 200 : 500, ['ok' => $ok]);
}

// Écrire à un groupe (ex. le rappel à tous les confirmés)
if ($action === 'ecrire-groupe') {
  $statuts = array_intersect((array)($in['statuts'] ?? []), ['recue', 'attente', 'confirmee']);
  $m = $propre($in['modele'] ?? [], (string)($in['cle'] ?? ''));
  if (!$statuts || trim($m['sujet'] ?? '') === '' || trim(($m['texte'] ?? '') . ($m['titre'] ?? '')) === '') c99_reply(400, ['ok' => false, 'erreur' => 'vide']);
  $envoyes = 0; $rates = 0; $faits = [];
  foreach (c99_list() as $i) {
    if (!in_array($i['statut'], $statuts, true)) continue;
    $ok = c99_ecrire($m, $i, $r);
    $ok ? $envoyes++ : $rates++;
    $faits[$i['id']] = $ok;
  }
  $nom = trim($m['nom'] ?? '') ?: $m['sujet'];
  c99_with_list(function (&$list) use ($faits, $nom) {
    foreach ($list as &$x) if (isset($faits[$x['id']])) c99_log($x, 'E-mail « ' . $nom . ' »' . ($faits[$x['id']] ? ' envoyé' : ' : échec d’envoi'));
  });
  $out = $tout(); $out['envoyes'] = $envoyes; $out['rates'] = $rates;
  c99_reply(200, $out);
}

// Actions sur une inscription
$id = (string)($in['id'] ?? '');
if (!preg_match('/^\d{8}-\d{6}-[a-f0-9]{6}$/', $id)) c99_reply(400, ['ok' => false]);
if ($action === 'paypal' && !c99_paypal($r['paypal'])) c99_reply(400, ['ok' => false, 'erreur' => 'paypal']);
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
    case 'annuler': $set('annulee', 'Annulée depuis le back office'); if (!empty($in['mail'])) $envoi = ['annulee', $i]; break;
    case 'ecrire': $envoi = ['libre-texte', $i]; break;
    case 'renvoyer':
      $envoi = [$i['statut'] === 'confirmee' ? 'confirmee' : ($i['statut'] === 'attente' ? 'attente' : ($i['paypal_envoye'] && !$i['paye'] ? 'paiement' : 'recue')), $i];
      break;
    case 'paypal':
      $i['paypal_envoye'] = date('c'); $envoi = ['paiement', $i];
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
if ($envoi) {
  $i = $envoi[1];
  $rang = c99_rang_attente(c99_list(), $i['id']);
  if ($envoi[0] === 'libre-texte') {
    // Message écrit dans la fiche, à partir d'un modèle ou d'une page blanche
    $m = $propre($in['modele'] ?? [], (string)($in['cle'] ?? ''));
    $ok = trim($m['sujet'] ?? '') !== '' ? c99_ecrire($m, $i, $r) : false;
    $nom = c99_modeles()[$in['cle'] ?? '']['nom'] ?? $m['sujet'];
  } else {
    $ok = c99_envoyer($envoi[0], $i, $r, $rang, true);
    $nom = c99_modeles()[$envoi[0]]['nom'];
  }
  c99_with_list(function (&$list) use ($i, $ok, $nom) { foreach ($list as &$x) if ($x['id'] === $i['id']) c99_log($x, 'E-mail « ' . $nom . ' »' . ($ok ? ' envoyé' : ' : échec d’envoi')); });
  $out = $tout(); $out['mail'] = $ok;
  c99_reply(200, $out);
}
c99_reply(200, $tout());
