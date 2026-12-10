# Backups and moving to a new phone

Your data lives only on your phone, encrypted. If the phone is lost, broken or reset, a backup
is the only way to get the data back. Make one regularly and keep it **off the phone**.

## Make a backup

Settings → Backup & restore → enter a passphrase twice → **Create encrypted backup**.

- The passphrase encrypts the backup. Without it the backup cannot be opened — by anyone,
  including us. Write it down somewhere safe. It cannot be recovered or reset.
- The app checks the backup after writing it (opens it with the passphrase and verifies it)
  before reporting success.
- Then tap **Share / upload…** (WhatsApp to yourself, email, Google Drive…) or
  **Save to a folder…** (SD card, USB, Downloads).
- Backup files are named `billing-backup-YYYYMMDD-HHMMSS.bcbk`.

## Automatic backup

Settings → Backup & restore → **Automatic backup**: choose daily or weekly, enter a passphrase
twice, optionally **Choose folder…**, then **Turn on automatic backup**. A first backup is made
straight away.

- A backup is made when one is due **the next time the app is open**. Android apps like this
  one do not run while closed, so if the app is not opened for a week, no backup is made that
  week. The Backup screen shows when the last automatic backup ran.
- The passphrase is kept in the phone's secure keystore (Android Keystore through SecureStore),
  not in the database or any file, so backups can run without asking. Write it down anyway:
  restoring on another phone needs it. Turning automatic backup off forgets it.
- The newest 7 automatic backups (`auto-backup-YYYYMMDD-HHMMSS.bcbk`) are kept in the app's
  storage; older ones are deleted. These do not help if the phone is lost.
- **Choose folder…** opens Android's folder picker. Pick a folder on an SD card, or in Google
  Drive / OneDrive / Dropbox if their app is installed: each new backup is copied there.
  Files in that folder are never deleted by the app, so clear out old ones yourself now and
  then. If copying fails (folder removed, permission withdrawn), the Backup screen says so;
  choose the folder again.
- **Back up now** makes one immediately.

## Restore

Settings → Backup & restore → **Choose backup file…** → passphrase → **Check backup**.

The preview shows when the backup was made, which businesses it has and how many documents,
products, parties and payments. A backup from a newer app version, or one that fails its
integrity check, cannot be restored.

**Restore this backup…** asks you to type `RESTORE`. Restoring replaces everything in the app.
The data that was there is not deleted: it is kept on the phone as
`billing.db.before-restore-<time>`, so a mistaken restore can be undone with help from support.

## New phone, or app data cleared

1. Install the app and open it.
2. If you are on a new phone, choose **I have a backup — restore it** on the welcome screen.
3. If the app says **Your data is locked** (its key was cleared), choose
   **Restore from a backup**. The unreadable old file is kept aside, not deleted.

## Good habits

- Back up at the end of each business day, or at least weekly.
- Keep at least two recent backups in two places.
- Test a restore once on a spare phone so you know the passphrase works.
