# La Chambre 99 · mise en ligne sur chambre99.dake.studio (OVH)

- Le site, l'API (`api/`) et le back office (`admin/`) vivent dans ce dépôt. À chaque push sur main, GitHub Actions (`.github/workflows/ovh.yml`) les envoie par SFTP dans le dossier `drickson` de l'hébergement (Git OVH indisponible : quota de sites atteint).
- Secrets GitHub : `OVH_SFTP_HOST`, `OVH_SFTP_USER`, `OVH_SFTP_PASSWORD` (mot de passe FTP OVH, à changer aussi ici si on le change chez OVH).
- Les données (inscriptions, réglages, code du back office, sessions) sont écrites par PHP dans `chambre99-data/`, à côté du dossier du site, jamais dans le dépôt.
- `/admin/` : à la première visite, on choisit le code (6 caractères min.). Code oublié : supprimer `chambre99-data/code.php` par FTP, puis en choisir un nouveau.
- Les e-mails partent de drickson@dake.studio (fonction mail d'OVH). En local, ils sont écrits dans `chambre99-data/mails/`.
