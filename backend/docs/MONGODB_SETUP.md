# MongoDB Atlas setup

1. Create an Atlas project and cluster.
2. Create a database user with access only to the `sokvia` database.
3. Add the backend host IP to Atlas Network Access. Avoid `0.0.0.0/0` in production.
4. In Atlas, choose **Connect → Drivers → Python** and copy the `mongodb+srv://` URI.
5. URL-encode special characters in the database password.
6. Put the URI in backend `.env` as `MONGODB_URI`; set `MONGODB_DATABASE=sokvia`.
7. Run `python scripts/mongodb_diagnostic.py` from the activated backend environment.

The diagnostic prints connectivity, database name, collection names, and index status. It never prints the URI or credentials. Startup fails clearly when MongoDB is missing or unreachable; Sokvia does not create a SQLite fallback.
