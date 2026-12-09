<?php
/* =========================================================
   La Chambre 99 · outils communs du serveur
   Données (inscriptions, réglages, code admin) : hors du dossier public,
   dans <dossier de l'hébergement>/chambre99-data, jamais dans le dépôt.
   ========================================================= */
if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) { http_response_code(404); exit; }

date_default_timezone_set('Europe/Paris');
mb_internal_encoding('UTF-8');

const C99_EVENT_DEBUT = '2027-01-13 14:00'; // date du workshop ; l'heure de début se règle dans /admin
const C99_MAIL = 'drickson@dake.studio';
const C99_SITE = 'https://chambre99.dake.studio';

function c99_dir() {
  $d = getenv('CHAMBRE99_DATA') ?: dirname($_SERVER['DOCUMENT_ROOT'] ?: dirname(__DIR__)) . '/chambre99-data';
  if (!is_dir($d)) { @mkdir($d, 0700, true); @file_put_contents("$d/.htaccess", "Require all denied\n"); }
  return $d;
}

function c99_reply($code, $data) {
  http_response_code($code);
  header('Content-Type: application/json; charset=utf-8');
  header('Cache-Control: no-store');
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

function c99_input($max = 20000) {
  return json_decode(file_get_contents('php://input', false, null, 0, $max) ?: 'null', true) ?: [];
}

// Réglages modifiables depuis /admin
function c99_reglages() {
  $r = json_decode(@file_get_contents(c99_dir() . '/reglages.json') ?: '{}', true) ?: [];
  return $r + [
    'places' => 20,
    'ouvert' => true,
    'adresse' => '',
    'tarif' => '',          // texte affiché, ex. « 20 € »
    'montant' => 0,         // en euros, pour le lien PayPal
    'paypal' => '',         // lien paypal.me de Drickson
    'date' => '2027-01-13', // jour du workshop
    'debut' => '14:00',
    'fin' => '17:00',
    'infos' => '',          // infos pratiques envoyées avec la confirmation
    'notif' => true,        // e-mail à Drickson à chaque inscription
    'attente' => true,      // liste d'attente quand c'est complet (sinon : complet, inscriptions fermées)
    'validation' => 'manuelle', // 'manuelle' : Drickson valide chaque demande ; 'auto' : lien de paiement ou confirmation tout de suite
    'cloture' => '',        // fermeture automatique des inscriptions, 'AAAA-MM-JJTHH:MM'
    'tel_requis' => false,  // téléphone obligatoire dans le formulaire
    'expediteur' => 'La Chambre 99', // nom affiché comme expéditeur des e-mails
    'signature' => 'Drickson',       // dernière ligne des e-mails
    'reponse' => '',        // adresse de réponse (vide : drickson@dake.studio)
  ];
}
// Inscriptions ouvertes en ce moment : interrupteur + date de clôture
function c99_ouvert($r) {
  if (!$r['ouvert']) return false;
  return !$r['cloture'] || time() < strtotime($r['cloture']);
}
function c99_save_reglages($r) {
  return (bool) @file_put_contents(c99_dir() . '/reglages.json', json_encode($r, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), LOCK_EX);
}

// Inscriptions : un seul fichier, modifié sous verrou
function c99_with_list(callable $fn) {
  $f = c99_dir() . '/inscriptions.json';
  $h = fopen($f, 'c+');
  flock($h, LOCK_EX);
  $list = json_decode(stream_get_contents($h) ?: '[]', true) ?: [];
  $res = $fn($list);
  ftruncate($h, 0); rewind($h);
  fwrite($h, json_encode($list, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
  fflush($h); flock($h, LOCK_UN); fclose($h);
  return $res;
}
function c99_list() {
  return json_decode(@file_get_contents(c99_dir() . '/inscriptions.json') ?: '[]', true) ?: [];
}

// Places prises : confirmées + demandes en cours (on ne surbooke pas)
function c99_prises($list) {
  return count(array_filter($list, fn($i) => in_array($i['statut'], ['recue', 'confirmee'], true)));
}
function c99_rang_attente($list, $id) {
  $n = 0;
  foreach ($list as $i) { if ($i['statut'] === 'attente') { $n++; if ($i['id'] === $id) return $n; } }
  return 0;
}

function c99_jour($r = null) {
  $jours = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  $mois = ['', 'janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  $t = c99_debut_ts($r);
  return ucfirst($jours[date('w', $t)]) . ' ' . date('j', $t) . ' ' . $mois[date('n', $t)] . ' ' . date('Y', $t);
}
// Début du workshop (timestamp) : la date et l'heure réglées dans /admin
function c99_debut_ts($r = null) {
  $r = $r ?: c99_reglages();
  $d = preg_match('/^\d{4}-\d{2}-\d{2}$/', $r['date'] ?? '') ? $r['date'] : date('Y-m-d', strtotime(C99_EVENT_DEBUT));
  return strtotime($d . ' ' . ($r['debut'] ?: '14:00'));
}
function c99_date_courte($r = null) { return date('d.m.y', c99_debut_ts($r)); }
function c99_horaires($r) {
  $h = fn($s) => preg_match('/^(\d{1,2}):(\d\d)$/', trim($s), $m) ? str_pad($m[1], 2, '0', STR_PAD_LEFT) . ':' . $m[2] : $s;
  return $h(date('H:i', c99_debut_ts($r))) . ($r['fin'] ? ' – ' . $h($r['fin']) : '');
}

function c99_eur($euros) {
  return rtrim(rtrim(number_format((float)$euros, 2, ',', "\u{202F}"), '0'), ',') . "\u{00A0}€";
}

/* Lien PayPal : seulement paypal.me / paypal.com en https. Avec un montant et un lien paypal.me/nom,
   le montant est ajouté (paypal.me/nom/20EUR) : la personne n'a rien à taper. '' si invalide. */
function c99_paypal($url, $euros = 0) {
  $url = trim((string)$url);
  if ($url && !preg_match('#^https?://#i', $url)) $url = 'https://' . $url;
  $u = parse_url($url);
  if (!$u || !preg_match('/(^|\.)paypal\.(me|com)$/i', $u['host'] ?? '')) return '';
  $path = rtrim($u['path'] ?? '', '/');
  if ($euros > 0 && preg_match('/paypal\.me$/i', $u['host']) && preg_match('#^/[^/]+$#', $path)) $path .= '/' . rtrim(rtrim(number_format($euros, 2, '.', ''), '0'), '.') . 'EUR';
  return 'https://' . strtolower($u['host']) . $path . (isset($u['query']) ? '?' . $u['query'] : '');
}

function c99_en_ligne() {
  return preg_match('/(^|\.)dake\.studio$/i', $_SERVER['HTTP_HOST'] ?? '');
}

/* E-mail aux couleurs de La Chambre 99 : HTML + texte.
   Blocs : texte (paragraphe, **gras**), ['titre' => …], ['details' => [[libellé, valeur, lien?], …]], ['cta' => …, 'url' => …, 'note' => …]
   Hors ligne (en local), l'e-mail est écrit dans chambre99-data/mails/ au lieu d'être envoyé. */
function c99_rendu($subject, $blocks) {
  $h = fn($s) => htmlspecialchars(preg_replace('/ ([?!:;])/u', "\u{00A0}$1", (string)$s), ENT_QUOTES, 'UTF-8');
  $gras = fn($html) => preg_replace('/\*\*(.+?)\*\*/u', '<strong style="font-weight:600">$1</strong>', $html);
  $nu = fn($s) => str_replace('**', '', (string)$s);
  $ink = '#141210'; $mute = '#77716A'; $line = '#E4DFD6'; $paper = '#F2F0EA';
  $sans = "font-family:'Helvetica Neue',Helvetica,Arial,sans-serif";
  $mono = "font-family:'SF Mono',Menlo,Consolas,'Courier New',monospace";
  $serif = "font-family:Georgia,'Times New Roman',serif";
  $wide = "font-family:'Archivo','Helvetica Neue',Helvetica,Arial,sans-serif;font-stretch:125%;font-weight:600";
  $rows = ''; $plain = [];
  foreach ($blocks as $b) {
    if ($b === '' || $b === null) continue;
    if (is_string($b)) {
      $rows .= "<tr><td style=\"padding:0 0 20px;$sans;font-size:15px;line-height:25px;color:$ink\">" . $gras(nl2br($h($b))) . '</td></tr>';
      $plain[] = $nu($b);
    } elseif (isset($b['titre'])) {
      $rows .= "<tr><td style=\"padding:12px 0 32px;$wide;font-size:28px;line-height:34px;letter-spacing:-0.3px;color:$ink\">" . $h($b['titre']) . '</td></tr>';
      $plain[] = $b['titre'];
    } elseif (isset($b['details'])) {
      $t = '';
      foreach ($b['details'] as $d) {
        if (!$d) continue;
        $val = !empty($d[2]) ? '<a href="' . $h($d[2]) . "\" style=\"color:$ink;text-decoration:underline;text-decoration-color:#BDB5AA\">" . $h($d[1]) . '</a>' : $h($d[1]);
        $t .= "<tr><td width=\"92\" valign=\"top\" style=\"width:92px;padding:15px 12px 15px 0;border-top:1px solid $line;$mono;font-size:10px;line-height:20px;letter-spacing:1px;text-transform:uppercase;color:$mute\">" . $h($d[0]) . '</td>'
          . "<td valign=\"top\" style=\"padding:15px 0;border-top:1px solid $line;$sans;font-size:15px;line-height:20px;color:$ink\">$val</td></tr>";
        $plain[] = $d[0] . ' : ' . $d[1] . (!empty($d[2]) ? " ($d[2])" : '');
      }
      $rows .= "<tr><td style=\"padding:8px 0 32px\"><table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"border-collapse:collapse;border-bottom:1px solid $line\">$t</table></td></tr>";
    } elseif (isset($b['cta'])) {
      $rows .= "<tr><td style=\"padding:2px 0 " . (isset($b['note']) ? '10' : '30') . "px\"><table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\"><tr><td align=\"center\" bgcolor=\"$ink\" style=\"background:$ink\"><a href=\"" . $h($b['url']) . "\" style=\"display:block;padding:19px 24px;$mono;font-size:13px;line-height:18px;letter-spacing:1px;text-transform:uppercase;color:#FFFFFF;text-decoration:none\">" . $h($b['cta']) . '</a></td></tr></table></td></tr>';
      if (isset($b['note'])) $rows .= "<tr><td align=\"center\" style=\"padding:0 0 30px;$sans;font-size:12px;line-height:18px;color:$mute\">" . $gras($h($b['note'])) . '</td></tr>';
      $plain[] = $b['cta'] . ' : ' . $b['url'] . (isset($b['note']) ? "\n" . $nu($b['note']) : '');
    }
  }
  $html = '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>' . $h($subject) . '</title><link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@125,600&amp;display=swap" rel="stylesheet"></head>'
    . "<body style=\"margin:0;padding:0;background:$paper\"><table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" bgcolor=\"$paper\" style=\"background:$paper\"><tr><td align=\"center\" style=\"padding:40px 16px\">"
    . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">'
    // En tête de la carte blanche : le logo noir, puis la date et l'heure comme sur l'affiche
    . "<tr><td style=\"padding:40px 32px 20px;background:#FFFFFF\"><table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\">"
    . "<tr><td style=\"padding:0 0 44px\"><table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\"><tr>"
    . "<td align=\"left\" valign=\"middle\"><a href=\"" . C99_SITE . "\" style=\"text-decoration:none\"><img src=\"" . C99_SITE . "/assets/logo-noir.png\" width=\"150\" height=\"29\" alt=\"La Chambre 99\" style=\"display:block;width:150px;height:auto;border:0\"></a></td>"
    . "<td align=\"right\" valign=\"middle\" style=\"$sans;font-size:11px;line-height:15px;font-weight:700;letter-spacing:0.5px;text-transform:uppercase;color:$ink\">" . $h(c99_reglages()['signature'] ?: 'Drickson') . "</td>"
    . "</tr></table></td></tr>"
    . "$rows</table></td></tr>"
    . "<tr><td style=\"padding:22px 0 0\"><table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\"><tr><td style=\"$mono;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:$ink\">Workshop freestyle</td><td align=\"right\" style=\"$mono;font-size:11px;letter-spacing:1px;text-transform:uppercase\"><a href=\"https://www.instagram.com/drickson99/\" style=\"color:$ink;text-decoration:none\">@drickson99</a></td></tr>"
    . "<tr><td colspan=\"2\" style=\"padding:6px 0 0;$mono;font-size:10px;letter-spacing:1px;text-transform:uppercase;color:$mute\">Avec Drickson · " . C99_MAIL . "</td></tr></table></td></tr>"
    . '</table></td></tr></table></body></html>';
  $text = implode("\n\n", $plain) . "\n\n—\nLa Chambre 99 · Workshop freestyle\n@drickson99 · " . C99_MAIL;
  return [$html, $text];
}
function c99_mail($to, $subject, $blocks, $extra = []) {
  [$html, $text] = c99_rendu($subject, $blocks);
  $r = c99_reglages();
  if (!c99_en_ligne()) {
    $d = c99_dir() . '/mails'; @mkdir($d, 0700);
    @file_put_contents("$d/" . date('Ymd-His') . '-' . substr(md5($to . $subject . microtime()), 0, 6) . '.html', "<!-- À : $to · Objet : $subject -->\n" . $html);
    return true;
  }
  $b = 'c99' . bin2hex(random_bytes(8));
  $enc = fn($s) => '=?UTF-8?B?' . base64_encode($s) . '?=';
  $rep = filter_var($r['reponse'] ?? '', FILTER_VALIDATE_EMAIL) ? $r['reponse'] : C99_MAIL;
  $headers = 'From: ' . $enc(trim($r['expediteur'] ?? '') ?: 'La Chambre 99') . ' <' . C99_MAIL . ">\r\nReply-To: " . ($extra['Reply-To'] ?? $rep)
    . "\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=\"$b\"";
  foreach ($extra as $k => $v) if ($k !== 'Reply-To') $headers .= "\r\n$k: $v";
  $body = "--$b\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($text))
    . "--$b\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($html)) . "--$b--";
  return @mail($to, $enc($subject), $body, $headers, '-f' . C99_MAIL);
}

// Les e-mails envoyés aux inscrits : des modèles que Drickson modifie dans /admin (E-mails).
function c99_details($r, $avecAdresse = true) {
  return ['details' => [
    ['Date', c99_jour($r)],
    ['Heure', c99_horaires($r)],
    $avecAdresse && $r['adresse'] ? ['Lieu', $r['adresse'], 'https://www.google.com/maps/search/?api=1&query=' . rawurlencode($r['adresse'])] : null,
    $r['tarif'] ? ['Tarif', $r['tarif']] : null,
  ]];
}
function c99_lien($i) { return C99_SITE . '/r/' . $i['jeton']; }

/* Modèles d'origine. auto : envoyé tout seul (peut être coupé) ; bouton : texte du bouton (le lien est fixe) ;
   details : date, heure, tarif (+ lieu si adresse) ; adresse : lieu affiché (seulement aux confirmés). */
function c99_modeles_defaut() {
  return [
    'recue' => ['nom' => 'Demande reçue', 'quand' => 'Envoyé dès qu’une personne s’inscrit', 'auto' => true, 'actif' => true,
      'sujet' => 'La Chambre 99 · Demande reçue', 'titre' => 'Demande reçue, {prenom}.',
      'texte' => "Merci pour ton inscription au workshop **La Chambre 99**. Ta demande est enregistrée : je te confirme ta place très vite, par e-mail.\n\nUne question ? Réponds simplement à cet e-mail.",
      'details' => true, 'adresse' => false],
    'attente' => ['nom' => 'Liste d’attente', 'quand' => 'Envoyé quand on s’inscrit alors que c’est complet, ou quand tu passes quelqu’un en attente', 'auto' => true, 'actif' => true,
      'sujet' => 'La Chambre 99 · Liste d’attente', 'titre' => 'Liste d’attente, {prenom}.',
      'texte' => "Le workshop **La Chambre 99** est complet pour l’instant. Tu es sur la liste d’attente (position {rang}) : si une place se libère, je t’écris tout de suite.",
      'details' => true, 'adresse' => false],
    'paiement' => ['nom' => 'Lien de paiement', 'quand' => 'Envoyé quand tu valides une demande avec paiement', 'bouton' => 'Régler ma place · {montant}',
      'sujet' => 'La Chambre 99 · Règle ta place', 'titre' => 'Plus qu’une étape, {prenom}.',
      'texte' => "Une place t’attend au workshop **La Chambre 99**. Pour la bloquer, règle-la par PayPal en quelques secondes. Choisis bien **« Entre proches »**.\n\nDès réception du paiement, je te confirme ta place par e-mail.",
      'details' => true, 'adresse' => false],
    'confirmee' => ['nom' => 'Place confirmée', 'quand' => 'Envoyé quand la place est confirmée (après le paiement s’il y en a un)', 'bouton' => 'Voir ma place',
      'sujet' => 'La Chambre 99 · Ta place est confirmée', 'titre' => 'C’est confirmé, {prenom}.',
      'texte' => "Ta place au workshop **La Chambre 99** est confirmée. Voici l’essentiel, et sur ta page : l’itinéraire, l’ajout à ton calendrier, et l’annulation si tu ne peux plus venir.\n\nÀ très vite !",
      'details' => true, 'adresse' => true],
    'rappel' => ['nom' => 'Rappel', 'quand' => 'À envoyer toi-même aux confirmés, quelques jours avant', 'bouton' => 'Voir ma place',
      'sujet' => 'La Chambre 99 · C’est bientôt', 'titre' => 'C’est bientôt, {prenom}.',
      'texte' => "Petit rappel : le workshop **La Chambre 99**, c’est {date} à {heure}. Tout est sur ta page : l’adresse, l’itinéraire et le calendrier.\n\nPrévois une tenue dans laquelle tu bouges bien.",
      'details' => true, 'adresse' => true],
    'libre' => ['nom' => 'Une place s’est libérée', 'quand' => 'Proposé quand tu remets quelqu’un « à confirmer »',
      'sujet' => 'La Chambre 99 · Une place s’est libérée', 'titre' => 'Une place pour toi, {prenom}.',
      'texte' => "Une place s’est libérée au workshop **La Chambre 99** : ta demande repasse en tête, je te confirme très vite.",
      'details' => true, 'adresse' => false],
    'annulee' => ['nom' => 'Annulation', 'quand' => 'Envoyé quand une personne annule sa place (et proposé si tu l’annules)', 'auto' => true, 'actif' => true,
      'sujet' => 'La Chambre 99 · Place annulée', 'titre' => 'C’est noté, {prenom}.',
      'texte' => "Ta place au workshop **La Chambre 99** est annulée. Merci d’avoir prévenu : elle va pouvoir profiter à quelqu’un d’autre.\n\nSi tu changes d’avis, réinscris-toi sur le site tant qu’il reste de la place.",
      'details' => false, 'adresse' => false],
    'refusee' => ['nom' => 'Refus', 'quand' => 'Proposé quand tu refuses une demande',
      'sujet' => 'La Chambre 99 · Ta demande', 'titre' => 'Merci, {prenom}.',
      'texte' => "Je ne peux malheureusement pas te proposer de place pour cette session de **La Chambre 99**. Merci pour ton envie : on se croise à la prochaine.",
      'details' => false, 'adresse' => false],
  ];
}
const C99_CHAMPS_MODELE = ['sujet' => 200, 'titre' => 160, 'texte' => 5000, 'bouton' => 60];
function c99_modeles() {
  $perso = json_decode(@file_get_contents(c99_dir() . '/modeles.json') ?: '{}', true) ?: [];
  $out = [];
  foreach (c99_modeles_defaut() as $k => $d) {
    $p = array_intersect_key($perso[$k] ?? [], array_flip(['sujet', 'titre', 'texte', 'bouton', 'details', 'actif']));
    $out[$k] = $p + $d + ['cle' => $k, 'perso' => !empty($perso[$k])];
    $out[$k]['cle'] = $k; $out[$k]['perso'] = !empty($perso[$k]);
  }
  return $out;
}
function c99_save_modele($k, $v) {
  $f = c99_dir() . '/modeles.json';
  $perso = json_decode(@file_get_contents($f) ?: '{}', true) ?: [];
  if ($v === null) unset($perso[$k]); else $perso[$k] = $v;
  return (bool) @file_put_contents($f, json_encode($perso, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), LOCK_EX);
}

// Variables utilisables dans les textes : {prenom}, {date}…
const C99_VARS = ['prenom' => 'Prénom', 'nom' => 'Nom', 'date' => 'Date', 'heure' => 'Heure', 'lieu' => 'Lieu', 'tarif' => 'Tarif', 'montant' => 'Montant', 'rang' => 'Rang d’attente'];
function c99_remplir($s, $i, $r, $rang = 0) {
  $v = [
    '{prenom}' => $i['prenom'] ?? '', '{nom}' => $i['nom'] ?? '',
    '{date}' => mb_strtolower(c99_jour($r)), '{heure}' => date('H:i', c99_debut_ts($r)),
    '{lieu}' => $r['adresse'] ?: 'à venir', '{tarif}' => $r['tarif'] ?: '',
    '{montant}' => $r['montant'] ? c99_eur($r['montant']) : ($r['tarif'] ?: ''),
    '{rang}' => $rang ?: '1',
  ];
  return trim(preg_replace('/ +· *$/u', '', strtr((string)$s, $v)));
}

/* Corps d'un e-mail : titre, paragraphes (ligne vide = nouveau paragraphe, **gras**), infos, bouton, signature.
   $m : un modèle (ou un message libre : sujet, titre, texte, bouton, url). */
function c99_blocs($m, $i, $r, $rang = 0) {
  $f = fn($s) => c99_remplir($s, $i, $r, $rang);
  $blocs = [];
  if (trim($m['titre'] ?? '') !== '') $blocs[] = ['titre' => $f($m['titre'])];
  foreach (preg_split('/\n\s*\n/', str_replace("\r", '', (string)($m['texte'] ?? ''))) as $p) if (trim($p) !== '') $blocs[] = $f(trim($p));
  if (!empty($m['details'])) $blocs[] = c99_details($r, !empty($m['adresse']));
  if (($m['cle'] ?? '') === 'confirmee' && $r['infos']) $blocs[] = $r['infos'];
  $url = match ($m['cle'] ?? '') {
    'paiement' => c99_paypal($r['paypal'], (float)$r['montant']),
    'confirmee', 'rappel' => c99_lien($i),
    default => $m['url'] ?? '',
  };
  if (trim($m['bouton'] ?? '') !== '' && $url) {
    $b = ['cta' => $f($m['bouton']), 'url' => $url];
    if (($m['cle'] ?? '') === 'paiement') $b['note'] = 'Paiement par PayPal · choisis **« Entre proches »**';
    $blocs[] = $b;
  }
  $sig = trim($r['signature'] ?? '');
  if ($sig !== '') $blocs[] = $sig;
  return $blocs;
}
// Envoie le modèle $k à la personne. null : modèle automatique coupé (rien n'est envoyé).
function c99_envoyer($k, $i, $r, $rang = 0, $forcer = false) {
  $m = c99_modeles()[$k] ?? null;
  if (!$m) return false;
  if (!empty($m['auto']) && empty($m['actif']) && !$forcer) return null;
  return c99_mail($i['email'], c99_remplir($m['sujet'], $i, $r, $rang), c99_blocs($m, $i, $r, $rang),
    in_array($k, ['recue', 'attente', 'annulee'], true) ? ['Auto-Submitted' => 'auto-replied'] : []);
}
function c99_ecrire($m, $i, $r) {
  return c99_mail($i['email'], c99_remplir($m['sujet'], $i, $r), c99_blocs($m, $i, $r, c99_rang_attente(c99_list(), $i['id'] ?? '')));
}
// Pour Drickson
function c99_mail_notif($sujet, $lignes) {
  return c99_mail(C99_MAIL, $sujet, array_merge($lignes, [['cta' => 'Ouvrir les inscriptions', 'url' => C99_SITE . '/admin/']]));
}

function c99_public($i) {
  return array_intersect_key($i, array_flip(['id', 'prenom', 'nom', 'email', 'tel', 'statut', 'cree', 'maj', 'note', 'paypal_envoye', 'paye', 'mails']));
}
function c99_log(&$i, $quoi) { $i['mails'][] = [date('c'), $quoi]; }
