# SQL-to-MongoDB migration

The audit found no SQLite database file and therefore no project records requiring migration. A one-time migration utility is retained for any external legacy database supplied later.

The utility defaults to dry-run, copies the SQLite file into `backups/`, preserves string UUIDs and Argon2 hashes, and never deletes the source. Run execution only after the Atlas diagnostic succeeds:

```bash
python scripts/migrate_sqlite_to_mongodb.py --sqlite /path/to/sokvia.db
python scripts/migrate_sqlite_to_mongodb.py --sqlite /path/to/sokvia.db --execute
```

After execution, compare per-collection counts and test authentication/message access before changing production traffic. Keep the backup until rollback is no longer required.
