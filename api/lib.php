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
    'debut' => '14:00',
    'fin' => '17:00',
    'infos' => '',          // infos pratiques envoyées avec la confirmation
    'notif' => true,        // e-mail à Drickson à chaque inscription
  ];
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

function c99_jour($fmt = 'long') {
  $jours = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  $mois = ['', 'janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  $t = strtotime(C99_EVENT_DEBUT);
  return ucfirst($jours[date('w', $t)]) . ' ' . date('j', $t) . ' ' . $mois[date('n', $t)] . ' ' . date('Y', $t);
}
// Début du workshop (timestamp) : la date fixe + l'heure réglée dans /admin
function c99_debut_ts($r = null) {
  $r = $r ?: c99_reglages();
  return strtotime(date('Y-m-d', strtotime(C99_EVENT_DEBUT)) . ' ' . ($r['debut'] ?: '14:00'));
}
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
function c99_mail($to, $subject, $blocks, $extra = []) {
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
    . "<td align=\"right\" valign=\"middle\" style=\"$sans;font-size:11px;line-height:15px;font-weight:700;letter-spacing:0.5px;text-transform:uppercase;color:$ink\">Drickson</td>"
    . "</tr></table></td></tr>"
    . "$rows</table></td></tr>"
    . "<tr><td style=\"padding:22px 0 0\"><table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\"><tr><td style=\"$mono;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:$ink\">Workshop freestyle</td><td align=\"right\" style=\"$mono;font-size:11px;letter-spacing:1px;text-transform:uppercase\"><a href=\"https://www.instagram.com/drickson99/\" style=\"color:$ink;text-decoration:none\">@drickson99</a></td></tr>"
    . "<tr><td colspan=\"2\" style=\"padding:6px 0 0;$mono;font-size:10px;letter-spacing:1px;text-transform:uppercase;color:$mute\">Avec Drickson · " . C99_MAIL . "</td></tr></table></td></tr>"
    . '</table></td></tr></table></body></html>';
  $text = implode("\n\n", $plain) . "\n\n—\nLa Chambre 99 · Workshop freestyle\n@drickson99 · " . C99_MAIL;

  if (!c99_en_ligne()) {
    $d = c99_dir() . '/mails'; @mkdir($d, 0700);
    @file_put_contents("$d/" . date('Ymd-His') . '-' . substr(md5($to . $subject . microtime()), 0, 6) . '.html', "<!-- À : $to · Objet : $subject -->\n" . $html);
    return true;
  }
  $b = 'c99' . bin2hex(random_bytes(8));
  $enc = fn($s) => '=?UTF-8?B?' . base64_encode($s) . '?=';
  $headers = 'From: ' . $enc('La Chambre 99') . ' <' . C99_MAIL . ">\r\nReply-To: " . ($extra['Reply-To'] ?? C99_MAIL)
    . "\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=\"$b\"";
  foreach ($extra as $k => $v) if ($k !== 'Reply-To') $headers .= "\r\n$k: $v";
  $body = "--$b\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($text))
    . "--$b\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($html)) . "--$b--";
  return @mail($to, $enc($subject), $body, $headers, '-f' . C99_MAIL);
}

// Les e-mails envoyés aux inscrits
function c99_details($r, $avecAdresse = true) {
  return ['details' => [
    ['Date', c99_jour()],
    ['Heure', c99_horaires($r)],
    $avecAdresse && $r['adresse'] ? ['Lieu', $r['adresse'], 'https://www.google.com/maps/search/?api=1&query=' . rawurlencode($r['adresse'])] : null,
    $r['tarif'] ? ['Tarif', $r['tarif']] : null,
  ]];
}
function c99_paypal_bloc($r, $i) {
  $url = c99_paypal($r['paypal'], (float)$r['montant']);
  if (!$url) return [];
  return [
    'Pour bloquer ta place, il reste à la régler par PayPal, en quelques secondes. Choisis bien **« Entre proches »** :',
    ['cta' => 'Régler ma place' . ($r['montant'] ? ' · ' . c99_eur($r['montant']) : ''), 'url' => $url, 'note' => 'Paiement par PayPal · choisis **« Entre proches »**'],
  ];
}
function c99_lien($i) { return C99_SITE . '/r/' . $i['jeton']; }

function c99_mail_recue($i, $r) {
  return c99_mail($i['email'], 'La Chambre 99 · Demande reçue', [
    ['titre' => 'Demande reçue, ' . $i['prenom'] . '.'],
    'Merci pour ton inscription au workshop **La Chambre 99**. Ta demande est enregistrée : je te confirme ta place très vite, par e-mail.',
    c99_details($r, false),
    'Une question ? Réponds simplement à cet e-mail.',
    'Drickson',
  ], ['Auto-Submitted' => 'auto-replied']);
}
function c99_mail_attente($i, $r, $rang) {
  return c99_mail($i['email'], 'La Chambre 99 · Liste d’attente', [
    ['titre' => 'Liste d’attente, ' . $i['prenom'] . '.'],
    'Le workshop **La Chambre 99** est complet pour l’instant. Ta demande est enregistrée sur la liste d’attente' . ($rang ? " (position $rang)" : '') . ' : si une place se libère, je t’écris tout de suite.',
    c99_details($r, false),
    'Drickson',
  ], ['Auto-Submitted' => 'auto-replied']);
}
// Confirmation : envoyée une fois le paiement reçu (ou directement si pas de paiement). Jamais de lien PayPal ici.
function c99_mail_confirmee($i, $r) {
  return c99_mail($i['email'], 'La Chambre 99 · Ta place est confirmée', [
    ['titre' => 'C’est confirmé, ' . $i['prenom'] . '.'],
    'Ta place au workshop **La Chambre 99** est confirmée. Voici l’essentiel :',
    c99_details($r),
    $r['infos'] ?: '',
    ['cta' => 'Voir ma place', 'url' => c99_lien($i)],
    'Sur ta page : l’adresse, l’itinéraire, l’ajout à ton calendrier, et l’annulation si tu ne peux plus venir.',
    'À très vite,',
    'Drickson',
  ]);
}
// Étape avant la confirmation : le lien de paiement. La place est confirmée par un autre e-mail une fois payée.
function c99_mail_paypal($i, $r) {
  return c99_mail($i['email'], 'La Chambre 99 · Règle ta place', array_merge([
    ['titre' => 'Plus qu’une étape, ' . $i['prenom'] . '.'],
    'Une place t’attend au workshop **La Chambre 99**.',
  ], c99_paypal_bloc($r, $i), [
    c99_details($r, false),
    'Dès réception du paiement, je te confirme ta place par e-mail.',
    'Drickson',
  ]));
}
function c99_mail_refusee($i, $r) {
  return c99_mail($i['email'], 'La Chambre 99 · Ta demande', [
    ['titre' => 'Merci, ' . $i['prenom'] . '.'],
    'Je ne peux malheureusement pas te proposer de place pour cette session de **La Chambre 99**. Merci pour ton envie : on se croise à la prochaine.',
    'Drickson',
  ]);
}
function c99_mail_place_libre($i, $r) {
  return c99_mail($i['email'], 'La Chambre 99 · Une place s’est libérée', [
    ['titre' => 'Une place pour toi, ' . $i['prenom'] . '.'],
    'Une place s’est libérée au workshop **La Chambre 99** : ta demande repasse en tête, je te confirme très vite.',
    c99_details($r, false),
    'Drickson',
  ]);
}
// Pour Drickson
function c99_mail_notif($sujet, $lignes) {
  return c99_mail(C99_MAIL, $sujet, array_merge($lignes, [['cta' => 'Ouvrir les inscriptions', 'url' => C99_SITE . '/admin/']]));
}

function c99_public($i) {
  return array_intersect_key($i, array_flip(['id', 'prenom', 'nom', 'email', 'tel', 'statut', 'cree', 'maj', 'note', 'paypal_envoye', 'paye', 'mails']));
}
function c99_log(&$i, $quoi) { $i['mails'][] = [date('c'), $quoi]; }
