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
